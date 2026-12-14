import { publicUrl } from "../tasks/plan";

/**
 * Where a Quantum Readiness check connects: a public host name or public IP address and a port.
 * Pure, unit tested. Private, local and reserved addresses are refused (Cloudflare refuses them
 * too, but the check should never even try).
 */

export type QuantumTarget = { host: string; port: number; label: string };

export function quantumTarget(raw: string, service: "tls" | "ssh", testHosts: string[] = []): QuantumTarget | { error: string } {
  const defaultPort = service === "tls" ? 443 : 22;
  let input = raw.trim();
  if (!input || input.length > 300) return { error: "Give a host name, like example.com." };
  // Accept "https://host/path", "ssh://user@host:2222", "user@host" and "host:port".
  input = input.replace(/^[a-z][a-z0-9+.-]*:\/\//i, "").replace(/^[^@/]*@/, "");
  input = input.split(/[/?#]/)[0] ?? "";
  let parsed: URL;
  try {
    parsed = new URL(`https://${input}`);
  } catch {
    return { error: "That does not look like a host name." };
  }
  const host = parsed.hostname.toLowerCase().replace(/\.$/, "");
  const port = parsed.port ? Number(parsed.port) : defaultPort;
  if (!host) return { error: "That does not look like a host name." };
  if (port === 25) return { error: "Port 25 (mail) cannot be checked." };
  const label = port === defaultPort ? host.replace(/^\[|\]$/g, "") : `${host}:${port}`;
  if (testHosts.includes(`${host}:${port}`)) return { host, port, label };
  if (host.startsWith("[")) {
    const v6 = host.slice(1, -1);
    return publicIpv6(v6) ? { host: v6, port, label } : { error: `${v6} is not a public address.` };
  }
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) return publicIpv4(host) ? { host, port, label } : { error: `${host} is not a public address.` };
  return publicUrl(`https://${host}/`) ? { host, port, label } : { error: `${host} is not a public host name.` };
}

function ipv4Number(ip: string): number | null {
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return null;
  return ((parts[0]! << 24) >>> 0) + (parts[1]! << 16) + (parts[2]! << 8) + parts[3]!;
}

function inV4(ip: number, cidr: string): boolean {
  const [base, bits] = cidr.split("/");
  const start = ipv4Number(base!);
  if (start === null) return false;
  const size = Number(bits);
  const mask = size === 0 ? 0 : (~0 << (32 - size)) >>> 0;
  return ((ip & mask) >>> 0) === ((start & mask) >>> 0);
}

const PRIVATE_V4 = [
  "0.0.0.0/8",
  "10.0.0.0/8",
  "100.64.0.0/10",
  "127.0.0.0/8",
  "169.254.0.0/16",
  "172.16.0.0/12",
  "192.0.0.0/24",
  "192.0.2.0/24",
  "192.168.0.0/16",
  "198.18.0.0/15",
  "198.51.100.0/24",
  "203.0.113.0/24",
  "224.0.0.0/3",
];

export function publicIpv4(ip: string): boolean {
  const value = ipv4Number(ip);
  return value !== null && !PRIVATE_V4.some((cidr) => inV4(value, cidr));
}

/** The eight 16-bit groups of an IPv6 address, or null. */
function ipv6Groups(ip: string): number[] | null {
  if (!/^[0-9a-f:.]+$/i.test(ip)) return null;
  let text = ip.toLowerCase();
  const v4 = /(\d+\.\d+\.\d+\.\d+)$/.exec(text);
  if (v4) {
    const value = ipv4Number(v4[1]!);
    if (value === null) return null;
    text = text.slice(0, -v4[1]!.length) + `${(value >>> 16).toString(16)}:${(value & 0xffff).toString(16)}`;
  }
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - head.length - tail.length;
  if ((halves.length === 1 && missing !== 0) || missing < 0) return null;
  const groups = [...head, ...Array<string>(halves.length === 2 ? missing : 0).fill("0"), ...tail].map((group) => parseInt(group, 16));
  return groups.length === 8 && groups.every((group) => Number.isInteger(group) && group >= 0 && group <= 0xffff) ? groups : null;
}

function inV6(groups: number[], cidr: string): boolean {
  const [base, bits] = cidr.split("/");
  const start = ipv6Groups(base!);
  if (!start) return false;
  let remaining = Number(bits);
  for (let i = 0; i < 8 && remaining > 0; i++) {
    const take = Math.min(16, remaining);
    const mask = (0xffff << (16 - take)) & 0xffff;
    if ((groups[i]! & mask) !== (start[i]! & mask)) return false;
    remaining -= take;
  }
  return true;
}

export function publicIpv6(ip: string): boolean {
  const groups = ipv6Groups(ip);
  if (!groups) return false;
  if (groups.every((group) => group === 0)) return false;
  // IPv4-mapped addresses follow the IPv4 rules.
  if (inV6(groups, "::ffff:0:0/96")) return publicIpv4(`${groups[6]! >> 8}.${groups[6]! & 255}.${groups[7]! >> 8}.${groups[7]! & 255}`);
  return !["::1/128", "fc00::/7", "fe80::/10", "ff00::/8", "2001:db8::/32", "64:ff9b::/96", "100::/64"].some((cidr) => inV6(groups, cidr));
}

/** Cloudflare's published ranges (https://www.cloudflare.com/ips/, read 12 Dec 2026). Workers cannot open sockets to them. */
export const CLOUDFLARE_V4 = [
  "173.245.48.0/20",
  "103.21.244.0/22",
  "103.22.200.0/22",
  "103.31.4.0/22",
  "141.101.64.0/18",
  "108.162.192.0/18",
  "190.93.240.0/20",
  "188.114.96.0/20",
  "197.234.240.0/22",
  "198.41.128.0/17",
  "162.158.0.0/15",
  "104.16.0.0/13",
  "104.24.0.0/14",
  "172.64.0.0/13",
  "131.0.72.0/22",
];
export const CLOUDFLARE_V6 = ["2400:cb00::/32", "2606:4700::/32", "2803:f800::/32", "2405:b500::/32", "2405:8100::/32", "2a06:98c0::/29", "2c0f:f248::/32"];

export function isCloudflareIp(ip: string): boolean {
  const v4 = ipv4Number(ip);
  if (v4 !== null) return CLOUDFLARE_V4.some((cidr) => inV4(v4, cidr));
  const groups = ipv6Groups(ip);
  return groups !== null && CLOUDFLARE_V6.some((cidr) => inV6(groups, cidr));
}
