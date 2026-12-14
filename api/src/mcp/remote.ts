import { REFS, analyzeTools, buildReport, checkResources, toolsFingerprint } from "@nythra/shared";
import type { Finding, McpTool, ShieldReport, TaskPermissions } from "@nythra/shared";
import { withDeadline } from "../lib/deadline";
import { openableUrl, politeSlot } from "../research/fetch-page";

/**
 * Remote MCP Check: lists a remote MCP server's tools the way an MCP client does, then checks
 * them (shared/src/mcp.ts). Speaks the stateless revision 2026-07-28 first (server/discover, per-
 * request _meta) and falls back to the initialize handshake of earlier revisions, as the
 * specification's backward-compatibility section describes. Only list requests are sent: no tool
 * is ever called.
 */

export const MODERN_VERSION = "2026-07-28";
export const LEGACY_VERSION = "2025-11-25";
const CLIENT_INFO = { name: "NythraBot", version: "1.0" };
const REQUEST_MS = 10_000;
const MAX_BYTES = 1024 * 1024;
const MAX_PAGES = 5;

type RpcMessage = { jsonrpc?: string; id?: number | string | null; result?: Record<string, unknown>; error?: { code: number; message?: string; data?: unknown } };
type Reply = { status: number; headers: Headers; message: RpcMessage | null; text: string };

/** The JSON-RPC response with this id, from a JSON body or an SSE stream. Pure. */
export function rpcReply(contentType: string, body: string, id: number): RpcMessage | null {
  const candidates: unknown[] = [];
  if (/text\/event-stream/i.test(contentType)) {
    for (const event of body.split(/\r?\n\r?\n/)) {
      const data = event
        .split(/\r?\n/)
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).replace(/^ /, ""))
        .join("\n");
      if (!data) continue;
      try {
        candidates.push(JSON.parse(data));
      } catch {
        // Not JSON: skip it.
      }
    }
  } else {
    try {
      candidates.push(JSON.parse(body));
    } catch {
      return null;
    }
  }
  for (const candidate of candidates.flat()) {
    if (candidate && typeof candidate === "object" && (candidate as RpcMessage).jsonrpc === "2.0" && ((candidate as RpcMessage).id === id || (candidate as RpcMessage).id === null)) return candidate as RpcMessage;
  }
  return null;
}

async function post(url: string, body: Record<string, unknown>, headers: Record<string, string>): Promise<Reply | { error: string }> {
  try {
    return await withDeadline(async (signal) => {
      const response = await fetch(url, {
        method: "POST",
        redirect: "manual",
        signal,
        headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "User-Agent": "NythraBot/1.0 (Remote MCP Check; lists tools only)", ...headers },
        body: JSON.stringify(body),
      });
      let text = "";
      if (response.body) {
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let bytes = 0;
        // Stop once the reply to this request has arrived (an SSE stream may stay open).
        while (bytes < MAX_BYTES) {
          const { done, value } = await reader.read();
          if (done) break;
          bytes += value.byteLength;
          text += decoder.decode(value, { stream: true });
          if (typeof body.id === "number" && rpcReply(response.headers.get("Content-Type") ?? "", text, body.id)) break;
        }
        await reader.cancel().catch(() => undefined);
      }
      const message = typeof body.id === "number" ? rpcReply(response.headers.get("Content-Type") ?? "", text, body.id) : null;
      return { status: response.status, headers: response.headers, message, text };
    }, REQUEST_MS);
  } catch {
    return { error: "The server did not answer in time." };
  }
}

const meta = (version: string) => ({
  "io.modelcontextprotocol/protocolVersion": version,
  "io.modelcontextprotocol/clientInfo": CLIENT_INFO,
  "io.modelcontextprotocol/clientCapabilities": {},
});

type Listing = { era: "modern" | "legacy"; version: string; server: string; tools: McpTool[] } | { error: string; auth?: boolean };

function authOrNot(reply: Reply): Listing | null {
  if (reply.status === 401 || reply.status === 403) {
    return { error: "This server asks for sign-in (OAuth) before it lists its tools, so Nythra could not check them. Paste its tools/list result into Tool & Skill Check instead.", auth: true };
  }
  if (reply.status >= 300 && reply.status < 400) return { error: `The address redirects (HTTP ${reply.status}). Give the MCP endpoint itself.` };
  return null;
}

const serverName = (info: unknown) => {
  if (!info || typeof info !== "object") return "an unnamed server";
  const record = info as { name?: unknown; version?: unknown };
  return `${typeof record.name === "string" ? record.name.slice(0, 80) : "an unnamed server"}${typeof record.version === "string" ? ` ${record.version.slice(0, 30)}` : ""}`;
};

async function listModern(url: string): Promise<Listing | null> {
  const discover = await post(url, { jsonrpc: "2.0", id: 1, method: "server/discover", params: { _meta: meta(MODERN_VERSION) } }, { "MCP-Protocol-Version": MODERN_VERSION, "Mcp-Method": "server/discover" });
  if ("error" in discover) return discover;
  const blocked = authOrNot(discover);
  if (blocked) return blocked;
  // A recognized modern error means a modern server; anything else means try the older handshake.
  if (!discover.message?.result) {
    const code = discover.message?.error?.code;
    if (code === -32022) {
      const supported = (discover.message?.error?.data as { supported?: unknown } | undefined)?.supported;
      if (Array.isArray(supported) && supported.includes(LEGACY_VERSION)) return null;
      return { error: `The server speaks MCP versions Nythra does not: ${Array.isArray(supported) ? supported.join(", ") : "unknown"}.` };
    }
    return null;
  }
  const result = discover.message.result;
  const info = result.serverInfo ?? (result._meta as Record<string, unknown> | undefined)?.["io.modelcontextprotocol/serverInfo"];
  const tools: McpTool[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const id = 2 + page;
    const list = await post(url, { jsonrpc: "2.0", id, method: "tools/list", params: { ...(cursor ? { cursor } : {}), _meta: meta(MODERN_VERSION) } }, { "MCP-Protocol-Version": MODERN_VERSION, "Mcp-Method": "tools/list" });
    if ("error" in list) return list;
    const listBlocked = authOrNot(list);
    if (listBlocked) return listBlocked;
    if (!list.message?.result) return { error: `The server answered tools/list with ${list.message?.error?.message ?? `HTTP ${list.status}`}.` };
    const batch = list.message.result.tools;
    if (Array.isArray(batch)) tools.push(...(batch as McpTool[]));
    cursor = typeof list.message.result.nextCursor === "string" ? list.message.result.nextCursor : undefined;
    if (!cursor) break;
  }
  return { era: "modern", version: MODERN_VERSION, server: serverName(info), tools };
}

async function listLegacy(url: string): Promise<Listing> {
  const init = await post(url, { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: LEGACY_VERSION, capabilities: {}, clientInfo: CLIENT_INFO } }, {});
  if ("error" in init) return init;
  const blocked = authOrNot(init);
  if (blocked) return blocked;
  const result = init.message?.result;
  if (!result || typeof result.protocolVersion !== "string") {
    return { error: init.status === 404 || init.status === 405 ? `Nothing answers MCP at this address (HTTP ${init.status}). Give the server's MCP endpoint, often ending in /mcp.` : "The address did not answer like an MCP server." };
  }
  const version = result.protocolVersion;
  const session = init.headers.get("Mcp-Session-Id");
  const headers: Record<string, string> = { "MCP-Protocol-Version": version, ...(session ? { "Mcp-Session-Id": session } : {}) };
  await post(url, { jsonrpc: "2.0", method: "notifications/initialized" }, headers);
  const tools: McpTool[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const id = 2 + page;
    const list = await post(url, { jsonrpc: "2.0", id, method: "tools/list", params: cursor ? { cursor } : {} }, headers);
    if ("error" in list) return list;
    const listBlocked = authOrNot(list);
    if (listBlocked) return listBlocked;
    if (!list.message?.result) return { error: `The server answered tools/list with ${list.message?.error?.message ?? `HTTP ${list.status}`}.` };
    const batch = list.message.result.tools;
    if (Array.isArray(batch)) tools.push(...(batch as McpTool[]));
    cursor = typeof list.message.result.nextCursor === "string" ? list.message.result.nextCursor : undefined;
    if (!cursor) break;
  }
  // End the session politely; it does not matter if the server ignores it.
  if (session) {
    await withDeadline((signal) => fetch(url, { method: "DELETE", signal, headers: { "Mcp-Session-Id": session, "MCP-Protocol-Version": version } }), 5000).catch(() => undefined);
  }
  return { era: "legacy", version, server: serverName(result.serverInfo), tools };
}

export type RemoteOptions = { db: D1Database; permissions: TaskPermissions; testHosts: string[] };

export async function remoteMcpCheck(input: string, options: RemoteOptions): Promise<ShieldReport | { error: string }> {
  const raw = input.trim();
  const target = openableUrl(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`, options.testHosts);
  if (!target) return { error: `${raw} is not a public web address.` };
  const verdict = checkResources([{ kind: "site", url: target.url, host: target.host }], options.permissions);
  if (!verdict.ok) return { error: verdict.reason };
  await politeSlot(options.db, target.host, Date.now);
  const listing = (await listModern(target.url)) ?? (await listLegacy(target.url));
  if ("error" in listing) return { error: listing.error };

  const tools = listing.tools.filter((tool) => tool && typeof tool === "object" && typeof tool.name === "string").slice(0, 300);
  const { findings, passed } = analyzeTools(tools);
  const extra: Finding[] = [];
  if (target.url.startsWith("http://")) {
    extra.push({
      id: "mcp-plain-http",
      title: "Served over plain HTTP",
      severity: "high",
      evidence: target.url,
      impact: "Anyone on the network path can read and change the tools, the model's requests and the results, including any token sent with them.",
      fix: "Serve the MCP endpoint over HTTPS only.",
      refs: [REFS.cwe319, REFS.mcpTransport],
    });
  }
  if (listing.era === "legacy") {
    extra.push({
      id: "mcp-legacy-protocol",
      title: `Speaks an earlier MCP revision (${listing.version})`,
      severity: "info",
      evidence: `server/discover was not understood; the initialize handshake answered with protocol version ${listing.version}.`,
      impact: "It still works with current clients through their backward-compatibility path; newer features (stateless requests, cache hints) are not available.",
      fix: `Update the server's MCP SDK to one that supports ${MODERN_VERSION}.`,
      refs: [REFS.mcpTransport],
    });
  }
  if (!tools.length) passed.push("The server lists no tools.");
  const fingerprint = await toolsFingerprint(tools);
  return buildReport("mcp-remote", target.url, [...findings, ...extra], passed, [
    `Server: ${listing.server}, MCP ${listing.version}. Nythra only listed its tools; no tool was called.`,
    `Fingerprint of the tools: ${fingerprint.slice(0, 16)}. Save this report: if the fingerprint changes while the server's version does not, the tools were changed under you (a “rug pull”).`,
  ]);
}
