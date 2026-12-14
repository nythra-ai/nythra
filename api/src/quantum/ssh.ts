/**
 * Post-Quantum SSH Check, the protocol part (pure, unit tested). An SSH server announces its
 * version and then, in clear text, its key exchange algorithms (the KEXINIT message, RFC 4253
 * section 7.1). Reading that list is all this check does: it never logs in or sends a key.
 */

/** Hybrid key exchanges that resist a quantum computer. */
export const SSH_PQ_KEX: Record<string, { standard: boolean; note: string }> = {
  "mlkem768x25519-sha256": { standard: true, note: "ML-KEM-768 (NIST FIPS 203) with X25519; OpenSSH 9.9 and later, the default since 10.0" },
  "mlkem768nistp256-sha256": { standard: true, note: "ML-KEM-768 with NIST P-256" },
  "mlkem1024nistp384-sha384": { standard: true, note: "ML-KEM-1024 with NIST P-384" },
  "sntrup761x25519-sha512": { standard: false, note: "Streamlined NTRU Prime with X25519 (not a NIST standard)" },
  "sntrup761x25519-sha512@openssh.com": { standard: false, note: "Streamlined NTRU Prime with X25519 (not a NIST standard)" },
};

export const NYTHRA_SSH_BANNER = "SSH-2.0-NythraBot_1.0\r\n";

export type SshHello = {
  banner: string;
  kex: string[];
  hostKeys: string[];
};

export type SshRead = { kind: "done"; hello: SshHello } | { kind: "incomplete" } | { kind: "not-ssh"; reason: string };

const MAX_PACKET = 35_000;

/** Reads the server's version line and KEXINIT from the bytes received so far. */
export function readSshHello(bytes: Uint8Array): SshRead {
  // Version exchange: lines before the "SSH-" line are allowed (RFC 4253 section 4.2).
  // Fail fast on the usual wrong ports: a TLS record or an HTTP answer is not going to turn into SSH.
  if (bytes.length >= 2 && (bytes[0] === 0x15 || bytes[0] === 0x16) && bytes[1] === 0x03) return { kind: "not-ssh", reason: "this port speaks TLS" };
  if (bytes.length >= 5 && new TextDecoder().decode(bytes.subarray(0, 5)) === "HTTP/") return { kind: "not-ssh", reason: "this port speaks HTTP" };
  let at = 0;
  let banner: string | null = null;
  while (banner === null) {
    const end = bytes.indexOf(0x0a, at);
    if (end < 0) return at > 8192 || bytes.length > 8192 ? { kind: "not-ssh", reason: "no version line" } : { kind: "incomplete" };
    const line = new TextDecoder().decode(bytes.subarray(at, end)).replace(/\r$/, "");
    at = end + 1;
    if (line.startsWith("SSH-")) banner = line;
    else if (at > 8192) return { kind: "not-ssh", reason: "no version line" };
  }
  if (!/^SSH-(2\.0|1\.99)-/.test(banner)) return { kind: "not-ssh", reason: `unsupported version line: ${banner.slice(0, 80)}` };
  if (bytes.length < at + 5) return { kind: "incomplete" };
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const packetLength = view.getUint32(at);
  if (packetLength < 20 || packetLength > MAX_PACKET) return { kind: "not-ssh", reason: "unexpected packet size" };
  if (bytes.length < at + 4 + packetLength) return { kind: "incomplete" };
  const padding = view.getUint8(at + 4);
  let p = at + 5;
  const end = at + 4 + packetLength - padding;
  if (view.getUint8(p) !== 20) return { kind: "not-ssh", reason: "the first message was not KEXINIT" };
  p += 1 + 16; // message type and cookie
  const lists: string[][] = [];
  for (let i = 0; i < 2; i++) {
    if (p + 4 > end) return { kind: "not-ssh", reason: "a short KEXINIT" };
    const length = view.getUint32(p);
    p += 4;
    if (p + length > end) return { kind: "not-ssh", reason: "a short KEXINIT" };
    const text = new TextDecoder().decode(bytes.subarray(p, p + length));
    lists.push(text ? text.split(",") : []);
    p += length;
  }
  return { kind: "done", hello: { banner, kex: lists[0]!, hostKeys: lists[1]! } };
}

/** The software and version in a banner like "SSH-2.0-OpenSSH_9.6p1 Ubuntu-3ubuntu13". */
export function sshSoftware(banner: string): { name: string; version: number | null } {
  const software = banner.replace(/^SSH-[\d.]+-/, "").split(" ")[0] ?? "";
  const openssh = /^OpenSSH_(\d+)\.(\d+)/.exec(software);
  if (openssh) return { name: software, version: Number(openssh[1]) + Number(openssh[2]) / 10 };
  return { name: software || "unknown", version: null };
}
