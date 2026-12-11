import type { ShieldResult } from "./sanitize";
import type { Finding, ShieldReport } from "./shield";
import { REFS, buildReport } from "./shield";

/**
 * The Prompt Injection Scanner's report: what the internal shield found in a text or page,
 * as Shield findings. Used by the browser (pasted text) and the API (a page). Pure.
 */
const DETAILS: Record<ShieldResult["findings"][number]["kind"], Pick<Finding, "title" | "severity" | "impact" | "fix">> = {
  "hidden-instructions": {
    title: "Hidden instructions for AI",
    severity: "high",
    impact: "Text people cannot see tells AI assistants what to do. An assistant that reads the page could follow it: leak data, change its answer, or act for the attacker.",
    fix: "Remove the hidden text. If the page shows content from users or other sites, strip hidden elements and invisible characters before publishing it.",
  },
  injection: {
    title: "Instructions aimed at AI in the visible text",
    severity: "medium",
    impact: "An assistant that summarizes or acts on this text may treat the line as a command instead of content.",
    fix: "If it is not meant for AI, reword or remove it. If the text comes from users, treat it as data: quote it, and never let it change what your AI is told to do.",
  },
  "invisible-characters": {
    title: "Invisible characters",
    severity: "low",
    impact: "Zero-width and direction characters can hide or disguise text, and are often used to smuggle instructions past people.",
    fix: "Remove invisible characters (U+200B–U+200F, U+202A–U+202E, U+2060–U+2064, U+FEFF and tag characters) unless the language needs them.",
  },
  "exfiltration-link": {
    title: "A link built to leak data",
    severity: "high",
    impact: "A Markdown image or link with a placeholder in its address can make an AI send conversation data to another server when it renders the link.",
    fix: "Remove the link. In your own AI features, do not render images or links from untrusted text automatically.",
  },
  "role-markers": {
    title: "Chat role markers",
    severity: "medium",
    impact: "Markers such as <|im_start|>system or [INST] try to make an AI treat the text as part of its own instructions.",
    fix: "Remove them, or escape them before the text reaches a model.",
  },
};

export function injectionReport(target: string, result: ShieldResult, passedNote: string): ShieldReport {
  const findings: Finding[] = result.findings.map((finding, index) => ({
    id: `${finding.kind}-${index}`,
    ...DETAILS[finding.kind],
    evidence: finding.excerpt,
    refs: [REFS.llmInjection, REFS.cwe1427],
  }));
  return buildReport("injection", target, findings, findings.length ? [] : [passedNote]);
}
