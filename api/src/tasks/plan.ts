import { MODELS, TASK_TEXT_LIMITS, normalizeHost } from "@nythra/shared";
import type { EditTaskRequest, PlanStep, TaskEstimate, TaskResource } from "@nythra/shared";
import type { Limits } from "../lib/config";

/**
 * Plans for the one task kind of phase 05: summarizing a conversation in several steps.
 * Everything here is pure (no I/O), so it is unit tested.
 */

export type Turn = { role: "user" | "assistant"; content: string };

export type TaskInput = {
  conversationTitle: string;
  parts: { text: string; from: number; to: number }[];
  links: { url: string; host: string }[];
};

/** A plan step plus the part or link it works on. */
export type PlannedStep = PlanStep & { ref: number | null };

export type Plan = { title: string; input: TaskInput; steps: PlannedStep[]; sources: TaskResource[] };

export const PART_INSTRUCTION =
  "Summarize this part of the conversation: the questions asked, the answers given and any decisions. Keep names, numbers and dates exact.";
export const FINAL_INSTRUCTION =
  "Write one clear summary of the whole conversation: what was discussed, the conclusions and decisions, and any open questions. Say which links work.";

/** Most output tokens per AI step, and what a typical answer uses (for the estimate). */
export const STEP_TOKENS = {
  part: { max: 500, likely: 250 },
  final: { max: 900, likely: 450 },
  /** System prompt and framing around the material. */
  overhead: 220,
} as const;

/** TLDs and names that never point at a public site. */
const PRIVATE_TLDS = new Set(["localhost", "local", "internal", "lan", "home", "arpa", "test", "invalid", "corp", "intranet"]);

/** A public web address a task may open, or null (private names, IP addresses, other schemes). */
export function publicUrl(raw: string): { url: string; host: string } | null {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
  if (parsed.username || parsed.password || parsed.port) return null;
  const host = normalizeHost(parsed.hostname);
  if (!host) return null;
  const tld = host.slice(host.lastIndexOf(".") + 1);
  if (!/^[a-z][a-z0-9-]*[a-z0-9]$/.test(tld) || PRIVATE_TLDS.has(tld)) return null;
  parsed.hash = "";
  return { url: parsed.toString(), host };
}

/** The distinct public links in a text, in order of appearance. */
export function extractLinks(text: string, max: number = TASK_TEXT_LIMITS.links): { url: string; host: string }[] {
  const found: { url: string; host: string }[] = [];
  for (const match of text.matchAll(/https?:\/\/[^\s<>()[\]{}"'`]+/gi)) {
    const candidate = publicUrl(match[0].replace(/[.,;:!?*_~]+$/, ""));
    if (!candidate || found.some((link) => link.url === candidate.url)) continue;
    found.push(candidate);
    if (found.length >= max) break;
  }
  return found;
}

/**
 * Keeps the most recent turns that fit in `maxChars`, then cuts them into parts of about
 * `partChars`. A turn longer than a part is split across parts.
 */
export function splitConversation(
  turns: Turn[],
  partChars: number = TASK_TEXT_LIMITS.partChars,
  maxChars: number = TASK_TEXT_LIMITS.conversationChars,
): TaskInput["parts"] {
  const labelled = turns.map((turn, index) => ({
    index: index + 1,
    text: `${turn.role === "user" ? "Person" : "Nythra"}: ${turn.content.trim()}`,
  }));
  // The most recent material wins when the conversation is too long.
  let total = 0;
  let start = labelled.length;
  while (start > 0 && total + labelled[start - 1]!.text.length + 2 <= maxChars) {
    total += labelled[start - 1]!.text.length + 2;
    start--;
  }
  if (start === labelled.length && labelled.length > 0) {
    // Even the last turn is too long: keep its end.
    const last = labelled.at(-1)!;
    labelled[labelled.length - 1] = { index: last.index, text: last.text.slice(-maxChars) };
    start = labelled.length - 1;
  }

  const parts: TaskInput["parts"] = [];
  let current: { text: string; from: number; to: number } | null = null;
  for (const turn of labelled.slice(start)) {
    let rest = turn.text;
    while (rest.length > 0) {
      if (!current) current = { text: "", from: turn.index, to: turn.index };
      const room = partChars - current.text.length - (current.text ? 2 : 0);
      if (room <= 0) {
        parts.push(current);
        current = null;
        continue;
      }
      const piece = rest.slice(0, room);
      current.text += (current.text ? "\n\n" : "") + piece;
      current.to = turn.index;
      rest = rest.slice(piece.length);
      if (current.text.length >= partChars) {
        parts.push(current);
        current = null;
      }
    }
  }
  if (current) parts.push(current);
  return parts;
}

function messagesLabel(part: { from: number; to: number }) {
  return part.from === part.to ? `message ${part.from}` : `messages ${part.from}–${part.to}`;
}

/** The plan for summarizing a conversation. Throws if there is nothing to summarize. */
export function summarizePlan(conversationTitle: string, turns: Turn[], limits: Limits): Plan {
  const usable = turns.filter((turn) => turn.content.trim().length > 0);
  if (!usable.some((turn) => turn.role === "user")) throw new Error("There is nothing to summarize yet.");
  const title = conversationTitle.trim().slice(0, 60) || "Conversation";

  const links = extractLinks(usable.map((turn) => turn.content).join("\n"));
  const maxParts = Math.max(1, limits.tasks.maxSteps - 1 - links.length);
  let parts = splitConversation(usable);
  if (parts.length > maxParts) parts = parts.slice(-maxParts);
  const input: TaskInput = { conversationTitle: title, parts, links };
  const conversation: TaskResource = { kind: "conversation", title };

  const steps: PlannedStep[] = parts.map((part, index) => ({
    title: parts.length === 1 ? "Summarize the conversation" : `Summarize part ${index + 1} of ${parts.length}`,
    detail: `Reads ${messagesLabel(part)} (${part.text.length.toLocaleString("en-US")} characters).`,
    action: "summarize-part",
    resources: [conversation],
    usesAi: true,
    optional: false,
    instruction: PART_INSTRUCTION,
    ref: index,
  }));
  links.forEach((link, index) => {
    steps.push({
      title: `Check the link to ${link.host}`,
      detail: `Opens ${link.url} and reads its title, to confirm the link works.`,
      action: "check-link",
      resources: [{ kind: "site", url: link.url, host: link.host }],
      usesAi: false,
      optional: true,
      instruction: null,
      ref: index,
    });
  });
  steps.push({
    title: "Write the final summary",
    detail:
      parts.length > 1 || links.length > 0
        ? "Combines the results of the earlier steps into one summary."
        : "Turns the summary into the final result.",
    action: "final-summary",
    resources: [conversation],
    usesAi: true,
    optional: false,
    instruction: FINAL_INSTRUCTION,
    ref: null,
  });

  const sources: TaskResource[] = [conversation, ...links.map((link) => ({ kind: "site" as const, ...link }))];
  return { title: `Summary of “${title}”`, input, steps, sources };
}

/** Likely and highest cost of a plan with the default model, and the AI calls it makes. */
export function estimatePlan(steps: PlannedStep[], input: TaskInput): TaskEstimate {
  const model = MODELS.default;
  const price = (tokensIn: number, tokensOut: number) =>
    (tokensIn * model.inputPerMillion + tokensOut * model.outputPerMillion) / 1_000_000;
  let costUsd = 0;
  let maxCostUsd = 0;
  let aiCalls = 0;
  const partSteps = steps.filter((step) => step.action === "summarize-part");
  for (const step of steps) {
    if (!step.usesAi) continue;
    aiCalls++;
    const instruction = Math.ceil((step.instruction?.length ?? 0) / 4) + STEP_TOKENS.overhead;
    if (step.action === "summarize-part") {
      const material = Math.ceil((input.parts[step.ref ?? 0]?.text.length ?? 0) / 4);
      costUsd += price(instruction + material, STEP_TOKENS.part.likely);
      maxCostUsd += price(instruction + material, STEP_TOKENS.part.max);
    } else {
      const linkSteps = steps.filter((other) => other.action === "check-link").length;
      costUsd += price(instruction + partSteps.length * STEP_TOKENS.part.likely + linkSteps * 40, STEP_TOKENS.final.likely);
      maxCostUsd += price(instruction + partSteps.length * STEP_TOKENS.part.max + linkSteps * 40, STEP_TOKENS.final.max);
    }
  }
  const round = (value: number) => Math.round(value * 10000) / 10000;
  return { aiCalls, costUsd: round(costUsd), maxCostUsd: round(maxCostUsd), quota: 1 };
}

/**
 * Applies an Edit to a proposed plan: optional steps may be left out and AI instructions
 * rewritten. Nothing can be added or reordered. Returns an error message for anything else.
 */
export function applyPlanEdit(steps: PlannedStep[], edit: EditTaskRequest): PlannedStep[] | string {
  let kept = steps;
  if (edit.keep !== undefined) {
    if (!Array.isArray(edit.keep) || edit.keep.some((index) => !Number.isInteger(index))) return "Unknown steps.";
    for (let i = 1; i < edit.keep.length; i++) {
      if (edit.keep[i]! <= edit.keep[i - 1]!) return "Steps cannot be reordered or repeated.";
    }
    if (edit.keep.some((index) => index < 0 || index >= steps.length)) return "Unknown steps.";
    const missing = steps.findIndex((step, index) => !step.optional && !edit.keep!.includes(index));
    if (missing >= 0) return `“${steps[missing]!.title}” is needed and cannot be removed.`;
    kept = edit.keep.map((index) => steps[index]!);
  }
  if (edit.instructions !== undefined) {
    if (!edit.instructions || typeof edit.instructions !== "object" || Array.isArray(edit.instructions)) {
      return "Instructions are not valid.";
    }
    const updated = steps.map((step) => ({ ...step }));
    for (const [key, value] of Object.entries(edit.instructions)) {
      const index = Number(key);
      const step = updated[index];
      if (!Number.isInteger(index) || !step) return "Unknown steps.";
      if (!step.usesAi) return `“${step.title}” has no instruction to change.`;
      const text = typeof value === "string" ? value.replace(/\r\n/g, "\n").trim() : "";
      if (!text || text.length > TASK_TEXT_LIMITS.instructionChars) {
        return `Instructions can be 1 to ${TASK_TEXT_LIMITS.instructionChars} characters.`;
      }
      step.instruction = text;
    }
    kept = kept.map((step) => updated[steps.indexOf(step)]!);
  }
  return kept;
}

/** Small tasks may start without showing a plan, if the person allows it. */
export function isSmallTask(steps: PlanStep[], limits: Limits): boolean {
  return steps.length <= limits.tasks.smallTaskSteps;
}
