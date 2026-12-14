"use client";

import Link from "next/link";
import { useState } from "react";
import type { Seal, ShieldReport } from "@nythra/shared";
import { apiSend } from "@/lib/api";
import { quantumCodeReport } from "@/lib/shield/quantum-code";
import { walletReport } from "@/lib/shield/wallet";
import { refreshStatus } from "@/lib/status";
import { ReportView } from "../shield/ReportView";
import styles from "../shield/shield.module.css";

type Check = "tls" | "ssh" | "code" | "wallet";
const CHECKS: [Check, string][] = [
  ["tls", "Site (TLS)"],
  ["ssh", "SSH server"],
  ["code", "Code"],
  ["wallet", "Wallet"],
];

/** Quantum Readiness: is what you run ready for quantum computers that can break today's public-key cryptography? */
export function Quantum({ embedded = false }: { embedded?: boolean } = {}) {
  const [check, setCheck] = useState<Check>("tls");
  return (
    <div className={styles.page}>
      {!embedded && (
        <>
          <h1 className={styles.title}>Quantum Readiness</h1>
          <p className={styles.lead}>
            Passive checks of what you own against the NIST post-quantum standards: your site&apos;s TLS, your SSH server, the cryptography in
            your code, and your wallet addresses. Nothing is attacked; code and wallet checks run in your browser.
          </p>
        </>
      )}
      <div className={styles.panel}>
        <p className={styles.note}>
          A large quantum computer could break RSA and elliptic-curve cryptography. Traffic recorded today could be decrypted then, so key
          exchange matters now; signatures matter once such a computer exists. These checks show where you stand against the NIST
          post-quantum standards (ML-KEM, ML-DSA, SLH-DSA).
        </p>
        <div className={styles.segments} role="radiogroup" aria-label="What to check">
          {CHECKS.map(([id, label]) => (
            <button key={id} type="button" role="radio" aria-checked={check === id} className={check === id ? styles.segmentActive : styles.segment} onClick={() => setCheck(id)}>
              {label}
            </button>
          ))}
        </div>
        <p className={styles.note}>
          Keep up with the standards:{" "}
          <Link href="/app/watchers?preset=post-quantum" data-testid="pq-watch-news">
            watch post-quantum news
          </Link>{" "}
          or{" "}
          <Link href="/app/watchers?preset=nist-pqc" data-testid="pq-watch-nist">
            NIST&apos;s post-quantum updates
          </Link>
          .
        </p>
      </div>
      {check === "tls" && (
        <HostCheck
          key="tls"
          path="/shield/quantum-tls"
          label="Site or host to check"
          placeholder="example.com"
          button="Check TLS"
          help="Opens a few connections that stop at the server's first reply, to see whether it offers the post-quantum key exchange X25519MLKEM768 (and prefers it). Add :port for a port other than 443. Uses 1 of today's Shield checks."
        />
      )}
      {check === "ssh" && (
        <HostCheck
          key="ssh"
          path="/shield/quantum-ssh"
          label="SSH server (host or host:port)"
          placeholder="server.example.com"
          button="Check SSH"
          help="Reads the server's version line and the key exchange methods it lists, in clear text before any login, to see whether mlkem768x25519-sha256 (or sntrup761) is offered. Nothing is logged in to. Port 22 unless you add :port. Uses 1 of today's Shield checks."
        />
      )}
      {check === "code" && <Inventory />}
      {check === "wallet" && <Wallet />}
    </div>
  );
}

function HostCheck({ path, label, placeholder, button, help }: { path: string; label: string; placeholder: string; button: string; help: string }) {
  const [host, setHost] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<ShieldReport | null>(null);
  const [seal, setSeal] = useState<Seal | null>(null);
  async function run(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setReport(null);
    const result = await apiSend<{ report: ShieldReport; seal: Seal }>("POST", path, { host });
    setBusy(false);
    void refreshStatus();
    if (result.ok) {
      setReport(result.data.report);
      setSeal(result.data.seal);
    } else setError(result.error);
  }
  return (
    <>
      <form className={styles.panel} onSubmit={run}>
        <label className={styles.label} htmlFor={`host-${path}`}>
          {label}
        </label>
        <input id={`host-${path}`} className={styles.input} value={host} placeholder={placeholder} onChange={(event) => setHost(event.target.value)} />
        <button type="submit" className={styles.primaryButton} disabled={busy || !host.trim()}>
          {busy ? "Checking…" : button}
        </button>
        <p className={styles.note}>{help}</p>
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
      </form>
      {report && <ReportView report={report} seal={seal} />}
    </>
  );
}

function Inventory() {
  const [text, setText] = useState("");
  const [report, setReport] = useState<ShieldReport | null>(null);
  return (
    <>
      <form
        className={styles.panel}
        onSubmit={(event) => {
          event.preventDefault();
          setReport(quantumCodeReport(text, "pasted text"));
        }}
      >
        <label className={styles.label} htmlFor="pq-code">
          Paste code, a config file (nginx, sshd_config), a public key or package.json
        </label>
        <textarea id="pq-code" className={styles.textarea} rows={12} value={text} onChange={(event) => setText(event.target.value)} spellCheck={false} />
        <label className={styles.label} htmlFor="pq-file">
          …or open a file
        </label>
        <input
          id="pq-file"
          type="file"
          data-testid="pq-file"
          onChange={async (event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file && file.size <= 10 * 1024 * 1024) setReport(quantumCodeReport(await file.text(), file.name));
          }}
        />
        <button type="submit" className={styles.primaryButton} disabled={!text.trim()}>
          List the cryptography
        </button>
        <p className={styles.note}>
          Lists RSA, elliptic-curve and Diffie-Hellman use that a quantum computer could break, and the post-quantum algorithms already in
          place. Runs only in your browser: nothing is sent or stored.
        </p>
      </form>
      {report && <ReportView report={report} />}
    </>
  );
}

function Wallet() {
  const [address, setAddress] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<ShieldReport | null>(null);
  return (
    <>
      <form
        className={styles.panel}
        onSubmit={async (event) => {
          event.preventDefault();
          setBusy(true);
          setError(null);
          setReport(null);
          const result = await walletReport(address);
          setBusy(false);
          if ("error" in result) setError(result.error);
          else setReport(result);
        }}
      >
        <label className={styles.label} htmlFor="pq-wallet">
          Bitcoin or Ethereum address
        </label>
        <input id="pq-wallet" className={styles.input} value={address} placeholder="bc1q… or 0x…" spellCheck={false} onChange={(event) => setAddress(event.target.value)} />
        <button type="submit" className={styles.primaryButton} disabled={busy || !address.trim()}>
          {busy ? "Checking…" : "Check the address"}
        </button>
        <p className={styles.note}>
          Shows whether the address&apos;s public key is already visible on the chain, which is where a quantum computer would strike first.
          Only the public address is used, never a key. Your browser asks mempool.space (Bitcoin) or a public Ethereum node directly; Nythra&apos;s
          server never sees the address. Free, no daily limit.
        </p>
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
      </form>
      {report && <ReportView report={report} />}
    </>
  );
}
