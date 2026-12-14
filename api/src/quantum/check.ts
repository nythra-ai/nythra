import { connect } from "cloudflare:sockets";
import { checkResources } from "@nythra/shared";
import type { ShieldReport, TaskPermissions } from "@nythra/shared";
import { withDeadline } from "../lib/deadline";
import { politeSlot } from "../research/fetch-page";
import { sshReport, tlsReport } from "./report";
import { NYTHRA_SSH_BANNER, readSshHello } from "./ssh";
import { CLASSIC_GROUPS, DRAFT_GROUPS, PQ_GROUPS, clientHello, firstRecordLength, parseReply } from "./tls";
import type { ServerReply } from "./tls";
import type { QuantumTarget } from "./target";
import { isCloudflareIp, quantumTarget } from "./target";

/**
 * Quantum Readiness, the network part: a few raw TCP connections (Workers' connect()) that read
 * only the server's first reply. Each connection waits for its turn per host (one a second),
 * has a hard deadline and is closed straight after.
 */

export type QuantumOptions = { testHosts: string[]; permissions: TaskPermissions; db: D1Database; now?: () => number };

const CONNECTION_MS = 8_000;
const MAX_BYTES = 64 * 1024;

const CLOUDFLARE_SSH =
  "points to Cloudflare addresses, and Cloudflare does not let Workers (which run these checks) open raw connections to its own addresses, so it could not be checked. If your SSH server has its own address or host name, check that instead.";

const CLOUDFLARE_TLS =
  "is served through Cloudflare, and Cloudflare does not let Workers (which run these checks) open raw connections to its own addresses, so it could not be tested directly. Cloudflare states that every site it serves over TLS 1.3 supports post-quantum hybrid key agreement (developers.cloudflare.com/ssl/post-quantum-cryptography/); visitors get it when their browser supports it.";

/** Public A and AAAA records over DNS-over-HTTPS. */
async function addresses(host: string): Promise<string[]> {
  const found: string[] = [];
  for (const type of ["A", "AAAA"]) {
    try {
      const response = await withDeadline(
        (signal) => fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=${type}`, { signal, headers: { Accept: "application/dns-json" } }),
        6000,
      );
      if (!response.ok) continue;
      const body = (await response.json()) as { Answer?: { type: number; data: string }[] };
      found.push(...(body.Answer ?? []).filter((answer) => answer.type === 1 || answer.type === 28).map((answer) => answer.data));
    } catch {
      // A missing answer is handled by the connection attempt.
    }
  }
  return found;
}

/** Sends `hello` and collects the reply until `enough` says it has what it needs. */
async function exchange(target: QuantumTarget, hello: Uint8Array, enough: (bytes: Uint8Array) => boolean): Promise<Uint8Array | { error: string }> {
  const socket = connect({ hostname: target.host, port: target.port });
  try {
    return await withDeadline(async () => {
      const writer = socket.writable.getWriter();
      await writer.write(hello);
      writer.releaseLock();
      const reader = socket.readable.getReader();
      let bytes = new Uint8Array(0);
      while (bytes.length < MAX_BYTES && !enough(bytes)) {
        const { done, value } = await reader.read();
        if (done) break;
        const next = new Uint8Array(bytes.length + value.byteLength);
        next.set(bytes);
        next.set(value, bytes.length);
        bytes = next;
      }
      reader.releaseLock();
      return bytes;
    }, CONNECTION_MS);
  } catch (problem) {
    const message = problem instanceof Error ? problem.message : String(problem);
    if (message === "deadline") return { error: `${target.label} did not answer in time.` };
    return { error: `Could not connect to ${target.label}.` };
  } finally {
    socket.close().catch(() => undefined);
  }
}

async function prepare(raw: string, service: "tls" | "ssh", options: QuantumOptions): Promise<QuantumTarget | { error: string }> {
  const target = quantumTarget(raw, service, options.testHosts);
  if ("error" in target) return target;
  const verdict = checkResources([{ kind: "site", url: `https://${target.host}/`, host: target.host }], options.permissions);
  if (!verdict.ok) return { error: verdict.reason };
  const isTest = options.testHosts.includes(`${target.host}:${target.port}`);
  const literal = /^[\d.]+$/.test(target.host) || target.host.includes(":");
  if (!isTest) {
    const ips = literal ? [target.host] : await addresses(target.host);
    if (!literal && !ips.length) return { error: `${target.host} has no public address in DNS.` };
    if (ips.some(isCloudflareIp)) return { error: `${target.label} ${service === "tls" ? CLOUDFLARE_TLS : CLOUDFLARE_SSH}` };
  }
  return target;
}

async function turn(options: QuantumOptions, target: QuantumTarget) {
  await politeSlot(options.db, target.host, options.now ?? Date.now);
}

function random64(): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(64));
}

async function probe(options: QuantumOptions, target: QuantumTarget, groups: number[], allowTls12 = false): Promise<ServerReply | { error: string }> {
  await turn(options, target);
  const host = /^[\d.]+$/.test(target.host) || target.host.includes(":") ? "" : target.host;
  const hello = clientHello(host, { groups, allowTls12, random: random64() });
  const bytes = await exchange(target, hello, (received) => {
    const length = firstRecordLength(received);
    return length !== null && received.length >= length;
  });
  if ("error" in bytes) return bytes;
  return parseReply(bytes);
}

export async function quantumTlsCheck(raw: string, options: QuantumOptions): Promise<ShieldReport | { error: string }> {
  const target = await prepare(raw, "tls", options);
  if ("error" in target) return target;
  const postQuantum = await probe(options, target, PQ_GROUPS);
  if ("error" in postQuantum) return postQuantum;
  const classic = await probe(options, target, CLASSIC_GROUPS, true);
  if ("error" in classic) return classic;
  const pqSupported = (postQuantum.kind === "retry" || postQuantum.kind === "hello") && postQuantum.group !== null && PQ_GROUPS.includes(postQuantum.group);
  let preference: ServerReply | null = null;
  let draft: ServerReply | null = null;
  if (pqSupported) {
    const reply = await probe(options, target, [0x001d, 0x0017, ...PQ_GROUPS]);
    preference = "error" in reply ? null : reply;
  } else if ((classic.kind === "retry" || classic.kind === "hello") && classic.version === 0x0304) {
    const reply = await probe(options, target, DRAFT_GROUPS);
    draft = "error" in reply ? null : reply;
  }
  return tlsReport(target.label, { postQuantum, classic, draft, preference });
}

export async function quantumSshCheck(raw: string, options: QuantumOptions): Promise<ShieldReport | { error: string }> {
  const target = await prepare(raw, "ssh", options);
  if ("error" in target) return target;
  await turn(options, target);
  const bytes = await exchange(target, new TextEncoder().encode(NYTHRA_SSH_BANNER), (received) => readSshHello(received).kind !== "incomplete");
  if ("error" in bytes) return bytes;
  const final = readSshHello(bytes);
  if (final.kind === "done") return sshReport(target.label, final.hello);
  if (final.kind === "not-ssh") return { error: `${target.label} did not answer like an SSH server (${final.reason}).` };
  return { error: `${target.label} closed the connection before listing its key exchange methods.` };
}
