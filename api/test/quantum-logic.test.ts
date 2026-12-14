import { describe, expect, it } from "vitest";
import { sshReport, tlsReport } from "../src/quantum/report";
import { readSshHello, sshSoftware } from "../src/quantum/ssh";
import { isCloudflareIp, publicIpv4, publicIpv6, quantumTarget } from "../src/quantum/target";
import { clientHello, firstRecordLength, parseReply } from "../src/quantum/tls";
import type { ServerReply } from "../src/quantum/tls";

const HRR = "CF21AD74E59A6111BE1D8C021E65B891C2A211167ABB8C5E079E09E2C8A8339C";
const hex = (text: string) => Uint8Array.from(text.match(/../g)!.map((pair) => parseInt(pair, 16)));
const u16 = (n: number) => n.toString(16).padStart(4, "0");

/** A server's first record: a (retry) ServerHello with supported_versions and key_share. */
function serverHello({ retry, version = 0x0304, group }: { retry: boolean; version?: number; group: number }) {
  const random = retry ? HRR : "11".repeat(32);
  const extensions = `002b0002${u16(version)}` + `00330002${u16(group)}`;
  const body = `0303${random}20${"ab".repeat(32)}130100${u16(extensions.length / 2)}${extensions}`;
  const handshake = `02${(body.length / 2).toString(16).padStart(6, "0")}${body}`;
  return hex(`160303${u16(handshake.length / 2)}${handshake}`);
}

describe("TLS ClientHello", () => {
  const random = new Uint8Array(64).fill(7);
  it("offers exactly the asked groups, an empty key share and the host name", () => {
    const hello = clientHello("example.com", { groups: [0x11ec, 0x11eb], random });
    const text = Buffer.from(hello).toString("hex");
    expect(hello[0]).toBe(0x16);
    expect(firstRecordLength(hello)).toBe(hello.length);
    expect(text).toContain(Buffer.from("example.com").toString("hex"));
    expect(text).toContain("000a0006000411ec11eb"); // supported_groups
    expect(text).toContain("003300020000"); // key_share: an empty list
    expect(text).toContain("002b00030203040"); // supported_versions: TLS 1.3 only
  });
  it("sends no SNI for an IP address and can also offer TLS 1.2", () => {
    const hello = clientHello("", { groups: [0x001d], allowTls12: true, random });
    const text = Buffer.from(hello).toString("hex");
    const named = clientHello("a.example", { groups: [0x001d], allowTls12: true, random });
    expect(named.length - hello.length).toBe(9 + "a.example".length); // the whole server_name extension
    expect(text).toContain("002b0005040304030"); // 1.3 and 1.2
    expect(text).toContain("c02b"); // an ECDHE suite for TLS 1.2
  });
});

describe("reading the server's reply", () => {
  it("recognizes a HelloRetryRequest and the group it names", () => {
    expect(parseReply(serverHello({ retry: true, group: 0x11ec }))).toEqual({ kind: "retry", version: 0x0304, group: 0x11ec, suite: 0x1301 });
  });
  it("tells a normal ServerHello from a retry", () => {
    expect(parseReply(serverHello({ retry: false, group: 0x001d })).kind).toBe("hello");
  });
  it("reads alerts, waits for whole records, and rejects what is not TLS", () => {
    expect(parseReply(hex("15030300020228"))).toEqual({ kind: "alert", level: 2, description: 40 });
    const whole = serverHello({ retry: true, group: 0x11ec });
    expect(parseReply(whole.slice(0, 20)).kind).toBe("incomplete");
    expect(parseReply(new TextEncoder().encode("HTTP/1.1 400 Bad Request\r\n")).kind).toBe("not-tls");
  });
});

const retry = (group: number, version = 0x0304): ServerReply => ({ kind: "retry", version, group, suite: 0x1301 });
const refused: ServerReply = { kind: "alert", level: 2, description: 40 };

describe("TLS report", () => {
  it("passes a server that supports and prefers ML-KEM", () => {
    const report = tlsReport("example.org", { postQuantum: retry(0x11ec), classic: retry(0x001d), draft: null, preference: retry(0x11ec) });
    expect("error" in report).toBe(false);
    if ("error" in report) return;
    expect(report.findings).toEqual([]);
    expect(report.grade).toBe("A");
    expect(report.passed.join(" ")).toContain("X25519MLKEM768");
  });
  it("flags ML-KEM that loses to a classic group", () => {
    const report = tlsReport("example.org", { postQuantum: retry(0x11ec), classic: retry(0x001d), draft: null, preference: retry(0x001d) });
    if ("error" in report) throw new Error(report.error);
    expect(report.findings.map((finding) => finding.id)).toEqual(["pq-not-preferred"]);
  });
  it("flags TLS 1.3 without post-quantum, with the real replies as evidence", () => {
    const report = tlsReport("example.org", { postQuantum: refused, classic: retry(0x001d), draft: refused, preference: null });
    if ("error" in report) throw new Error(report.error);
    const finding = report.findings[0]!;
    expect(finding.id).toBe("no-pq-kex");
    expect(finding.severity).toBe("high");
    expect(finding.evidence).toContain("handshake_failure");
    expect(finding.evidence).toContain("the server chose X25519 (TLS 1.3)");
    expect(report.grade).toBe("B");
  });
  it("names the draft-only case and a TLS 1.2-only server", () => {
    const draftOnly = tlsReport("a.example", { postQuantum: refused, classic: retry(0x001d), draft: retry(0x6399), preference: null });
    if ("error" in draftOnly) throw new Error(draftOnly.error);
    expect(draftOnly.findings[0]!.title).toContain("draft");
    const old = tlsReport("b.example", { postQuantum: refused, classic: { kind: "hello", version: 0x0303, group: null, suite: 0xc02f }, draft: null, preference: null });
    if ("error" in old) throw new Error(old.error);
    expect(old.findings.map((finding) => finding.id)).toEqual(["no-tls13"]);
  });
  it("gives an error, not a grade, when nothing answered with TLS", () => {
    expect(tlsReport("c.example", { postQuantum: { kind: "not-tls" }, classic: { kind: "not-tls" }, draft: null, preference: null })).toHaveProperty("error");
  });
});

function sshBytes(banner: string, kex: string[], hostKeys = ["ssh-ed25519"]) {
  const list = (items: string[]) => {
    const text = new TextEncoder().encode(items.join(","));
    return [0, 0, (text.length >> 8) & 255, text.length & 255, ...text];
  };
  const payload = [20, ...new Array(16).fill(1), ...list(kex), ...list(hostKeys), ...list(["aes128-ctr"]), ...list(["aes128-ctr"]), 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  const padding = 8 - ((payload.length + 5) % 8) + 4;
  const length = payload.length + padding + 1;
  return new Uint8Array([...new TextEncoder().encode(`${banner}\r\n`), (length >>> 24) & 255, (length >>> 16) & 255, (length >>> 8) & 255, length & 255, padding, ...payload, ...new Array(padding).fill(0)]);
}

describe("SSH", () => {
  it("reads the version line and the key exchange methods, waiting for the whole packet", () => {
    const bytes = sshBytes("SSH-2.0-OpenSSH_10.0", ["mlkem768x25519-sha256", "curve25519-sha256"]);
    const read = readSshHello(bytes);
    expect(read).toEqual({ kind: "done", hello: { banner: "SSH-2.0-OpenSSH_10.0", kex: ["mlkem768x25519-sha256", "curve25519-sha256"], hostKeys: ["ssh-ed25519"] } });
    expect(readSshHello(bytes.slice(0, 40)).kind).toBe("incomplete");
    expect(readSshHello(new TextEncoder().encode("HTTP/1.1 400 Bad Request\r\n\r\n")).kind).toBe("not-ssh");
  });
  it("names the software", () => {
    expect(sshSoftware("SSH-2.0-OpenSSH_9.6p1 Ubuntu-3ubuntu13")).toEqual({ name: "OpenSSH_9.6p1", version: 9.6 });
    expect(sshSoftware("SSH-2.0-9f29bbba").version).toBeNull();
  });
  it("grades ML-KEM, NTRU Prime only, and classic only", () => {
    const pq = sshReport("a.example", { banner: "SSH-2.0-OpenSSH_10.0", kex: ["mlkem768x25519-sha256", "curve25519-sha256"], hostKeys: [] });
    expect(pq.findings).toEqual([]);
    const ntru = sshReport("b.example", { banner: "SSH-2.0-OpenSSH_9.6", kex: ["sntrup761x25519-sha512@openssh.com", "curve25519-sha256"], hostKeys: [] });
    expect(ntru.findings.map((finding) => finding.id)).toEqual(["ssh-pq-not-standard"]);
    const old = sshReport("c.example", { banner: "SSH-2.0-OpenSSH_8.9p1", kex: ["curve25519-sha256", "diffie-hellman-group14-sha256"], hostKeys: [] });
    expect(old.findings[0]!.id).toBe("ssh-no-pq");
    expect(old.findings[0]!.fix).toContain("OpenSSH_8.9p1");
    const late = sshReport("d.example", { banner: "SSH-2.0-OpenSSH_10.0", kex: ["curve25519-sha256", "mlkem768x25519-sha256"], hostKeys: [] });
    expect(late.findings.map((finding) => finding.id)).toEqual(["ssh-pq-not-first"]);
  });
});

describe("where a check may connect", () => {
  it("accepts host names in the forms people paste", () => {
    expect(quantumTarget("https://Example.com/path?x=1", "tls")).toEqual({ host: "example.com", port: 443, label: "example.com" });
    expect(quantumTarget("ssh://deploy@server.example.org:2222", "ssh")).toEqual({ host: "server.example.org", port: 2222, label: "server.example.org:2222" });
    expect(quantumTarget("git@github.com", "ssh")).toEqual({ host: "github.com", port: 22, label: "github.com" });
    expect(quantumTarget("93.184.215.14", "ssh")).toMatchObject({ host: "93.184.215.14", port: 22 });
    expect(quantumTarget("[2001:4860:4860::8888]:443", "tls")).toMatchObject({ host: "2001:4860:4860::8888", port: 443 });
  });
  it("refuses private and local addresses, odd names and port 25", () => {
    for (const bad of ["localhost", "127.0.0.1", "10.1.2.3", "192.168.1.1", "169.254.169.254", "[::1]", "[fd00::1]", "printer.local", "example.com:25", ""])
      expect(quantumTarget(bad, "tls"), bad).toHaveProperty("error");
  });
  it("lets the dev test hosts through, and only them", () => {
    expect(quantumTarget("127.0.0.1:8792", "tls", ["127.0.0.1:8792"])).toMatchObject({ host: "127.0.0.1", port: 8792 });
    expect(quantumTarget("127.0.0.1:8793", "tls", ["127.0.0.1:8792"])).toHaveProperty("error");
  });
  it("knows public, private and Cloudflare addresses", () => {
    expect(publicIpv4("8.8.8.8")).toBe(true);
    expect(publicIpv4("172.20.0.1")).toBe(false);
    expect(publicIpv6("::ffff:10.0.0.1")).toBe(false);
    expect(publicIpv6("2606:4700::1111")).toBe(true);
    expect(isCloudflareIp("104.16.132.229")).toBe(true);
    expect(isCloudflareIp("2606:4700::6810:84e5")).toBe(true);
    expect(isCloudflareIp("140.82.112.3")).toBe(false);
  });
});
