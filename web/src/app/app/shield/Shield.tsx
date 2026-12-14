"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { injectionReport, shieldText } from "@nythra/shared";
import type { MeResponse, Seal, ShieldReport } from "@nythra/shared";
import { apiGet, apiSend } from "@/lib/api";
import { cicdReport } from "@/lib/shield/cicd";
import { dependencyReport, fetchFromGitHub, parseManifest, repoOf } from "@/lib/shield/deps";
import { handWatchPackages } from "@/lib/watch-handoff";
import { secretsReport } from "@/lib/shield/secrets";
import { refreshStatus } from "@/lib/status";
import { Mcp } from "./Mcp";
import { ReportView } from "./ReportView";
import styles from "./shield.module.css";

type Tab = "site" | "dependencies" | "secrets" | "cicd" | "injection" | "mcp";
const TABS: [Tab, string][] = [
  ["site", "Site Check"],
  ["dependencies", "Dependencies"],
  ["secrets", "Secret leaks"],
  ["cicd", "CI/CD"],
  ["injection", "Prompt injection"],
  ["mcp", "MCP & Skills"],
];

export function Shield({ embedded = false }: { embedded?: boolean } = {}) {
  const [tab, setTab] = useState<Tab>("site");
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  useEffect(() => {
    apiGet<MeResponse>("/me").then((result) => setSignedIn(result.ok ? Boolean(result.data.user) : false));
  }, []);
  return (
    <div className={styles.page}>
      {!embedded && (
        <>
          <h1 className={styles.title}>Shield</h1>
        <p className={styles.lead}>
          Passive, defensive security checks for what you own. Shield reads what any visitor or public record shows; it never attacks,
          scans ports or guesses hidden paths. Secret, CI/CD and text checks run entirely in your browser.
        </p>
        </>
      )}
      <div className={styles.tabs} role="tablist">
        {TABS.map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? styles.tabActive : styles.tab} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>
      {tab === "site" && <ServerCheck key="site" signedIn={signedIn} path="/shield/site-check" label="Address of your site" placeholder="https://example.com" button="Check the site" help="One normal visit (following redirects), public DNS records for email (SPF, DMARC, DKIM) and /.well-known/security.txt. Uses 1 of today's Shield checks." />}
      {tab === "dependencies" && <Dependencies signedIn={signedIn} />}
      {tab === "secrets" && <Secrets />}
      {tab === "cicd" && <CiCd />}
      {tab === "injection" && <Injection signedIn={signedIn} />}
      {tab === "mcp" && <Mcp />}
    </div>
  );
}

function ServerCheck({ signedIn, path, label, placeholder, button, help }: { signedIn: boolean | null; path: string; label: string; placeholder: string; button: string; help: string }) {
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<ShieldReport | null>(null);
  const [seal, setSeal] = useState<Seal | null>(null);
  if (signedIn === null) return null;
  async function run(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setReport(null);
    const result = await apiSend<{ report: ShieldReport; seal: Seal }>("POST", path, { url });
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
        <label className={styles.label} htmlFor={`url-${path}`}>
          {label}
        </label>
        <input id={`url-${path}`} className={styles.input} value={url} placeholder={placeholder} onChange={(event) => setUrl(event.target.value)} />
        <button type="submit" className={styles.primaryButton} disabled={busy || !url.trim()}>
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

function Dependencies({ signedIn }: { signedIn: boolean | null }) {
  const [repo, setRepo] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<ShieldReport | null>(null);
  const [watchable, setWatchable] = useState<{ packages: { name: string; version: string }[]; source: string } | null>(null);
  const router = useRouter();
  if (signedIn === null) return null;

  async function run(text: string, target: string) {
    setError(null);
    setReport(null);
    const parsed = parseManifest(text);
    setWatchable("error" in parsed ? null : { packages: parsed.dependencies.map((dependency) => ({ name: dependency.name, version: dependency.version })), source: target });
    const started = await apiSend("POST", "/shield/start", { kind: "dependencies" });
    void refreshStatus();
    if (!started.ok) {
      setBusy(null);
      setError(started.error);
      return;
    }
    try {
      const result = await dependencyReport(text, target, setBusy);
      if ("error" in result) setError(result.error);
      else setReport(result);
    } catch (problem) {
      setError(`The check could not finish: ${problem instanceof Error ? problem.message : "a lookup failed"}. Please try again.`);
    }
    setBusy(null);
  }

  return (
    <>
      <div className={styles.panel}>
        <label className={styles.label} htmlFor="deps-file">
          Upload package-lock.json or package.json
        </label>
        <input
          id="deps-file"
          type="file"
          accept=".json,application/json"
          data-testid="deps-file"
          onChange={async (event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (!file) return;
            if (file.size > 10 * 1024 * 1024) {
              setError("This file is larger than 10 MB.");
              return;
            }
            setBusy("Reading the file…");
            await run(await file.text(), file.name);
          }}
        />
        <form
          className={styles.inline}
          onSubmit={async (event) => {
            event.preventDefault();
            const name = repoOf(repo);
            if (!name) {
              setError("Give a public GitHub repository as owner/name or its github.com address.");
              return;
            }
            setBusy("Reading the repository from GitHub…");
            const fetched = await fetchFromGitHub(name);
            if ("error" in fetched) {
              setBusy(null);
              setError(fetched.error);
              return;
            }
            await run(fetched.text, `github.com/${name} (${fetched.file})`);
          }}
        >
          <label className={styles.label} htmlFor="deps-repo">
            …or a public GitHub repository
          </label>
          <input id="deps-repo" className={styles.input} value={repo} placeholder="owner/repository" onChange={(event) => setRepo(event.target.value)} />
          <button type="submit" className={styles.button} disabled={busy !== null || !repo.trim()}>
            Check the repository
          </button>
        </form>
        <p className={styles.note}>
          npm projects. Known vulnerabilities come from OSV.dev; look-alike names, missing, new or rarely used packages and install
          scripts come from the npm registry. The lookups go from your browser straight to those services. Uses 1 of today&apos;s Shield checks.
        </p>
        {busy && (
          <p className={styles.note} role="status">
            {busy}
          </p>
        )}
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
      </div>
      {report && <ReportView report={report} />}
      {report && watchable && (
        <div className={styles.panel}>
          <p className={styles.note}>
            New advisories appear for old versions too. A Security Watch asks OSV.dev about these {watchable.packages.length} exact versions every week, without AI, and tells
            you only what is new.
          </p>
          <button
            type="button"
            className={styles.button}
            data-testid="watch-deps"
            onClick={() => {
              handWatchPackages(watchable.packages, watchable.source);
              router.push("/app/watchers?kind=dependencies");
            }}
          >
            Watch for new advisories
          </button>
        </div>
      )}
    </>
  );
}

function Secrets() {
  const [text, setText] = useState("");
  const [report, setReport] = useState<ShieldReport | null>(null);
  return (
    <>
      <form
        className={styles.panel}
        onSubmit={(event) => {
          event.preventDefault();
          setReport(secretsReport(text, "pasted text"));
        }}
      >
        <label className={styles.label} htmlFor="secret-text">
          Paste code, a config file or a log
        </label>
        <textarea id="secret-text" className={styles.textarea} rows={10} value={text} onChange={(event) => setText(event.target.value)} spellCheck={false} />
        <label className={styles.label} htmlFor="secret-file">
          …or open a text file
        </label>
        <input
          id="secret-file"
          type="file"
          data-testid="secret-file"
          onChange={async (event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file && file.size <= 10 * 1024 * 1024) setReport(secretsReport(await file.text(), file.name));
          }}
        />
        <button type="submit" className={styles.primaryButton} disabled={!text.trim()}>
          Look for secrets
        </button>
        <p className={styles.note}>Runs only in your browser: nothing is sent, nothing is stored, and any secret found is shown masked.</p>
      </form>
      {report && <ReportView report={report} />}
    </>
  );
}

function CiCd() {
  const [text, setText] = useState("");
  const [repo, setRepo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [reports, setReports] = useState<ShieldReport[]>([]);
  const check = (content: string, target: string) => {
    const result = cicdReport(content, target);
    if ("error" in result) {
      setError(result.error);
      return null;
    }
    return result;
  };
  return (
    <>
      <form
        className={styles.panel}
        onSubmit={(event) => {
          event.preventDefault();
          setError(null);
          const result = check(text, "pasted workflow");
          setReports(result ? [result] : []);
        }}
      >
        <label className={styles.label} htmlFor="cicd-text">
          Paste a GitHub Actions workflow (.github/workflows/*.yml)
        </label>
        <textarea id="cicd-text" className={styles.textarea} rows={12} value={text} onChange={(event) => setText(event.target.value)} spellCheck={false} />
        <button type="submit" className={styles.primaryButton} disabled={!text.trim()}>
          Check the workflow
        </button>
      </form>
      <form
        className={styles.panel}
        onSubmit={async (event) => {
          event.preventDefault();
          setError(null);
          setReports([]);
          const name = repoOf(repo);
          if (!name) {
            setError("Give a public GitHub repository as owner/name.");
            return;
          }
          const list = await fetch(`https://api.github.com/repos/${name}/contents/.github/workflows`);
          if (!list.ok) {
            setError(list.status === 404 ? "That public repository has no .github/workflows folder." : "GitHub did not answer; try again later or paste the file.");
            return;
          }
          const files = ((await list.json()) as { name: string; path: string }[]).filter((file) => /\.ya?ml$/.test(file.name)).slice(0, 10);
          const found: ShieldReport[] = [];
          for (const file of files) {
            const raw = await fetch(`https://api.github.com/repos/${name}/contents/${file.path}`, { headers: { Accept: "application/vnd.github.raw+json" } });
            if (!raw.ok) continue;
            const result = check(await raw.text(), `github.com/${name}/${file.path}`);
            if (result) found.push(result);
          }
          setReports(found);
        }}
      >
        <label className={styles.label} htmlFor="cicd-repo">
          …or check every workflow in a public GitHub repository
        </label>
        <input id="cicd-repo" className={styles.input} value={repo} placeholder="owner/repository" onChange={(event) => setRepo(event.target.value)} />
        <button type="submit" className={styles.button} disabled={!repo.trim()}>
          Check the repository
        </button>
        <p className={styles.note}>Checked in your browser; files are read from GitHub directly and not sent to Nythra.</p>
      </form>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      {reports.map((report) => (
        <ReportView key={report.target} report={report} />
      ))}
    </>
  );
}

function Injection({ signedIn }: { signedIn: boolean | null }) {
  const [text, setText] = useState("");
  const [report, setReport] = useState<ShieldReport | null>(null);
  return (
    <>
      <form
        className={styles.panel}
        onSubmit={(event) => {
          event.preventDefault();
          setReport(injectionReport("pasted text", shieldText(text), "No hidden or visible instructions for AI were found in this text."));
        }}
      >
        <label className={styles.label} htmlFor="injection-text">
          Paste text your AI will read (a page, an email, a document)
        </label>
        <textarea id="injection-text" className={styles.textarea} rows={8} value={text} onChange={(event) => setText(event.target.value)} />
        <button type="submit" className={styles.primaryButton} disabled={!text.trim()}>
          Scan the text
        </button>
        <p className={styles.note}>Scanned in your browser with the same shield Nythra uses on everything it reads.</p>
      </form>
      {report && <ReportView report={report} />}
      <ServerCheck key="injection" signedIn={signedIn} path="/shield/scan-page" label="…or scan a web page" placeholder="https://example.com/page" button="Scan the page" help="Reads the page like Research Desk does (robots.txt and your site permissions apply), including text hidden from people. Uses 1 of today's Shield checks." />
    </>
  );
}
