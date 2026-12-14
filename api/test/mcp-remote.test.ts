import { describe, expect, it } from "vitest";
import { rpcReply } from "../src/mcp/remote";

describe("reading an MCP server's reply", () => {
  it("reads a JSON body", () => {
    expect(rpcReply("application/json", JSON.stringify({ jsonrpc: "2.0", id: 2, result: { tools: [] } }), 2)?.result).toEqual({ tools: [] });
  });
  it("finds the response with its id in an SSE stream, past notifications", () => {
    const stream = [
      `event: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", method: "notifications/progress", params: { progress: 1 } })}`,
      `event: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", id: 7, result: { ok: true } })}`,
      "",
    ].join("\n\n");
    expect(rpcReply("text/event-stream; charset=utf-8", stream, 7)?.result).toEqual({ ok: true });
    expect(rpcReply("text/event-stream", stream.slice(0, 40), 7)).toBeNull();
  });
  it("accepts an error without an id, and ignores what is not JSON-RPC", () => {
    expect(rpcReply("application/json", JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32000, message: "not initialized" } }), 1)?.error?.code).toBe(-32000);
    expect(rpcReply("text/html", "<html>nope</html>", 1)).toBeNull();
    expect(rpcReply("application/json", JSON.stringify({ hello: "world" }), 1)).toBeNull();
  });
});
