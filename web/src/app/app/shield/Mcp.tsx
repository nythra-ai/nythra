"use client";

import { useState } from "react";
import type { Seal, ShieldReport } from "@nythra/shared";
import { apiSend } from "@/lib/api";
import { mcpConfigReport, mcpToolsReport } from "@/lib/shield/mcp";
import { refreshStatus } from "@/lib/status";
import { ReportView } from "./ReportView";
import styles from "./shield.module.css";

type Check = "config" | "tools" | "remote";
const CHECKS: [Check, string][] = [
  ["config", "Config"],
  ["tools", "Tools & skills"],
  ["remote", "Remote server"],
];

/** MCP & Skill Check: the servers an AI client runs, the tools they offer, and agent skills. */
export function Mcp() {
  const [check, setCheck] = useState<Check>("config");
  return (
    <>
      <div className={styles.panel}>
        <p className={styles.note}>
          MCP servers and skills give an AI model tools. The model reads every tool&apos;s description, which people rarely see, so a
          poisoned description, an unpinned package or a leaked key in a config is a way in. These checks read what the model would read;
          no tool is ever called.
        </p>
        <div className={styles.segments} role="radiogroup" aria-label="What to check">
          {CHECKS.map(([id, label]) => (
            <button key={id} type="button" role="radio" aria-checked={check === id} className={check === id ? styles.segmentActive : styles.segment} onClick={() => setCheck(id)}>
              {label}
            </button>
          ))}
        </div>
      </div>
      {check === "config" && <Config />}
      {check === "tools" && <Tools />}
      {check === "remote" && <Remote />}
    </>
  );
}

function Config() {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<ShieldReport | null>(null);
  const run = (content: string, target: string) => {
    const result = mcpConfigReport(content, target);
    if ("error" in result) {
      setError(result.error);
      setReport(null);
    } else {
      setError(null);
      setReport(result);
    }
  };
  return (
    <>
      <form
        className={styles.panel}
        onSubmit={(event) => {
          event.preventDefault();
          run(text, "pasted configuration");
        }}
      >
        <label className={styles.label} htmlFor="mcp-config">
          Paste an MCP configuration (.mcp.json, claude_desktop_config.json, or your editor&apos;s MCP settings)
        </label>
        <textarea id="mcp-config" className={styles.textarea} rows={12} value={text} onChange={(event) => setText(event.target.value)} spellCheck={false} />
        <label className={styles.label} htmlFor="mcp-config-file">
          …or open the file
        </label>
        <input
          id="mcp-config-file"
          type="file"
          accept=".json,application/json"
          onChange={async (event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file && file.size <= 1024 * 1024) run(await file.text(), file.name);
          }}
        />
        <button type="submit" className={styles.primaryButton} disabled={!text.trim()}>
          Check the configuration
        </button>
        <p className={styles.note}>
          Looks for unpinned packages, shell and Docker set-ups that reach too far, whole-disk access, keys written into the file, and remote
          servers over plain HTTP. Runs only in your browser: nothing is sent, and any key found is shown masked.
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

function Tools() {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<ShieldReport | null>(null);
  const run = async (content: string, target: string) => {
    const result = await mcpToolsReport(content, target);
    if ("error" in result) {
      setError(result.error);
      setReport(null);
    } else {
      setError(null);
      setReport(result);
    }
  };
  return (
    <>
      <form
        className={styles.panel}
        onSubmit={(event) => {
          event.preventDefault();
          void run(text, "pasted tools");
        }}
      >
        <label className={styles.label} htmlFor="mcp-tools">
          Paste a server&apos;s tool list (the tools/list result, JSON) or a SKILL.md
        </label>
        <textarea id="mcp-tools" className={styles.textarea} rows={12} value={text} onChange={(event) => setText(event.target.value)} spellCheck={false} />
        <label className={styles.label} htmlFor="mcp-tools-file">
          …or open the file
        </label>
        <input
          id="mcp-tools-file"
          type="file"
          accept=".json,.md,application/json,text/markdown,text/plain"
          onChange={async (event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file && file.size <= 1024 * 1024) await run(await file.text(), file.name);
          }}
        />
        <button type="submit" className={styles.primaryButton} disabled={!text.trim()}>
          Check the tools
        </button>
        <p className={styles.note}>
          Tools: hidden instructions for the model, links that could carry data out, steering of other tools, reach into secrets, and free-text
          command parameters, plus a fingerprint to spot later changes. Skills: hidden text, remote code, data leaving the machine and
          unrestricted shell access. Runs only in your browser.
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

function Remote() {
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<ShieldReport | null>(null);
  const [seal, setSeal] = useState<Seal | null>(null);
  return (
    <>
      <form
        className={styles.panel}
        onSubmit={async (event) => {
          event.preventDefault();
          setBusy(true);
          setError(null);
          setReport(null);
          const result = await apiSend<{ report: ShieldReport; seal: Seal }>("POST", "/shield/mcp-remote", { url });
          setBusy(false);
          void refreshStatus();
          if (result.ok) {
            setReport(result.data.report);
            setSeal(result.data.seal);
          } else setError(result.error);
        }}
      >
        <label className={styles.label} htmlFor="mcp-remote">
          Address of a remote MCP server
        </label>
        <input id="mcp-remote" className={styles.input} value={url} placeholder="https://example.com/mcp" onChange={(event) => setUrl(event.target.value)} />
        <button type="submit" className={styles.primaryButton} disabled={busy || !url.trim()}>
          {busy ? "Checking…" : "Check the server"}
        </button>
        <p className={styles.note}>
          Connects the way an MCP client does (MCP 2026-07-28, or the earlier handshake for older servers), lists the tools and checks them.
          No tool is called. Servers that need sign-in cannot be listed; paste their tool list above instead. Uses 1 of today&apos;s Shield
          checks.
        </p>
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
