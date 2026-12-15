import { REFS } from "@nythra/shared";
import type { Finding } from "@nythra/shared";

/**
 * Passive site analysis: what a normal visit shows (headers, cookies, redirects), public DNS
 * records and security.txt. Nothing is probed, guessed or attacked. Pure, unit tested; shared with
 * Visibility Check.
 */

export type Hop = { url: string; status: number };
export type Visit = {
  /** Every response on the way, first to last. */
  chain: Hop[];
  finalUrl: string;
  status: number;
  /** Header names in lower case. */
  headers: Record<string, string>;
  setCookies: string[];
  /** The page's HTML, when it was asked for. */
  body?: string;
};
export type Analysis = { findings: Finding[]; passed: string[]; notes: string[] };

const HSTS_MIN = 15_552_000; // 180 days

function header(visit: Visit, name: string): string | null {
  return visit.headers[name.toLowerCase()] ?? null;
}

/** Security headers, HTTPS and cookies of the page a visitor lands on. */
export function analyzeVisit(visit: Visit, httpProbe: Hop[] | null): Analysis {
  const findings: Finding[] = [];
  const passed: string[] = [];
  const notes: string[] = [];
  const https = visit.finalUrl.startsWith("https://");

  if (!https) {
    findings.push({
      id: "no-https",
      title: "The page is served without HTTPS",
      severity: "high",
      evidence: `Final address: ${visit.finalUrl} (HTTP ${visit.status})`,
      impact: "Anyone on the network path can read or change the page and anything visitors send, including passwords and cookies.",
      fix: "Serve the site over HTTPS (free certificates from Let's Encrypt or your host) and redirect every HTTP request to HTTPS.",
      refs: [REFS.crypto, REFS.cwe319, REFS.aitm],
    });
  } else passed.push("The page is served over HTTPS.");

  if (httpProbe && https) {
    const first = httpProbe[0];
    const redirectsToHttps = httpProbe.length > 1 && httpProbe[1]!.url.startsWith("https://");
    if (!first) notes.push("The plain HTTP address did not answer, so its redirect could not be checked.");
    else if (redirectsToHttps) passed.push("Plain HTTP redirects to HTTPS.");
    else {
      findings.push({
        id: "http-no-redirect",
        title: "Plain HTTP does not redirect to HTTPS",
        severity: "medium",
        evidence: httpProbe.map((hop) => `${hop.status} ${hop.url}`).join(" → "),
        impact: "Visitors who type the address without https:// stay on an unencrypted connection.",
        fix: "Answer every http:// request with a permanent redirect (301 or 308) to the same https:// address.",
        refs: [REFS.crypto, REFS.cwe319, REFS.aitm],
      });
    }
  }

  // HSTS only means something on HTTPS.
  if (https) {
    const hsts = header(visit, "strict-transport-security");
    const maxAge = hsts ? Number(/max-age\s*=\s*"?(\d+)/i.exec(hsts)?.[1] ?? 0) : 0;
    if (!hsts) {
      findings.push({
        id: "hsts-missing",
        title: "No Strict-Transport-Security (HSTS) header",
        severity: "medium",
        evidence: "The Strict-Transport-Security header is not sent.",
        impact: "A visitor's first request can be downgraded to HTTP by someone on the network (SSL stripping).",
        fix: "Send Strict-Transport-Security: max-age=31536000; includeSubDomains once every subdomain works over HTTPS.",
        refs: [REFS.crypto, REFS.cwe319, REFS.aitm],
      });
    } else if (maxAge < HSTS_MIN) {
      findings.push({
        id: "hsts-short",
        title: "HSTS lasts less than 180 days",
        severity: "low",
        evidence: `Strict-Transport-Security: ${hsts}`,
        impact: "Browsers forget the HTTPS-only rule soon, which leaves room for downgrade attacks between visits.",
        fix: "Raise max-age to at least 15552000 (180 days); 31536000 (one year) is common.",
        refs: [REFS.crypto, REFS.cwe319],
      });
    } else passed.push(`HSTS is set for ${Math.round(maxAge / 86400)} days.`);
  }

  const csp = header(visit, "content-security-policy");
  const frameAncestors = csp ? /frame-ancestors\s+[^;]+/i.exec(csp)?.[0] ?? null : null;
  if (!csp) {
    findings.push({
      id: "csp-missing",
      title: "No Content-Security-Policy header",
      severity: "medium",
      evidence: "The Content-Security-Policy header is not sent.",
      impact: "If an attacker gets script into a page (cross-site scripting), nothing stops the browser from running it or loading more from anywhere.",
      fix: "Start with Content-Security-Policy-Report-Only listing where your scripts, styles and images come from, then enforce it. Avoid 'unsafe-inline' for scripts.",
      refs: [REFS.misconfiguration, REFS.cwe693, REFS.driveBy],
    });
  } else {
    const scriptSrc = /script-src\s+([^;]+)/i.exec(csp)?.[1] ?? /default-src\s+([^;]+)/i.exec(csp)?.[1] ?? "";
    const weak = /'unsafe-inline'/.test(scriptSrc) && !/'nonce-|'sha(256|384|512)-|'strict-dynamic'/.test(scriptSrc);
    const wildcard = /(^|\s)(\*|https?:|data:)(\s|$)/.test(scriptSrc);
    if (weak || wildcard) {
      findings.push({
        id: "csp-weak",
        title: "The Content-Security-Policy allows any script",
        severity: "low",
        evidence: `Content-Security-Policy: ${csp.slice(0, 300)}`,
        impact: `The policy permits ${weak ? "inline scripts" : "scripts from any origin"}, which is what cross-site scripting needs.`,
        fix: "Replace 'unsafe-inline' with nonces or hashes, and list the exact origins scripts may come from.",
        refs: [REFS.misconfiguration, REFS.cwe693],
      });
    } else passed.push("A Content-Security-Policy is set.");
  }

  const xfo = header(visit, "x-frame-options");
  if (!xfo && !frameAncestors) {
    findings.push({
      id: "framing",
      title: "The page can be framed by any site (clickjacking)",
      severity: "medium",
      evidence: "Neither X-Frame-Options nor a CSP frame-ancestors directive is sent.",
      impact: "Another site can load this page invisibly in a frame and trick visitors into clicking buttons on it.",
      fix: "Send Content-Security-Policy: frame-ancestors 'self' (or X-Frame-Options: DENY / SAMEORIGIN for older browsers).",
      refs: [REFS.misconfiguration, REFS.cwe1021],
    });
  } else passed.push("Framing by other sites is restricted.");

  if ((header(visit, "x-content-type-options") ?? "").toLowerCase() !== "nosniff") {
    findings.push({
      id: "nosniff",
      title: "No X-Content-Type-Options: nosniff",
      severity: "low",
      evidence: `X-Content-Type-Options: ${header(visit, "x-content-type-options") ?? "(not sent)"}`,
      impact: "Browsers may guess a file's type, so an uploaded file could be run as script.",
      fix: "Send X-Content-Type-Options: nosniff on every response.",
      refs: [REFS.misconfiguration, REFS.cwe693],
    });
  } else passed.push("X-Content-Type-Options is nosniff.");

  const referrer = (header(visit, "referrer-policy") ?? "").toLowerCase();
  if (/unsafe-url|no-referrer-when-downgrade/.test(referrer)) {
    findings.push({
      id: "referrer-unsafe",
      title: "Referrer-Policy sends full addresses to other sites",
      severity: "medium",
      evidence: `Referrer-Policy: ${referrer}`,
      impact: "Full URLs, including tokens or personal data in them, go to every site the page links to or loads from.",
      fix: "Use Referrer-Policy: strict-origin-when-cross-origin (or no-referrer).",
      refs: [REFS.misconfiguration, REFS.cwe200],
    });
  } else if (!referrer) {
    findings.push({
      id: "referrer-missing",
      title: "No Referrer-Policy header",
      severity: "low",
      evidence: "The Referrer-Policy header is not sent.",
      impact: "Older browsers send full addresses to other sites; current browsers default to a safer policy.",
      fix: "Send Referrer-Policy: strict-origin-when-cross-origin so every browser behaves the same.",
      refs: [REFS.misconfiguration, REFS.cwe200],
    });
  } else passed.push(`Referrer-Policy is ${referrer}.`);

  if (!header(visit, "permissions-policy")) {
    findings.push({
      id: "permissions-policy",
      title: "No Permissions-Policy header",
      severity: "low",
      evidence: "The Permissions-Policy header is not sent.",
      impact: "Embedded third-party content can ask for the camera, microphone or location without the site limiting it.",
      fix: "Send Permissions-Policy turning off what the site does not use, for example camera=(), microphone=(), geolocation=().",
      refs: [REFS.misconfiguration, REFS.cwe693],
    });
  } else passed.push("A Permissions-Policy is set.");

  for (const name of ["server", "x-powered-by", "x-aspnet-version"]) {
    const value = header(visit, name);
    if (value && /\d/.test(value)) {
      findings.push({
        id: `disclosure-${name}`,
        title: `The ${name === "server" ? "Server" : name === "x-powered-by" ? "X-Powered-By" : "X-AspNet-Version"} header reveals software versions`,
        severity: "low",
        evidence: `${name}: ${value}`,
        impact: "Exact versions help attackers look up known vulnerabilities for the software you run.",
        fix: `Remove the version from the ${name} header (or the header itself) in your server or framework settings.`,
        refs: [REFS.misconfiguration, REFS.cwe200, REFS.hostInfo],
      });
    }
  }

  // Cookies set by the page.
  for (const cookie of visit.setCookies) {
    const name = cookie.split("=")[0]!.trim();
    const attributes = cookie.split(";").slice(1).map((part) => part.trim().toLowerCase());
    const evidence = `Set-Cookie: ${cookie.replace(/=([^;]*)/, (_, value: string) => `=${value.length > 6 ? `${value.slice(0, 3)}…` : value}`).slice(0, 200)}`;
    if (https && !attributes.includes("secure")) {
      findings.push({
        id: `cookie-secure-${name}`,
        title: `Cookie “${name}” is not marked Secure`,
        severity: "medium",
        evidence,
        impact: "The cookie can be sent over plain HTTP, where anyone on the network can read it.",
        fix: "Add the Secure attribute to the cookie.",
        refs: [REFS.misconfiguration, REFS.cwe614, REFS.cookieTheft],
      });
    }
    if (!attributes.includes("httponly")) {
      findings.push({
        id: `cookie-httponly-${name}`,
        title: `Cookie “${name}” is readable by scripts (no HttpOnly)`,
        severity: "low",
        evidence,
        impact: "If an attacker runs script in the page, they can read this cookie. If it holds a session, they can take over the account.",
        fix: "Add HttpOnly unless your own scripts need to read the cookie.",
        refs: [REFS.misconfiguration, REFS.cwe1004, REFS.cookieTheft],
      });
    }
    if (!attributes.some((attribute) => attribute.startsWith("samesite="))) {
      findings.push({
        id: `cookie-samesite-${name}`,
        title: `Cookie “${name}” has no SameSite attribute`,
        severity: "low",
        evidence,
        impact: "Without SameSite, other sites can make the browser send this cookie with their requests (cross-site request forgery).",
        fix: "Add SameSite=Lax (or Strict) to the cookie.",
        refs: [REFS.accessControl, REFS.cwe1275],
      });
    }
  }
  if (visit.setCookies.length === 0) notes.push("The page set no cookies on this visit, so cookie settings could not be checked.");
  return { findings, passed, notes };
}

/**
 * Where a receiver looks for the DMARC policy of a host: the host itself, then its parent domains (RFC 7489 6.6.3
 * falls back to the organizational domain). Without a public suffix list, every parent with at least two labels.
 */
export function dmarcDomains(host: string): string[] {
  const labels = host.toLowerCase().replace(/\.$/, "").split(".");
  const out: string[] = [];
  for (let i = 0; i <= labels.length - 2; i++) out.push(labels.slice(i).join("."));
  return out;
}

/**
 * SPF, DMARC and DKIM from public DNS records. dmarcFrom: the domain whose _dmarc record was found, when it is a
 * parent of `domain` (then the parent's sp= policy, or else its p=, is the one that applies).
 */
export function analyzeEmailDns(domain: string, spfRecords: string[], dmarcRecords: string[], dkimSelectors: string[], dmarcFrom = domain): Analysis {
  const findings: Finding[] = [];
  const passed: string[] = [];
  const notes: string[] = [];
  const spf = spfRecords.filter((record) => /^v=spf1\b/i.test(record));
  if (!spf.length) {
    findings.push({
      id: "spf-missing",
      title: "No SPF record",
      severity: "medium",
      evidence: `No TXT record starting with v=spf1 on ${domain}.`,
      impact: "Anyone can send email that claims to come from this domain, which makes phishing in your name easier.",
      fix: `Publish a TXT record on ${domain} listing your mail senders, ending in -all (for a domain that sends no mail: "v=spf1 -all").`,
      refs: [REFS.spf, REFS.cwe290, REFS.phishing],
    });
  } else if (spf.length > 1) {
    findings.push({
      id: "spf-multiple",
      title: "More than one SPF record",
      severity: "medium",
      evidence: spf.join(" | "),
      impact: "With two SPF records, receivers treat SPF as broken (permerror) and ignore it.",
      fix: "Merge them into a single v=spf1 record.",
      refs: [REFS.spf, REFS.cwe290],
    });
  } else if (/\+all\b/i.test(spf[0]!)) {
    findings.push({
      id: "spf-pass-all",
      title: "SPF allows every server to send as this domain (+all)",
      severity: "high",
      evidence: spf[0]!,
      impact: "The record tells receivers that mail from anywhere is genuine.",
      fix: "Replace +all with -all (or ~all while testing).",
      refs: [REFS.spf, REFS.cwe290, REFS.phishing],
    });
  } else if (!/[-~]all\b/i.test(spf[0]!)) {
    findings.push({
      id: "spf-soft",
      title: "SPF does not reject other senders",
      severity: "low",
      evidence: spf[0]!,
      impact: "The record ends without -all or ~all, so mail from unlisted servers is not marked as failing.",
      fix: "End the record with -all (or ~all while testing).",
      refs: [REFS.spf, REFS.cwe290],
    });
  } else passed.push(`SPF is published: ${spf[0]}`);

  const dmarc = dmarcRecords.find((record) => /^v=DMARC1\b/i.test(record));
  const inherited = dmarcFrom !== domain;
  // For a subdomain covered by its parent's record, the sp= tag (if any) is the policy that applies.
  const policy = dmarc && inherited && /\bsp\s*=\s*(\w+)/i.test(dmarc) ? dmarc.match(/\bsp\s*=\s*(\w+)/i)![1]! : dmarc?.match(/\bp\s*=\s*(\w+)/i)?.[1];
  const parents = dmarcDomains(domain).slice(1);
  if (!dmarc) {
    findings.push({
      id: "dmarc-missing",
      title: "No DMARC record",
      severity: "medium",
      evidence: `No TXT record starting with v=DMARC1 on ${[domain, ...parents].map((name) => `_dmarc.${name}`).join(" or ")}.`,
      impact: "Receivers are not told what to do with mail that fails SPF and DKIM, so spoofed mail is often delivered.",
      fix: `Publish a TXT record on _dmarc.${domain}, starting with "v=DMARC1; p=none; rua=mailto:…" to collect reports, then move to p=quarantine or p=reject.`,
      refs: [REFS.dmarc, REFS.cwe290, REFS.phishing],
    });
  } else if (!policy || /^none$/i.test(policy)) {
    findings.push({
      id: "dmarc-none",
      title: "DMARC only monitors (p=none)",
      severity: "low",
      evidence: dmarc,
      impact: "Spoofed mail is reported but still delivered.",
      fix: "After checking the reports, move to p=quarantine, then p=reject.",
      refs: [REFS.dmarc, REFS.cwe290],
    });
  } else passed.push(inherited ? `DMARC is enforced by the record on _dmarc.${dmarcFrom}: ${dmarc}` : `DMARC is enforced: ${dmarc}`);

  if (dkimSelectors.length) passed.push(`DKIM keys found for: ${dkimSelectors.join(", ")}.`);
  else notes.push("No DKIM key was found under common selector names. Your provider may use a different name; check its settings.");
  return { findings, passed, notes };
}

/** security.txt (RFC 9116) at /.well-known/security.txt. */
export function analyzeSecurityTxt(status: number | null, body: string, now = Date.now()): Analysis {
  if (status !== 200 || !/^\s*contact\s*:/im.test(body)) {
    return {
      findings: [
        {
          id: "security-txt-missing",
          title: "No security.txt",
          severity: "info",
          evidence: status === null ? "/.well-known/security.txt did not answer." : `/.well-known/security.txt answered HTTP ${status}${status === 200 ? " without a Contact line" : ""}.`,
          impact: "Security researchers who find a problem have no published way to tell you.",
          fix: "Publish /.well-known/security.txt with at least a Contact: line and an Expires: date.",
          refs: [REFS.securityTxt],
        },
      ],
      passed: [],
      notes: [],
    };
  }
  const expires = /^\s*expires\s*:\s*(.+)$/im.exec(body)?.[1]?.trim();
  if (expires && Date.parse(expires) < now) {
    return {
      findings: [
        {
          id: "security-txt-expired",
          title: "security.txt has expired",
          severity: "low",
          evidence: `Expires: ${expires}`,
          impact: "An expired file tells researchers the contact details may be out of date.",
          fix: "Update the Expires: date (and check the contacts are still right).",
          refs: [REFS.securityTxt],
        },
      ],
      passed: [],
      notes: [],
    };
  }
  return { findings: [], passed: ["security.txt is published with a contact."], notes: [] };
}
