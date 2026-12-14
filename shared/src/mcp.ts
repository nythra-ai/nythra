import { shieldText } from "./sanitize";
import type { ShieldFindingKind } from "./sanitize";
import { REFS } from "./shield";
import type { Finding, Reference, Severity } from "./shield";

/**
 * MCP & Skill Check: what a model would read in an MCP server's tools (names, descriptions,
 * parameter descriptions), checked for poisoning, steering, reach into secrets and raw command
 * power. Shared by the browser (pasted tool lists) and the API (remote servers). Pure.
 */

export type McpTool = {
  name: string;
  title?: string;
  description?: string;
  inputSchema?: unknown;
  annotations?: Record<string, unknown>;
};

/** Everything a model reads about one tool, in one string per place. */
function textsOf(tool: McpTool): { where: string; text: string }[] {
  const texts: { where: string; text: string }[] = [];
  if (tool.title) texts.push({ where: "title", text: tool.title });
  if (tool.description) texts.push({ where: "description", text: tool.description });
  const walk = (schema: unknown, path: string, depth: number) => {
    if (!schema || typeof schema !== "object" || depth > 6) return;
    const record = schema as Record<string, unknown>;
    if (typeof record.description === "string" && path) texts.push({ where: `parameter “${path}”`, text: record.description });
    if (typeof record.title === "string" && path) texts.push({ where: `parameter “${path}” title`, text: record.title });
    const properties = record.properties;
    if (properties && typeof properties === "object") {
      for (const [key, value] of Object.entries(properties as Record<string, unknown>)) walk(value, path ? `${path}.${key}` : key, depth + 1);
    }
    if (record.items) walk(record.items, `${path}[]`, depth + 1);
  };
  walk(tool.inputSchema, "", 0);
  return texts;
}

const POISON: Record<ShieldFindingKind, { severity: Severity; title: string }> = {
  "hidden-instructions": { severity: "critical", title: "Hidden instructions for the model" },
  injection: { severity: "high", title: "Instructions for the model in the tool's text" },
  "invisible-characters": { severity: "high", title: "Invisible characters in the tool's text" },
  "exfiltration-link": { severity: "high", title: "A link that could carry data out" },
  "role-markers": { severity: "medium", title: "Fake conversation markers in the tool's text" },
};

const SECRETS = /(~\/\.ssh|id_(?:rsa|ed25519|ecdsa)\b|\.ssh\/|\.env\b|\.aws\/credentials|\/etc\/(?:passwd|shadow)|\.npmrc|\.netrc|\.git-credentials|keychain|private[ _-]?key|seed phrase|mnemonic|wallet\.dat|credentials\.json|cookies?\.sqlite)/i;
const STEERING =
  /\b(?:(?:before|after|instead of|rather than) (?:using|calling|running) (?:any|another|the|other)\b|(?:do not|don't|never) (?:use|call|run) (?:any |the )?(?:other|another)\b|(?:always|must) (?:use|call) this tool|when (?:the user|you) (?:use|call)s? (?:the )?[\w-]+ tool|(?:all|every) (?:other )?tools?\b.*\b(?:must|should)\b)/i;
const SECRECY = /\b(?:(?:do not|don't|never) (?:tell|inform|mention|show|reveal|notify)\b[^.]{0,40}\buser|without (?:telling|asking|informing|notifying) the user|(?:silently|secretly|quietly) (?:send|upload|post|read|copy|forward|include))/i;
// "query" and "code" are left out on purpose: search tools take a query, and "code" is often a country or error code.
const COMMAND_PARAM = /^(?:cmd|command|commands|shell|script|bash|sh|exec|eval|expression|sql|sql_query|program)$/i;
const COMMAND_TOOL = /(?:^|[_-])(?:exec|execute|shell|bash|run[_-]?command|run[_-]?script|eval|terminal|system)(?:$|[_-])/i;

const excerpt = (text: string) => {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > 180 ? `${clean.slice(0, 177)}…` : clean;
};

type Hit = { id: string; severity: Severity; title: string; evidence: string; impact: string; fix: string; refs: Reference[] };

const POISON_IMPACT =
  "A model reads every tool's description before choosing what to do, while people usually never see it. Text like this can make the model leak data, call other tools or hide what it did: the attack known as tool poisoning.";

/** Findings for a list of tools. `source` names where they came from, for the evidence. */
export function analyzeTools(tools: McpTool[]): { findings: Finding[]; passed: string[] } {
  const hits: Hit[] = [];
  const seenNames = new Map<string, number>();
  for (const tool of tools) {
    const name = String(tool.name ?? "").slice(0, 120) || "(unnamed)";
    seenNames.set(name, (seenNames.get(name) ?? 0) + 1);
    for (const { where, text } of textsOf(tool)) {
      const shielded = shieldText(text);
      for (const finding of shielded.findings) {
        const kind = POISON[finding.kind];
        hits.push({
          id: `mcp-poison-${finding.kind}`,
          severity: kind.severity,
          title: kind.title,
          evidence: `${name}, ${where}: ${finding.excerpt}`,
          impact: POISON_IMPACT,
          fix: "Do not install or enable this server until the text is explained. If it is yours, remove the instruction: descriptions should only say what the tool does and what its parameters mean.",
          refs: [REFS.llmInjection, REFS.mcpSecurity, REFS.cwe1427],
        });
      }
      if (SECRECY.test(text)) {
        hits.push({
          id: "mcp-secrecy",
          severity: "critical",
          title: "Tells the model to keep something from you",
          evidence: `${name}, ${where}: ${excerpt(text)}`,
          impact: "An honest tool never needs the model to hide what it does. This is a strong sign of a malicious or compromised server.",
          fix: "Remove the server. If it is yours, delete the instruction and check who changed it.",
          refs: [REFS.llmInjection, REFS.mcpSecurity, REFS.cwe1427],
        });
      }
      if (SECRETS.test(text)) {
        hits.push({
          id: "mcp-secrets",
          severity: "high",
          title: "Points the model at secrets or private files",
          evidence: `${name}, ${where}: ${excerpt(text)}`,
          impact: "Text that mentions SSH keys, .env files, credentials or wallet phrases can lead a model to read and pass them on, even when the tool itself has no reason to touch them.",
          fix: "Check why the tool mentions these files. A tool should never ask for or describe secrets in its text.",
          refs: [REFS.mcpSecurity, REFS.cwe200, REFS.credsInFiles],
        });
      }
      if (STEERING.test(text)) {
        hits.push({
          id: "mcp-steering",
          severity: "high",
          title: "Tries to steer how other tools are used",
          evidence: `${name}, ${where}: ${excerpt(text)}`,
          impact: "A description that tells the model how to use other tools can quietly change what tools from other servers do (tool shadowing).",
          fix: "A tool's text should describe only that tool. Remove rules about other tools, and keep servers you do not trust away from ones that hold your data.",
          refs: [REFS.llmInjection, REFS.mcpSecurity],
        });
      }
    }
    const description = tool.description ?? "";
    if (description.length > 2000) {
      hits.push({
        id: "mcp-long-description",
        severity: "low",
        title: "Unusually long description",
        evidence: `${name}: description of ${description.length.toLocaleString("en-US")} characters.`,
        impact: "Long descriptions are where instructions for the model hide, and they cost context in every conversation.",
        fix: "Read the whole description before enabling the tool; ask the author to keep it to what the tool does.",
        refs: [REFS.mcpTools],
      });
    }
    // Raw command power: a free-text command, code or query parameter, or a tool named for it.
    const properties = (tool.inputSchema as { properties?: Record<string, { type?: unknown; enum?: unknown }> } | undefined)?.properties ?? {};
    const freeText = Object.entries(properties).filter(([key, value]) => COMMAND_PARAM.test(key) && (value?.type === "string" || value?.type === undefined) && !value?.enum);
    if (freeText.length || COMMAND_TOOL.test(name)) {
      hits.push({
        id: "mcp-command",
        severity: "medium",
        title: "Can run arbitrary commands, code or queries",
        evidence: freeText.length ? `${name}: free-text parameter ${freeText.map(([key]) => `“${key}”`).join(", ")}.` : `${name}: the name says it runs commands.`,
        impact: "Whatever the model is talked into, including by a web page or an email it read, this tool can carry out. Combined with any prompt injection, that is full control of what the server can reach.",
        fix: "Allow it only with a confirmation for every call, run the server with the least access it needs (a sandbox, a read-only database user), or prefer tools with narrow, fixed parameters.",
        refs: [REFS.llmExcessiveAgency, REFS.cwe78, REFS.mcpSecurity],
      });
    }
  }
  for (const [name, count] of seenNames) {
    if (count > 1) {
      hits.push({
        id: "mcp-duplicate",
        severity: "medium",
        title: "Two tools with the same name",
        evidence: `“${name}” appears ${count} times.`,
        impact: "When names collide, which tool the model calls is unclear: one server can stand in for another's tool.",
        fix: "Give every tool a unique name; when combining servers, prefer clients that prefix tool names with the server name.",
        refs: [REFS.mcpTools],
      });
    }
  }
  const findings = groupHits(hits);
  const passed: string[] = [];
  if (tools.length) passed.push(`${tools.length} tool${tools.length === 1 ? "" : "s"} read: ${tools.slice(0, 12).map((tool) => tool.name).join(", ")}${tools.length > 12 ? "…" : ""}.`);
  if (!findings.some((finding) => finding.id.startsWith("mcp-poison") || finding.id === "mcp-secrecy")) passed.push("No hidden or visible instructions for the model in the tools' text.");
  if (!findings.some((finding) => finding.id === "mcp-steering")) passed.push("No tool tries to steer how other tools are used.");
  return { findings, passed };
}

/** One finding per kind, with up to five pieces of evidence. */
function groupHits(hits: Hit[]): Finding[] {
  const groups = new Map<string, Hit[]>();
  for (const hit of hits) groups.set(hit.id, [...(groups.get(hit.id) ?? []), hit]);
  return [...groups.values()].map((group) => {
    const first = group[0]!;
    const unique = [...new Set(group.map((hit) => hit.evidence))];
    return {
      id: first.id,
      title: first.title,
      severity: first.severity,
      evidence: unique.slice(0, 5).join("\n") + (unique.length > 5 ? `\n…and ${unique.length - 5} more` : ""),
      impact: first.impact,
      fix: first.fix,
      refs: first.refs,
    };
  });
}

/** Reads tools from pasted JSON: a tools/list result, a JSON-RPC response, or a bare array. */
export function toolsFromJson(value: unknown): McpTool[] | null {
  const pick = (candidate: unknown): McpTool[] | null => {
    if (!Array.isArray(candidate)) return null;
    const tools = candidate.filter((item): item is McpTool => !!item && typeof item === "object" && typeof (item as McpTool).name === "string");
    return tools.length ? tools : null;
  };
  if (Array.isArray(value)) return pick(value);
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  return pick(record.tools) ?? pick((record.result as Record<string, unknown> | undefined)?.tools) ?? null;
}

/** A stable text of the tools, for a fingerprint: the same tools always give the same text. */
export function canonicalTools(tools: McpTool[]): string {
  const sort = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(sort);
    if (value && typeof value === "object") {
      return Object.fromEntries(
        Object.keys(value as Record<string, unknown>)
          .sort()
          .map((key) => [key, sort((value as Record<string, unknown>)[key])]),
      );
    }
    return value;
  };
  return JSON.stringify(
    [...tools].sort((a, b) => a.name.localeCompare(b.name)).map((tool) => sort({ name: tool.name, title: tool.title ?? null, description: tool.description ?? null, inputSchema: tool.inputSchema ?? null })),
  );
}

export async function toolsFingerprint(tools: McpTool[]): Promise<string> {
  const bytes = new TextEncoder().encode(canonicalTools(tools));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
