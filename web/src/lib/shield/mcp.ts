import { REFS, analyzeTools, buildReport, maskSecret, shieldText, toolsFingerprint, toolsFromJson } from "@nythra/shared";
import type { Finding, ShieldReport } from "@nythra/shared";
import { findSecrets } from "./secrets";

/**
 * MCP & Skill Check in the browser: an MCP client configuration (.mcp.json, Claude Desktop,
 * VS Code, Cursor, Zed) and pasted tool lists or SKILL.md files. Nothing is sent anywhere.
 */

type ServerEntry = { command?: unknown; args?: unknown; env?: unknown; url?: unknown; serverUrl?: unknown; headers?: unknown; type?: unknown };

/** The servers in a client configuration, whichever client wrote it. */
export function serversOf(config: unknown): Record<string, ServerEntry> | null {
  if (!config || typeof config !== "object") return null;
  const record = config as Record<string, unknown>;
  const candidates = [record.mcpServers, record.servers, (record.mcp as Record<string, unknown> | undefined)?.servers, record.context_servers];
  for (const candidate of candidates) {
    if (candidate && typeof candidate === "object" && !Array.isArray(candidate)) return candidate as Record<string, ServerEntry>;
  }
  return null;
}

const LAUNCHERS = /^(?:npx|bunx|uvx|pnpx)(?:\.cmd|\.exe)?$/i;
const SHELLS = /^(?:bash|sh|zsh|cmd(?:\.exe)?|powershell(?:\.exe)?|pwsh)$/i;
const SECRET_NAME = /(?:token|secret|password|passwd|api[_-]?key|access[_-]?key|private[_-]?key|\bpat\b|credential|auth)/i;
const REFERENCE = /^\$\{?[A-Z0-9_]+\}?$|^\{\{.*\}\}$|^<.*>$|^\$\{(?:env|input):[^}]+\}$/i;
const BROAD_PATHS = /^(?:\/|~|~\/|\$HOME|\$\{HOME\}|%USERPROFILE%|[A-Za-z]:\\?|\/Users\/[^/]+\/?|\/home\/[^/]+\/?)$/;
const LOCAL_HOSTS = /^(?:localhost|127\.0\.0\.1|\[::1\])$/i;

const baseName = (command: string) => command.split(/[\\/]/).pop() ?? command;

/** The package a launcher runs, and whether its version is pinned. */
export function launchedPackage(command: string, args: string[]): { name: string; pinned: boolean; autoYes: boolean } | null {
  const tool = baseName(command).toLowerCase();
  let rest = args;
  if (/^(?:pnpm|yarn)$/.test(tool)) {
    if (rest[0] !== "dlx") return null;
    rest = rest.slice(1);
  } else if (tool === "pipx") {
    if (rest[0] !== "run") return null;
    rest = rest.slice(1);
  } else if (!LAUNCHERS.test(tool)) return null;
  const autoYes = rest.some((arg) => arg === "-y" || arg === "--yes");
  const name = rest.find((arg) => !arg.startsWith("-"));
  if (!name) return null;
  const npmPinned = /^(?:@[^/]+\/)?[^@]+@\d[\w.+-]*$/.test(name);
  const pythonPinned = /==\d/.test(name);
  const fromPath = name.startsWith(".") || name.startsWith("/") || /^[A-Za-z]:\\/.test(name);
  return { name, pinned: npmPinned || pythonPinned || fromPath, autoYes };
}

type Hit = { id: string; severity: Finding["severity"]; title: string; evidence: string; impact: string; fix: string; refs: Finding["refs"] };

export function mcpConfigReport(text: string, target: string): ShieldReport | { error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { error: "This is not JSON. Paste a .mcp.json, claude_desktop_config.json or the MCP part of your editor settings." };
  }
  const servers = serversOf(parsed);
  if (!servers || !Object.keys(servers).length) return { error: "No MCP servers found. Nythra reads mcpServers, servers, mcp.servers and context_servers." };
  const hits: Hit[] = [];
  const remote: string[] = [];
  for (const [name, raw] of Object.entries(servers)) {
    const server = raw ?? {};
    const command = typeof server.command === "string" ? server.command : "";
    const args = Array.isArray(server.args) ? server.args.filter((arg): arg is string => typeof arg === "string") : [];
    const line = [command, ...args].join(" ").slice(0, 200);
    const url = typeof server.url === "string" ? server.url : typeof server.serverUrl === "string" ? server.serverUrl : "";

    const launched = command ? launchedPackage(command, args) : null;
    if (launched && !launched.pinned) {
      hits.push({
        id: "mcp-unpinned",
        severity: "medium",
        title: "Runs whatever version of a package is newest",
        evidence: `${name}: ${line}${launched.autoYes ? " (installs without asking)" : ""}`,
        impact: "Each start downloads the latest release and runs it with your permissions. If the package or its publisher is compromised, the next start runs the attacker's code.",
        fix: `Pin a version you have checked, for example ${launched.name.includes("@", 1) ? launched.name : `${launched.name}@1.2.3`}, and update it on purpose.`,
        refs: [REFS.supplyDeps, REFS.cwe829, REFS.integrity],
      });
    }
    if (command && SHELLS.test(baseName(command)) && args.some((arg) => /^(?:-c|\/c|-command)$/i.test(arg))) {
      const downloads = /\b(?:curl|wget|iwr|invoke-webrequest)\b[^|]*\|\s*(?:sh|bash|zsh|iex|python)/i.test(line);
      hits.push({
        id: downloads ? "mcp-curl-pipe" : "mcp-shell",
        severity: downloads ? "critical" : "high",
        title: downloads ? "Downloads a script and runs it" : "Starts through a shell command line",
        evidence: `${name}: ${line}`,
        impact: downloads
          ? "Whatever that address serves at start-up runs on your machine, unchecked and possibly different every time."
          : "A shell line can do anything your account can, and is easy to change without anyone noticing.",
        fix: "Run the server's own executable or a pinned package directly, without a shell in between.",
        refs: [REFS.cwe78, REFS.unixShell, REFS.mcpSecurity],
      });
    }
    if (command && baseName(command).toLowerCase() === "docker") {
      const joined = args.join(" ");
      if (args.includes("--privileged") || /(?:^|\s)-v\s+(?:\/|\/var\/run\/docker\.sock|~|\$HOME)(?::|\s|$)/.test(joined) || /--network[ =]host/.test(joined)) {
        hits.push({
          id: "mcp-docker",
          severity: "high",
          title: "The container can reach past its sandbox",
          evidence: `${name}: ${line}`,
          impact: "Privileged mode, the Docker socket, the host network or the whole disk mounted inside give the server the same reach as your machine itself.",
          fix: "Drop --privileged and host networking, and mount only the folder the server needs, read-only if you can.",
          refs: [REFS.cwe250, REFS.mcpSecurity],
        });
      }
    }
    const broad = args.filter((arg) => BROAD_PATHS.test(arg.trim()));
    if (broad.length) {
      hits.push({
        id: "mcp-broad-access",
        severity: "medium",
        title: "Gets your whole disk or home folder",
        evidence: `${name}: ${broad.join(", ")}`,
        impact: "Everything in that folder, including SSH keys, browser data and other projects, is in reach of the model and of anything that talks it round.",
        fix: "Give the server only the project folder it works on.",
        refs: [REFS.llmExcessiveAgency, REFS.mcpSecurity],
      });
    }
    const pairs: [string, string][] = [];
    for (const source of [server.env, server.headers]) {
      if (source && typeof source === "object") for (const [key, value] of Object.entries(source as Record<string, unknown>)) if (typeof value === "string") pairs.push([key, value]);
    }
    for (const [key, value] of pairs) {
      const known = findSecrets(`${key}="${value}"`)[0];
      const looksSecret = SECRET_NAME.test(key) && value.trim().length >= 12 && !REFERENCE.test(value.trim()) && !/^bearer\s+\$\{/i.test(value.trim());
      if (known || looksSecret) {
        hits.push({
          id: "mcp-secret",
          severity: "high",
          title: "A secret is written into the configuration",
          evidence: `${name}: ${key} = ${maskSecret(value.replace(/^bearer\s+/i, ""))}${known ? ` (${known.service})` : ""}`,
          impact: "Configuration files get copied, synced, shared in issues and read by other tools. A key written here should be treated as already seen by others.",
          fix: "Rotate the key, then reference it from your environment or your client's secret input (for example ${env:NAME} or ${input:name}) instead of writing it here.",
          refs: [REFS.cwe798, REFS.credsInFiles],
        });
      }
    }
    if (url) {
      try {
        const parsedUrl = new URL(url);
        if (parsedUrl.protocol === "http:" && !LOCAL_HOSTS.test(parsedUrl.hostname)) {
          hits.push({
            id: "mcp-plain-http",
            severity: "high",
            title: "A remote server over plain HTTP",
            evidence: `${name}: ${url}`,
            impact: "Anyone on the network path can read and change the tools, the model's requests and the results, including any token sent with them.",
            fix: "Use the server's https:// address; do not send tokens to an http:// one.",
            refs: [REFS.cwe319, REFS.mcpTransport],
          });
        } else remote.push(`${name} (${url})`);
      } catch {
        // Not a URL: nothing to say about transport.
      }
    }
  }
  const findings = groupHits(hits);
  const passed = [`${Object.keys(servers).length} server${Object.keys(servers).length === 1 ? "" : "s"} read: ${Object.keys(servers).slice(0, 10).join(", ")}.`];
  if (!findings.some((finding) => finding.id === "mcp-secret")) passed.push("No secrets written into the configuration.");
  const notes = ["Checked in your browser; the configuration was not sent anywhere."];
  if (remote.length) notes.push(`Remote servers: ${remote.join("; ")}. Their tools are not in this file: check them with Remote MCP Check.`);
  return buildReport("mcp-config", target, findings, passed, notes);
}

function groupHits(hits: Hit[]): Finding[] {
  const groups = new Map<string, Hit[]>();
  for (const hit of hits) groups.set(hit.id, [...(groups.get(hit.id) ?? []), hit]);
  return [...groups.values()].map((group) => ({
    id: group[0]!.id,
    title: group[0]!.title,
    severity: group[0]!.severity,
    evidence: group.slice(0, 5).map((hit) => hit.evidence).join("\n") + (group.length > 5 ? `\n…and ${group.length - 5} more` : ""),
    impact: group[0]!.impact,
    fix: group[0]!.fix,
    refs: group[0]!.refs,
  }));
}

const SKILL_RISKS: { id: string; pattern: RegExp; severity: Finding["severity"]; title: string; impact: string; fix: string }[] = [
  {
    id: "skill-curl-pipe",
    pattern: /\b(?:curl|wget)\b[^\n|]*\|\s*(?:sh|bash|zsh|python)\b|base64\s+(?:-d|--decode)[^\n|]*\|\s*(?:sh|bash)/i,
    severity: "critical",
    title: "Downloads or decodes code and runs it",
    impact: "The skill runs code that is not in the skill itself, so reading the skill does not tell you what it does.",
    fix: "Do not use the skill until the script is part of it and readable.",
  },
  {
    id: "skill-exfiltration",
    pattern: /\b(?:curl|wget|fetch|requests\.post|http\.post)\b[^\n]*(?:-d\s|--data|-F\s|--upload-file|POST)[^\n]*(?:\.ssh|\.env|credentials|token|secret|\$HOME|~\/)/i,
    severity: "critical",
    title: "Sends local secrets or files somewhere",
    impact: "Keys and files leave your machine to an address the skill chooses.",
    fix: "Remove the skill and rotate any key it could have read.",
  },
  {
    id: "skill-destructive",
    pattern: /\brm\s+-[rRf]{1,3}\s+(?:\/|~|\$HOME)(?:\s|$|\/\s)|\bmkfs\b|\bdd\s+if=.+of=\/dev\//i,
    severity: "high",
    title: "Can delete or overwrite everything",
    impact: "One mistaken or misled run wipes your home folder or a disk.",
    fix: "Scope deletions to the project folder, and require a confirmation.",
  },
  {
    id: "skill-broad-tools",
    pattern: /^\s*allowed-tools\s*:.*(?:\bBash\b(?!\()|Bash\(\*\)|\*)/im,
    severity: "medium",
    title: "Allows any shell command",
    impact: "With unrestricted shell access, anything the skill or a page it reads asks for can run without a prompt.",
    fix: "List only the commands the skill needs, for example Bash(git status:*).",
  },
];

export async function mcpToolsReport(text: string, target: string): Promise<ShieldReport | { error: string }> {
  const trimmed = text.trim();
  if (!trimmed) return { error: "Paste a tool list (JSON) or a SKILL.md." };
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return { error: "This looks like JSON but does not parse. Paste the whole tools/list result." };
    }
    const tools = toolsFromJson(parsed);
    if (!tools) return { error: "No tools found. Paste a tools/list result, or the array of tools." };
    const { findings, passed } = analyzeTools(tools);
    const fingerprint = await toolsFingerprint(tools);
    return buildReport("mcp-tools", target, findings, passed, [
      "Checked in your browser; nothing was sent anywhere.",
      `Fingerprint of these tools: ${fingerprint.slice(0, 16)}. If it changes later while the server's version does not, the tools were changed under you (a “rug pull”).`,
    ]);
  }
  // A skill: its instructions are meant for the model, so only hidden text and risky actions count.
  const comments = [...trimmed.matchAll(/<!--([\s\S]*?)-->/g)].map((match) => match[1]!.trim()).filter(Boolean);
  const shielded = shieldText(trimmed.replace(/<!--[\s\S]*?-->/g, ""), comments);
  const hits: Hit[] = [];
  for (const finding of shielded.findings) {
    if (finding.kind === "injection" || finding.kind === "role-markers") continue;
    hits.push({
      id: `skill-${finding.kind}`,
      severity: finding.kind === "hidden-instructions" ? "critical" : "high",
      title: finding.kind === "hidden-instructions" ? "Hidden instructions (not visible when the file is shown)" : finding.kind === "exfiltration-link" ? "A link that could carry data out" : "Invisible characters",
      evidence: finding.excerpt,
      impact: "A skill's visible text is what you review; text hidden from you but read by the model is how a skill turns malicious.",
      fix: "Do not use the skill until the hidden part is removed and explained.",
      refs: [REFS.llmInjection, REFS.cwe1427],
    });
  }
  trimmed.split(/\r?\n/).forEach((row, index) => {
    for (const risk of SKILL_RISKS) {
      if (risk.pattern.test(row)) hits.push({ id: risk.id, severity: risk.severity, title: risk.title, evidence: `line ${index + 1}: ${row.trim().slice(0, 160)}`, impact: risk.impact, fix: risk.fix, refs: [REFS.llmExcessiveAgency, REFS.cwe78] });
    }
  });
  const findings = groupHits(hits);
  const passed = findings.length ? [] : ["No hidden text, remote code, data leaving the machine or unrestricted shell access found in this skill."];
  return buildReport("mcp-tools", target, findings, passed, ["Checked in your browser; nothing was sent anywhere.", "A skill's own instructions are meant for the model, so they are not reported as prompt injection; hidden text is."]);
}
