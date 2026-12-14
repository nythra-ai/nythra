/**
 * Post-Quantum TLS Check, the protocol part (pure, unit tested): a TLS ClientHello that offers
 * only the key exchange groups being asked about, with no key shares, and a reader for the
 * server's first reply. A TLS 1.3 server that supports one of the offered groups must answer
 * with a HelloRetryRequest naming the group it chose; one that supports none of them refuses.
 * No key is ever sent and the handshake is never finished, so nothing is decrypted or stored.
 */

/** Named groups (IANA "TLS Supported Groups"), the ones this check offers or reports. */
export const TLS_GROUPS: Record<number, { name: string; postQuantum: "standard" | "draft" | false }> = {
  0x11ec: { name: "X25519MLKEM768", postQuantum: "standard" },
  0x11eb: { name: "SecP256r1MLKEM768", postQuantum: "standard" },
  0x11ed: { name: "SecP384r1MLKEM1024", postQuantum: "standard" },
  0x6399: { name: "X25519Kyber768Draft00", postQuantum: "draft" },
  0x001d: { name: "X25519", postQuantum: false },
  0x0017: { name: "secp256r1", postQuantum: false },
  0x0018: { name: "secp384r1", postQuantum: false },
  0x0019: { name: "secp521r1", postQuantum: false },
  0x001e: { name: "X448", postQuantum: false },
};

export const PQ_GROUPS = [0x11ec, 0x11eb, 0x11ed];
export const DRAFT_GROUPS = [0x6399];
export const CLASSIC_GROUPS = [0x001d, 0x0017, 0x0018, 0x0019, 0x001e];

/** SHA-256("HelloRetryRequest"): the fixed random a HelloRetryRequest carries (RFC 8446, 4.1.3). */
const HRR_RANDOM = [
  0xcf, 0x21, 0xad, 0x74, 0xe5, 0x9a, 0x61, 0x11, 0xbe, 0x1d, 0x8c, 0x02, 0x1e, 0x65, 0xb8, 0x91, 0xc2, 0xa2, 0x11, 0x16, 0x7a, 0xbb,
  0x8c, 0x5e, 0x07, 0x9e, 0x09, 0xe2, 0xc8, 0xa8, 0x33, 0x9c,
];

const TLS13_SUITES = [0x1301, 0x1302, 0x1303];
/** ECDHE suites for the TLS 1.2 fallback, so a server without TLS 1.3 still answers instead of refusing. */
const TLS12_SUITES = [0xc02b, 0xc02f, 0xc02c, 0xc030, 0xcca9, 0xcca8];
const SIGNATURE_SCHEMES = [0x0403, 0x0503, 0x0603, 0x0804, 0x0805, 0x0806, 0x0401, 0x0501, 0x0601, 0x0807, 0x0808];

const u16 = (n: number) => [(n >> 8) & 0xff, n & 0xff];
const vec8 = (bytes: number[]) => [bytes.length, ...bytes];
const vec16 = (bytes: number[]) => [...u16(bytes.length), ...bytes];
const extension = (type: number, body: number[]) => [...u16(type), ...vec16(body)];

export type HelloOptions = {
  groups: number[];
  /** Also offer TLS 1.2, to tell "no TLS 1.3" apart from "no shared group". */
  allowTls12?: boolean;
  /** 64 random bytes: 32 for the random, 32 for the legacy session id. */
  random: Uint8Array;
};

/** `host` is the name sent as SNI; empty for an IP address. */
export function clientHello(host: string, options: HelloOptions): Uint8Array {
  const name = [...new TextEncoder().encode(host)];
  const versions = options.allowTls12 ? [0x0304, 0x0303] : [0x0304];
  const extensions = [
    ...(name.length ? extension(0x0000, vec16([0, ...vec16(name)])) : []), // server_name (never for an IP address)
    ...extension(0x000a, vec16(options.groups.flatMap(u16))), // supported_groups
    ...extension(0x000b, vec8([0])), // ec_point_formats: uncompressed
    ...extension(0x000d, vec16(SIGNATURE_SCHEMES.flatMap(u16))), // signature_algorithms
    ...extension(0x0010, vec16(vec8([...new TextEncoder().encode("http/1.1")]))), // ALPN
    ...extension(0x002b, vec8(versions.flatMap(u16))), // supported_versions
    ...extension(0x002d, vec8([1])), // psk_key_exchange_modes: psk_dhe_ke
    ...extension(0x0033, vec16([])), // key_share: empty, so the server must name its choice
  ];
  const suites = options.allowTls12 ? [...TLS13_SUITES, ...TLS12_SUITES] : TLS13_SUITES;
  const body = [
    0x03,
    0x03,
    ...options.random.slice(0, 32),
    ...vec8([...options.random.slice(32, 64)]),
    ...vec16(suites.flatMap(u16)),
    ...vec8([0]), // compression: null
    ...vec16(extensions),
  ];
  const handshake = [0x01, 0, ...u16(body.length), ...body];
  return new Uint8Array([0x16, 0x03, 0x01, ...u16(handshake.length), ...handshake]);
}

export type ServerReply =
  | { kind: "retry"; version: number; group: number | null; suite: number }
  | { kind: "hello"; version: number; group: number | null; suite: number }
  | { kind: "alert"; level: number; description: number }
  | { kind: "incomplete" }
  | { kind: "not-tls" };

/** Bytes needed before `parseReply` can decide: the first record, whole. */
export function firstRecordLength(bytes: Uint8Array): number | null {
  if (bytes.length < 5) return null;
  return 5 + ((bytes[3]! << 8) | bytes[4]!);
}

/** Reads the server's first TLS record: a (retry) ServerHello or an alert. */
export function parseReply(bytes: Uint8Array): ServerReply {
  const total = firstRecordLength(bytes);
  if (total === null) return { kind: "incomplete" };
  const type = bytes[0];
  if (type !== 0x15 && type !== 0x16) return { kind: "not-tls" };
  if (bytes[1] !== 0x03) return { kind: "not-tls" };
  if (type === 0x15) {
    if (bytes.length < 7) return { kind: "incomplete" };
    return { kind: "alert", level: bytes[5]!, description: bytes[6]! };
  }
  if (bytes.length < total) return { kind: "incomplete" };
  const view = new DataView(bytes.buffer, bytes.byteOffset + 5, total - 5);
  if (view.byteLength < 4 || view.getUint8(0) !== 0x02) return { kind: "not-tls" };
  let at = 4;
  const need = (n: number) => {
    if (at + n > view.byteLength) throw new RangeError("short");
  };
  try {
    need(2 + 32 + 1);
    let version = view.getUint16(at);
    at += 2;
    const random = new Uint8Array(view.buffer, view.byteOffset + at, 32);
    const retry = HRR_RANDOM.every((byte, i) => random[i] === byte);
    at += 32;
    const sessionLength = view.getUint8(at);
    at += 1 + sessionLength;
    need(3);
    const suite = view.getUint16(at);
    at += 3;
    let group: number | null = null;
    if (at + 2 <= view.byteLength) {
      const end = at + 2 + view.getUint16(at);
      at += 2;
      while (at + 4 <= Math.min(end, view.byteLength)) {
        const extType = view.getUint16(at);
        const length = view.getUint16(at + 2);
        at += 4;
        need(length);
        if (extType === 0x002b && length >= 2) version = view.getUint16(at);
        if (extType === 0x0033 && length >= 2) group = view.getUint16(at);
        at += length;
      }
    }
    return { kind: retry ? "retry" : "hello", version, group, suite };
  } catch {
    return { kind: "not-tls" };
  }
}

export const ALERTS: Record<number, string> = {
  40: "handshake_failure",
  47: "illegal_parameter",
  50: "decode_error",
  70: "protocol_version",
  71: "insufficient_security",
  80: "internal_error",
  86: "inappropriate_fallback",
  109: "missing_extension",
  112: "unrecognized_name",
};

export function groupName(group: number | null): string {
  if (group === null) return "none";
  return TLS_GROUPS[group]?.name ?? `0x${group.toString(16).padStart(4, "0")}`;
}

export function versionName(version: number): string {
  return version === 0x0304 ? "TLS 1.3" : version === 0x0303 ? "TLS 1.2" : version === 0x0302 ? "TLS 1.1" : version === 0x0301 ? "TLS 1.0" : `0x${version.toString(16)}`;
}

/** What the probes found, in the terms the report uses. */
export type TlsProbeResult = {
  /** The reply to "post-quantum groups only". */
  postQuantum: ServerReply;
  /** The reply to "classic groups, TLS 1.3 or 1.2". */
  classic: ServerReply;
  /** The reply to "the old draft Kyber group only", asked only when the standard groups were refused. */
  draft: ServerReply | null;
};
