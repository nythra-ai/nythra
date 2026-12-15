import { buildReport, checkResources } from "@nythra/shared";
import type { ShieldReport, TaskPermissions } from "@nythra/shared";
import { withDeadline } from "../lib/deadline";
import { openableUrl } from "../research/fetch-page";
import type { Analysis, Hop, Visit } from "./analyze";
import { analyzeEmailDns, analyzeSecurityTxt, analyzeVisit, dmarcDomains } from "./analyze";

/**
 * Site Check: visits a page the way a browser does (one GET, following redirects), reads public
 * DNS records over DNS-over-HTTPS, and fetches security.txt. No probing, no guessed paths.
 * Shared with Visibility Check.
 */

export const SITE_CHECK_AGENT = "NythraBot/1.0 (+passive site check requested by a person)";
const MAX_REDIRECTS = 5;
const DKIM_SELECTORS = ["default", "google", "selector1", "selector2", "k1", "s1", "mail", "dkim"];

export type VisitOptions = {
  testHosts: string[];
  permissions: TaskPermissions;
  /** Also read the final page's HTML (up to 1 MB), for Visibility Check. */
  withBody?: boolean;
  agent?: string;
};

/** One visit: GET, following up to five redirects, each hop checked against the person's permissions. */
export async function visit(start: string, options: VisitOptions): Promise<Visit | { error: string }> {
  const chain: Hop[] = [];
  let url = start;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const target = openableUrl(url, options.testHosts);
    if (!target) return { error: `${url} is not a public web address.` };
    const verdict = checkResources([{ kind: "site", url: target.url, host: target.host }], options.permissions);
    if (!verdict.ok) return { error: verdict.reason };
    let response: Response;
    try {
      response = await withDeadline(
        (signal) => fetch(target.url, { redirect: "manual", signal, headers: { "User-Agent": options.agent ?? SITE_CHECK_AGENT, Accept: "text/html,*/*;q=0.8" } }),
        10_000,
      );
    } catch {
      return chain.length ? { error: `${target.url} did not answer in time.` } : { error: "The site did not answer in time." };
    }
    chain.push({ url: target.url, status: response.status });
    const location = response.headers.get("Location");
    if (response.status >= 300 && response.status < 400 && location) {
      await response.body?.cancel();
      url = new URL(location, target.url).toString();
      continue;
    }
    const headers: Record<string, string> = {};
    response.headers.forEach((value, name) => {
      if (name.toLowerCase() !== "set-cookie") headers[name.toLowerCase()] = value;
    });
    const setCookies = response.headers.getSetCookie();
    let body: string | undefined;
    if (options.withBody && response.body) {
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let text = "";
      let bytes = 0;
      try {
        await withDeadline(async () => {
          while (bytes < 1024 * 1024) {
            const { done, value } = await reader.read();
            if (done) break;
            bytes += value.byteLength;
            text += decoder.decode(value, { stream: true });
          }
        }, 10_000);
      } catch {
        // Keep what arrived in time.
      }
      await reader.cancel().catch(() => undefined);
      body = text;
    } else {
      await response.body?.cancel();
    }
    return { chain, finalUrl: target.url, status: response.status, headers, setCookies, body };
  }
  return { error: "The site redirects too many times." };
}

/** TXT records over DNS-over-HTTPS (public records only). */
export async function txtRecords(name: string): Promise<string[]> {
  try {
    const response = await withDeadline(
      (signal) => fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}&type=TXT`, { signal, headers: { Accept: "application/dns-json" } }),
      6000,
    );
    if (!response.ok) return [];
    const body = (await response.json()) as { Answer?: { type: number; data: string }[] };
    // TXT data comes quoted and may be split into several strings.
    return (body.Answer ?? []).filter((answer) => answer.type === 16).map((answer) => answer.data.replace(/"\s*"/g, "").replace(/^"|"$/g, ""));
  } catch {
    return [];
  }
}

function merge(target: Analysis, extra: Analysis) {
  target.findings.push(...extra.findings);
  target.passed.push(...extra.passed);
  target.notes.push(...extra.notes);
}

export async function siteCheck(input: string, options: VisitOptions): Promise<ShieldReport | { error: string }> {
  const start = /^https?:\/\//i.test(input.trim()) ? input.trim() : `https://${input.trim()}`;
  const first = await visit(start, options);
  if ("error" in first) return first;
  return securityReport(first, options);
}

/** The Shield part of a check, from a visit already made (Full Site Check reuses the same visit). */
export async function securityReport(first: Visit, options: VisitOptions): Promise<ShieldReport> {
  const result: Analysis = { findings: [], passed: [], notes: [] };

  // The plain-HTTP address, to see whether it redirects to HTTPS.
  let httpProbe: Hop[] | null = null;
  const parsed = new URL(first.finalUrl);
  if (parsed.protocol === "https:") {
    const plain = await visit(`http://${parsed.host}/`, options);
    httpProbe = "error" in plain ? [] : plain.chain;
  }
  merge(result, analyzeVisit(first, httpProbe));

  // Email records need a domain name (not an IP address or a test host).
  const host = parsed.hostname.replace(/^www\./, "");
  if (/^[\d.]+$/.test(host) || options.testHosts.includes(parsed.host)) {
    result.notes.push("Email records (SPF, DMARC, DKIM) need a domain name, so they were not checked for this address.");
  } else {
    const dmarcAt = dmarcDomains(host);
    const [spf, dkim, dmarcs] = await Promise.all([
      txtRecords(host),
      Promise.all(DKIM_SELECTORS.map((selector) => txtRecords(`${selector}._domainkey.${host}`))),
      Promise.all(dmarcAt.map((name) => txtRecords(`_dmarc.${name}`))),
    ]);
    const found = DKIM_SELECTORS.filter((_, index) => dkim[index]!.some((record) => /v=DKIM1|k=rsa|p=/i.test(record)));
    // The nearest DMARC record wins: the host's own, else its parent's.
    const at = dmarcs.findIndex((records) => records.some((record) => /^v=DMARC1\b/i.test(record)));
    merge(result, analyzeEmailDns(host, spf, at < 0 ? [] : dmarcs[at]!, found, at < 0 ? host : dmarcAt[at]!));
  }

  // security.txt lives at a standard address (RFC 9116); that is the only extra path read.
  let status: number | null;
  let body = "";
  try {
    const response = await withDeadline(
      (signal) => fetch(`${parsed.origin}/.well-known/security.txt`, { signal, redirect: "follow", headers: { "User-Agent": SITE_CHECK_AGENT } }),
      6000,
    );
    status = response.status;
    body = response.ok ? (await response.text()).slice(0, 20_000) : "";
    if (!response.ok) await response.body?.cancel();
  } catch {
    status = null;
  }
  merge(result, analyzeSecurityTxt(status, body));
  if (first.chain.length > 1) result.notes.push(`Followed ${first.chain.length - 1} redirect${first.chain.length > 2 ? "s" : ""}: ${first.chain.map((hop) => `${hop.status} ${hop.url}`).join(" → ")}.`);
  return buildReport("site", first.finalUrl, result.findings, result.passed, result.notes);
}
