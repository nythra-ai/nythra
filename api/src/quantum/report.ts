import { REFS, buildReport } from "@nythra/shared";
import type { Finding, ShieldReport } from "@nythra/shared";
import type { SshHello } from "./ssh";
import { SSH_PQ_KEX, sshSoftware } from "./ssh";
import type { ServerReply, TlsProbeResult } from "./tls";
import { ALERTS, CLASSIC_GROUPS, DRAFT_GROUPS, PQ_GROUPS, TLS_GROUPS, groupName, versionName } from "./tls";

/** Quantum Readiness reports for TLS and SSH, from what the probes read. Pure, unit tested. */

const HARVEST =
  "Traffic recorded today could be decrypted later, once a large enough quantum computer exists (\"harvest now, decrypt later\"). Anything sent over this connection that must stay secret for years is exposed to that.";

function describe(reply: ServerReply, offered: number[]): string {
  const list = offered.map((group) => TLS_GROUPS[group]?.name ?? group.toString(16)).join(", ");
  switch (reply.kind) {
    case "retry":
    case "hello":
      return `Offered ${list}: the server chose ${groupName(reply.group)} (${versionName(reply.version)}).`;
    case "alert":
      return `Offered ${list}: the server refused (TLS alert ${ALERTS[reply.description] ?? reply.description}).`;
    case "incomplete":
      return `Offered ${list}: the server closed the connection without answering.`;
    case "not-tls":
      return `Offered ${list}: the answer was not TLS.`;
  }
}

const chose = (reply: ServerReply | null, groups: number[]) =>
  reply !== null && (reply.kind === "retry" || reply.kind === "hello") && reply.group !== null && groups.includes(reply.group);

export type TlsProbes = TlsProbeResult & {
  /** Reply to "classic first, then post-quantum", asked only when post-quantum is supported. */
  preference: ServerReply | null;
};

/** The report, or an error when the server never answered with TLS at all. */
export function tlsReport(target: string, probes: TlsProbes): ShieldReport | { error: string } {
  const { postQuantum, classic, draft, preference } = probes;
  const findings: Finding[] = [];
  const passed: string[] = [];
  const notes = [
    "Only the key exchange was checked: a few connections that stop at the server's first reply. No request was sent and nothing was decrypted.",
    "Certificates still use classic signatures everywhere today. That only matters once a quantum computer exists; recorded traffic is protected by the key exchange, which is what this check looks at.",
  ];
  const supportsPq = chose(postQuantum, PQ_GROUPS);
  const classicOk = classic.kind === "retry" || classic.kind === "hello";
  if (!supportsPq && !classicOk) {
    if (classic.kind === "alert") return { error: `The server refused every handshake we offered (TLS alert ${ALERTS[classic.description] ?? classic.description}). Is TLS served on this port?` };
    return { error: "No TLS answer came back on this port. Check the host and port." };
  }
  const version = supportsPq && (postQuantum.kind === "retry" || postQuantum.kind === "hello") ? postQuantum.version : classicOk ? classic.version : 0;
  const tls13 = version === 0x0304 || supportsPq;
  if (tls13) passed.push("TLS 1.3 is supported.");
  else
    findings.push({
      id: "no-tls13",
      title: "No TLS 1.3",
      severity: "high",
      evidence: describe(classic, CLASSIC_GROUPS),
      impact: `Post-quantum key exchange in TLS needs TLS 1.3, so this server cannot offer it at all. ${HARVEST}`,
      fix: "Enable TLS 1.3 (any OpenSSL 1.1.1 or newer, Go, BoringSSL and every major CDN support it), then turn on X25519MLKEM768.",
      refs: [REFS.crypto, REFS.nistIr8547],
    });

  if (supportsPq) {
    const group = postQuantum.kind === "retry" || postQuantum.kind === "hello" ? postQuantum.group : null;
    passed.push(`Post-quantum key exchange: ${groupName(group)}, a hybrid of ML-KEM (NIST FIPS 203) and a classic curve.`);
    if (preference && (preference.kind === "retry" || preference.kind === "hello") && preference.group !== null && !PQ_GROUPS.includes(preference.group)) {
      findings.push({
        id: "pq-not-preferred",
        title: "Post-quantum key exchange is supported but not preferred",
        severity: "medium",
        evidence: describe(preference, [0x001d, 0x0017, ...PQ_GROUPS]),
        impact: `A browser that offers both kinds may end up with the classic one, so its traffic does not get the protection. ${HARVEST}`,
        fix: "Put X25519MLKEM768 first in the server's group list (nginx: ssl_ecdh_curve X25519MLKEM768:X25519:prime256v1; Apache/HAProxy: the Groups/curves setting).",
        refs: [REFS.fips203, REFS.nginxEcdhCurve, REFS.openssl35],
      });
    } else if (preference) passed.push("The server prefers the post-quantum group even when a browser lists a classic one first.");
  } else if (tls13) {
    const draftOnly = chose(draft, DRAFT_GROUPS);
    findings.push({
      id: "no-pq-kex",
      title: draftOnly ? "Only the old draft post-quantum group, not the standard one" : "No post-quantum key exchange",
      severity: "high",
      evidence: [describe(postQuantum, PQ_GROUPS), describe(classic, CLASSIC_GROUPS), draft ? describe(draft, DRAFT_GROUPS) : ""].filter(Boolean).join(" "),
      impact: draftOnly
        ? `The server only accepts X25519Kyber768Draft00, a pre-standard group that current browsers no longer offer, so visitors get a classic key exchange. ${HARVEST}`
        : `Browsers that offer ML-KEM fall back to a classic key exchange here. ${HARVEST}`,
      fix:
        "Turn on the hybrid group X25519MLKEM768. OpenSSL 3.5 and later include and prefer it by default, so servers built on it (nginx, Apache, HAProxy) need it listed if you set groups yourself: ssl_ecdh_curve X25519MLKEM768:X25519:prime256v1. Go 1.24 and later (Caddy, Traefik) enable it unless CurvePreferences is set. Behind a CDN or load balancer, turn it on there, since that is what visitors connect to.",
      refs: [REFS.fips203, REFS.openssl35, REFS.go124, REFS.nginxEcdhCurve, REFS.nistIr8547],
    });
  }
  return buildReport("quantum-tls", target, findings, passed, notes);
}

export function sshReport(target: string, hello: SshHello): ShieldReport {
  const findings: Finding[] = [];
  const passed: string[] = [];
  const software = sshSoftware(hello.banner);
  const notes = [
    `The server introduced itself as "${hello.banner.slice(0, 120)}". Only its version line and its list of key exchange methods were read; nothing was logged in to.`,
    "Host keys and user keys (RSA, ECDSA, Ed25519) are signatures: a quantum computer would only matter for them at the moment it exists, not for recorded sessions. OpenSSH has no post-quantum signatures yet.",
  ];
  const pq = hello.kex.filter((name) => name in SSH_PQ_KEX);
  const standard = pq.filter((name) => SSH_PQ_KEX[name]!.standard);
  const offered = `Key exchange methods offered: ${hello.kex.filter((name) => !name.startsWith("ext-info") && !name.startsWith("kex-strict")).join(", ") || "none"}.`;
  if (standard.length) {
    passed.push(`Post-quantum key exchange: ${standard.join(", ")} (${SSH_PQ_KEX[standard[0]!]!.note}).`);
    if (hello.kex[0] && !(hello.kex[0] in SSH_PQ_KEX))
      findings.push({
        id: "ssh-pq-not-first",
        title: "Post-quantum key exchange is offered but not first",
        severity: "low",
        evidence: offered,
        impact: "SSH picks the first method in the client's list that the server also has, so current clients still get post-quantum. Older clients that list a classic method first will not.",
        fix: `Put ${standard[0]} first in KexAlgorithms in sshd_config.`,
        refs: [REFS.openssh10],
      });
  } else if (pq.length) {
    passed.push(`Post-quantum key exchange: ${pq.join(", ")} (${SSH_PQ_KEX[pq[0]!]!.note}).`);
    findings.push({
      id: "ssh-pq-not-standard",
      title: "Post-quantum, but not the NIST standard (ML-KEM)",
      severity: "low",
      evidence: offered,
      impact: "Streamlined NTRU Prime protects recorded sessions, but it is not a NIST standard; OpenSSH moved its default to ML-KEM in 10.0.",
      fix: "Upgrade OpenSSH to 9.9 or later (10.0 or later uses mlkem768x25519-sha256 by default).",
      refs: [REFS.openssh99, REFS.openssh10, REFS.fips203],
    });
  } else {
    findings.push({
      id: "ssh-no-pq",
      title: "No post-quantum key exchange",
      severity: "high",
      evidence: offered,
      impact: `Sessions use a classic key exchange. ${HARVEST} For SSH that includes everything typed and every file copied.`,
      fix:
        software.version !== null && software.version < 9.9
          ? `This is ${software.name}. Upgrade to OpenSSH 9.9 or later (10.0 or later uses mlkem768x25519-sha256 by default); if you set KexAlgorithms yourself, add it first.`
          : "Add mlkem768x25519-sha256 (OpenSSH 9.9 or later) first in KexAlgorithms, or upgrade to a server that supports it.",
      refs: [REFS.openssh99, REFS.openssh10, REFS.fips203, REFS.nistIr8547],
    });
  }
  return buildReport("quantum-ssh", target, findings, passed, notes);
}
