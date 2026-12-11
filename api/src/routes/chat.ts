import { Hono } from "hono";
import type { Context } from "hono";
import { CHAT_LIMITS, MODELS, isWorkspaceId } from "@nythra/shared";
import type {
  ChatContext,
  ChatMessage as ApiChatMessage,
  ChatStreamEvent,
  ConversationResponse,
  ConversationsResponse,
  ConversationSummary,
  GuestTurn,
  WorkspaceId,
} from "@nythra/shared";
import type { AppEnv } from "../lib/app-env";
import { randomToken } from "../lib/crypto";
import { GateError, gateOf, startAi } from "../lib/gateway";
import { fail, readJson } from "../lib/http";
import type { ChatMessage } from "../lib/openrouter";
import { utcDay } from "../lib/time";
import { contextBlock, systemPrompt } from "../prompts/system";
import { shieldText } from "../shield/sanitize";

export const chat = new Hono<AppEnv>();

const KNOWN_LABELS = new Map(Object.values(MODELS).map((model) => [model.id, model.label]));
export function modelLabel(id: string | null): string | null {
  if (!id) return null;
  return KNOWN_LABELS.get(id) ?? id;
}

/* ---------- input checks (pure, unit tested) ---------- */

export function cleanText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.replace(/\r\n/g, "\n").trim();
  return text.length > 0 && text.length <= max ? text : null;
}

export function parseContext(value: unknown): ChatContext | null | "invalid" {
  if (value === undefined || value === null) return null;
  if (typeof value !== "object" || Array.isArray(value)) return "invalid";
  const raw = value as { title?: unknown; items?: unknown };
  const title = cleanText(raw.title, 200);
  if (!title || !Array.isArray(raw.items) || raw.items.length === 0 || raw.items.length > 20) return "invalid";
  const items: ChatContext["items"] = [];
  let total = title.length;
  for (const item of raw.items as unknown[]) {
    const entry = item as { label?: unknown; body?: unknown } | null;
    const label = cleanText(entry?.label, 120);
    const raw = cleanText(entry?.body, CHAT_LIMITS.contextChars);
    if (!label || !raw) return "invalid";
    // Attached material comes from outside (a page, a file): it goes through the shield first.
    const body = shieldText(raw).text || "(Nothing was left after hidden instructions were removed.)";
    total += label.length + body.length;
    items.push({ label, body });
  }
  return total <= CHAT_LIMITS.contextChars ? { title, items } : "invalid";
}

export function parseGuestHistory(value: unknown): GuestTurn[] | "invalid" {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > CHAT_LIMITS.historyMessages * 2) return "invalid";
  const turns: GuestTurn[] = [];
  let total = 0;
  for (const item of value as unknown[]) {
    const turn = item as { role?: unknown; content?: unknown; context?: unknown } | null;
    if (turn?.role !== "user" && turn?.role !== "assistant") return "invalid";
    // Answers can be longer than questions.
    const content = cleanText(turn.content, turn.role === "user" ? CHAT_LIMITS.messageChars : CHAT_LIMITS.messageChars * 2);
    if (!content) return "invalid";
    const context = turn.role === "user" ? parseContext(turn.context) : null;
    if (context === "invalid") return "invalid";
    total += content.length + (context ? JSON.stringify(context).length : 0);
    if (total > CHAT_LIMITS.guestHistoryChars) return "invalid";
    turns.push({ role: turn.role, content: turn.role === "user" ? userTurn(content, context) : content });
  }
  return turns;
}

/** The title of a new conversation: its first line, shortened at a word boundary. No AI call. */
export function titleFrom(message: string): string {
  const line = message.split("\n").find((row) => row.trim())?.trim() ?? "New conversation";
  if (line.length <= 60) return line;
  const cut = line.slice(0, 60);
  return `${cut.slice(0, cut.lastIndexOf(" ") > 30 ? cut.lastIndexOf(" ") : 60)}…`;
}

/** The last N turns, always starting with a user turn. */
export function trimHistory(turns: GuestTurn[]): GuestTurn[] {
  let recent = turns.slice(-CHAT_LIMITS.historyMessages);
  while (recent.length && recent[0]!.role !== "user") recent = recent.slice(1);
  return recent;
}

/* ---------- storage ---------- */

export type MessageRow = {
  id: string;
  role: "user" | "assistant";
  content: string;
  reply_to: string | null;
  model: string | null;
  mode: string | null;
  status: string;
  workspace: string | null;
  context: string | null;
  created_at: number;
};

type ConversationRow = { id: string; title: string; workspace: string | null; updated_at: number };

function summary(row: ConversationRow): ConversationSummary {
  return { id: row.id, title: row.title, workspace: row.workspace, updatedAt: new Date(row.updated_at).toISOString() };
}

function toApiMessage(row: MessageRow): ApiChatMessage {
  return {
    id: row.id,
    role: row.role,
    content: row.content,
    replyTo: row.reply_to,
    model: row.model,
    modelLabel: modelLabel(row.model),
    mode: (row.mode as ApiChatMessage["mode"]) ?? null,
    status: row.status as ApiChatMessage["status"],
    context: row.context ? (JSON.parse(row.context) as ChatContext) : null,
    workspace: row.workspace,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

export async function ownConversation(db: D1Database, userId: string, id: unknown) {
  if (typeof id !== "string" || id.length > 64) return null;
  return db
    .prepare("SELECT id, title, workspace, updated_at FROM conversations WHERE id = ?1 AND user_id = ?2")
    .bind(id, userId)
    .first<ConversationRow>();
}

export async function messagesOf(db: D1Database, conversationId: string) {
  const { results } = await db
    .prepare(
      `SELECT id, role, content, reply_to, model, mode, status, workspace, context, created_at
       FROM messages WHERE conversation_id = ?1 ORDER BY created_at, rowid`,
    )
    .bind(conversationId)
    .all<MessageRow>();
  return results;
}

/** Model-facing text of a user message, with its attached context. */
function userTurn(content: string, context: ChatContext | null): string {
  return context ? `${content}\n\n${contextBlock(context.title, context.items)}` : content;
}

/**
 * History for the model from stored messages: each user message followed by the latest version
 * of its answer. `upTo` stops after that user message (for regenerating).
 */
export function historyFromRows(rows: MessageRow[], upTo?: string): GuestTurn[] {
  const latestAnswer = new Map<string, MessageRow>();
  for (const row of rows) {
    if (row.role === "assistant" && row.reply_to && row.content && row.status !== "streaming") latestAnswer.set(row.reply_to, row);
  }
  const turns: GuestTurn[] = [];
  for (const row of rows) {
    if (row.role !== "user") continue;
    turns.push({ role: "user", content: userTurn(row.content, row.context ? (JSON.parse(row.context) as ChatContext) : null) });
    if (row.id === upTo) break;
    const answer = latestAnswer.get(row.id);
    if (answer) turns.push({ role: "assistant", content: answer.content });
  }
  return turns;
}

/* ---------- streaming ---------- */

const encoder = new TextEncoder();
function sse(event: ChatStreamEvent): Uint8Array {
  return encoder.encode(`data: ${JSON.stringify(event)}\n\n`);
}

type Persist = { assistantMessageId: string; conversationId: string } | null;

async function streamAnswer(
  c: Context<AppEnv>,
  options: {
    turns: GuestTurn[];
    workspace: WorkspaceId | null;
    persist: (start: { model: string; mode: string }) => Promise<{ ids: Persist; start: ChatStreamEvent }>;
  },
) {
  const abort = new AbortController();
  const signedIn = Boolean(c.var.session);
  const call = await startAi(await gateOf(c), {
    feature: "chat",
    role: "default",
    maxTokens: CHAT_LIMITS.answerTokens,
    quota: "messages",
    signal: abort.signal,
    messages: (mode) => [
      { role: "system", content: systemPrompt({ today: utcDay(), workspace: options.workspace, mode, signedIn }) },
      ...(trimHistory(options.turns) as ChatMessage[]),
    ],
  });

  const { ids, start } = await options.persist({ model: call.model, mode: call.mode });
  let stopped = false;

  const finish = call.settled.then(async (result) => {
    const status = stopped ? "stopped" : result.status === "error" ? "error" : "complete";
    if (ids) {
      const now = Date.now();
      await c.env.DB.batch([
        c.env.DB.prepare("UPDATE messages SET content = ?1, status = ?2, model = ?3, mode = ?4 WHERE id = ?5").bind(
          result.text,
          status,
          result.model,
          result.mode,
          ids.assistantMessageId,
        ),
        c.env.DB.prepare("UPDATE conversations SET updated_at = ?1 WHERE id = ?2").bind(now, ids.conversationId),
      ]);
    }
    return { result, status } as const;
  });
  c.executionCtx.waitUntil(finish);

  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(sse(start));
    },
    async pull(controller) {
      const next = await call.text.next();
      if (!next.done) {
        controller.enqueue(sse({ type: "delta", text: next.value }));
        return;
      }
      const { result, status } = await finish;
      if (status === "error") {
        controller.enqueue(
          sse({ type: "error", message: "The AI provider stopped answering, so this answer is cut off. You can regenerate it." }),
        );
      }
      controller.enqueue(
        sse({ type: "done", status, model: result.model, modelLabel: modelLabel(result.model) ?? result.model, mode: result.mode }),
      );
      controller.close();
    },
    // The browser went away or pressed Stop: cancel the model call so billing stops.
    async cancel() {
      stopped = true;
      abort.abort();
      await call.text.return(undefined);
    },
  });

  return new Response(body, {
    headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store" },
  });
}

/* ---------- routes ---------- */

/** Send a message (or regenerate an answer); the answer streams back as server-sent events. */
chat.post("/chat", async (c) => {
  const body = await readJson(c);
  if (!body) return fail(c, 400, "Send a JSON body.");
  const workspace = body.workspace == null ? null : isWorkspaceId(body.workspace) ? body.workspace : "invalid";
  if (workspace === "invalid") return fail(c, 400, "Unknown workspace.");
  const context = parseContext(body.context);
  if (context === "invalid") return fail(c, 400, "The attached context is not valid or too long.");
  const message = body.message === undefined ? null : cleanText(body.message, CHAT_LIMITS.messageChars);
  if (body.message !== undefined && !message) {
    return fail(c, 400, `Write a message of up to ${CHAT_LIMITS.messageChars} characters.`);
  }

  try {
    const { session } = c.var;

    // Guests: nothing is stored; the conversation comes from their tab.
    if (!session) {
      const history = parseGuestHistory(body.history);
      if (history === "invalid") return fail(c, 400, "The conversation history is not valid.");
      const turns = message ? [...history, { role: "user" as const, content: userTurn(message, context) }] : history;
      if (turns.at(-1)?.role !== "user") return fail(c, 400, "Nothing to answer.");
      return await streamAnswer(c, {
        turns,
        workspace,
        persist: async ({ model, mode }) => ({
          ids: null,
          start: {
            type: "start",
            conversationId: null,
            userMessageId: null,
            assistantMessageId: null,
            model,
            modelLabel: modelLabel(model) ?? model,
            mode: mode as "normal",
          },
        }),
      });
    }

    const userId = session.user.id;
    const db = c.env.DB;
    let conversation: ConversationRow | null = null;
    let turns: GuestTurn[];
    let replyTo: string;
    const newRows: D1PreparedStatement[] = [];
    const now = Date.now();

    if (typeof body.regenerateOf === "string") {
      const target = await db
        .prepare(
          `SELECT m.id, m.conversation_id FROM messages m JOIN conversations c ON c.id = m.conversation_id
           WHERE m.id = ?1 AND m.role = 'user' AND c.user_id = ?2`,
        )
        .bind(body.regenerateOf, userId)
        .first<{ id: string; conversation_id: string }>();
      if (!target) return fail(c, 404, "That message was not found.");
      conversation = await ownConversation(db, userId, target.conversation_id);
      turns = historyFromRows(await messagesOf(db, target.conversation_id), target.id);
      replyTo = target.id;
    } else {
      if (!message) return fail(c, 400, "Write a message.");
      if (body.conversationId !== undefined) {
        conversation = await ownConversation(db, userId, body.conversationId);
        if (!conversation) return fail(c, 404, "That conversation was not found.");
      }
      const previous = conversation ? historyFromRows(await messagesOf(db, conversation.id)) : [];
      turns = [...previous, { role: "user", content: userTurn(message, context) }];
      replyTo = randomToken(16);
      if (!conversation) {
        conversation = { id: randomToken(16), title: titleFrom(message), workspace, updated_at: now };
        newRows.push(
          db
            .prepare(
              "INSERT INTO conversations (id, user_id, title, workspace, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?5)",
            )
            .bind(conversation.id, userId, conversation.title, workspace, now),
        );
      }
      newRows.push(
        db
          .prepare(
            `INSERT INTO messages (id, conversation_id, user_id, role, content, status, workspace, context, created_at)
             VALUES (?1, ?2, ?3, 'user', ?4, 'complete', ?5, ?6, ?7)`,
          )
          .bind(replyTo, conversation.id, userId, message, workspace, context ? JSON.stringify(context) : null, now),
      );
    }
    if (!conversation) return fail(c, 404, "That conversation was not found.");
    const conversationId = conversation.id;

    return await streamAnswer(c, {
      turns,
      workspace: workspace ?? (isWorkspaceId(conversation.workspace) ? conversation.workspace : null),
      // Rows are written only once the gateway has let the call through (quota, pause).
      persist: async ({ model, mode }) => {
        const assistantMessageId = randomToken(16);
        await db.batch([
          ...newRows,
          db
            .prepare(
              `INSERT INTO messages (id, conversation_id, user_id, role, content, reply_to, model, mode, status, created_at)
               VALUES (?1, ?2, ?3, 'assistant', '', ?4, ?5, ?6, 'streaming', ?7)`,
            )
            .bind(assistantMessageId, conversationId, userId, replyTo, model, mode, Date.now() + 1),
          db.prepare("UPDATE conversations SET updated_at = ?1 WHERE id = ?2").bind(Date.now(), conversationId),
        ]);
        return {
          ids: { assistantMessageId, conversationId },
          start: {
            type: "start",
            conversationId,
            userMessageId: replyTo,
            assistantMessageId,
            model,
            modelLabel: modelLabel(model) ?? model,
            mode: mode as "normal",
          },
        };
      },
    });
  } catch (error) {
    if (error instanceof GateError) return fail(c, error.status, error.message);
    throw error;
  }
});

chat.get("/conversations", async (c) => {
  const { session } = c.var;
  if (!session) return fail(c, 401, "Sign in to keep conversations.");
  const { results } = await c.env.DB.prepare(
    "SELECT id, title, workspace, updated_at FROM conversations WHERE user_id = ?1 ORDER BY updated_at DESC LIMIT 200",
  )
    .bind(session.user.id)
    .all<ConversationRow>();
  return c.json<ConversationsResponse>({ conversations: results.map(summary) });
});

chat.get("/conversations/:id", async (c) => {
  const { session } = c.var;
  if (!session) return fail(c, 401, "Sign in to keep conversations.");
  const conversation = await ownConversation(c.env.DB, session.user.id, c.req.param("id"));
  if (!conversation) return fail(c, 404, "That conversation was not found.");
  const rows = await messagesOf(c.env.DB, conversation.id);
  return c.json<ConversationResponse>({ conversation: summary(conversation), messages: rows.map(toApiMessage) });
});

chat.patch("/conversations/:id", async (c) => {
  const { session } = c.var;
  if (!session) return fail(c, 401, "Sign in to keep conversations.");
  const body = await readJson(c);
  const title = cleanText(body?.title, CHAT_LIMITS.titleChars);
  if (!title) return fail(c, 400, `Use a title of up to ${CHAT_LIMITS.titleChars} characters.`);
  const result = await c.env.DB.prepare("UPDATE conversations SET title = ?1 WHERE id = ?2 AND user_id = ?3")
    .bind(title.replace(/\s+/g, " "), c.req.param("id"), session.user.id)
    .run();
  if (!result.meta.changes) return fail(c, 404, "That conversation was not found.");
  return c.json({ ok: true });
});

chat.delete("/conversations/:id", async (c) => {
  const { session } = c.var;
  if (!session) return fail(c, 401, "Sign in to keep conversations.");
  const id = c.req.param("id");
  const [, result] = await c.env.DB.batch([
    c.env.DB.prepare(
      "DELETE FROM messages WHERE conversation_id = ?1 AND conversation_id IN (SELECT id FROM conversations WHERE user_id = ?2)",
    ).bind(id, session.user.id),
    c.env.DB.prepare("DELETE FROM conversations WHERE id = ?1 AND user_id = ?2").bind(id, session.user.id),
  ]);
  if (!result?.meta.changes) return fail(c, 404, "That conversation was not found.");
  return c.json({ ok: true });
});
