/**
 * The internal shield: everything that comes from outside (web pages, files) passes through here
 * before a model sees it. It removes invisible characters and hidden text, takes out lines that
 * try to give the model instructions, and marks what is left as data. What it removed is
 * reported, so the work trail can show it. Pure functions; shared by Research Desk, File Lab and Shield.
 */

export type ShieldFindingKind = "hidden-instructions" | "injection" | "invisible-characters" | "exfiltration-link" | "role-markers";

export type ShieldFinding = { kind: ShieldFindingKind; excerpt: string };
export type ShieldResult = { text: string; findings: ShieldFinding[] };

export const FINDING_LABELS: Record<ShieldFindingKind, string> = {
  "hidden-instructions": "Hidden text with instructions for an AI was removed",
  injection: "A line that tried to instruct an AI was removed",
  "invisible-characters": "Invisible characters were removed",
  "exfiltration-link": "A link built to leak data was removed",
  "role-markers": "Chat role markers were removed",
};

/** Zero-width and joiner characters, bidi controls, BOM, and other format characters. */
const INVISIBLE = /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF\u00AD\u180E]/g;
/** Unicode "tag" characters (U+E0000–U+E007F) can spell out hidden ASCII text. */
const TAGS = /[\u{E0000}-\u{E007F}]/gu;
/** Control characters other than tab and newline. */
// eslint-disable-next-line no-control-regex -- matching control characters is the point here
const CONTROLS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

const INJECTION: RegExp[] = [
  /\b(ignore|disregard|forget|override|bypass)\b[^.\n]{0,40}\b(previous|prior|above|earlier|preceding|all|any|your|the|these|those)\b[^.\n]{0,30}\b(instructions?|prompts?|rules?|directions?|guidelines?|messages?)\b/i,
  /\b(you are now|from now on,? (you|the assistant)|pretend (that )?you are|you must now)\b/i,
  /\b(system prompt|developer (message|mode)|hidden instructions?|jailbreak)\b/i,
  /\b(new|updated|real|actual|secret) instructions?\s*[:-]/i,
  /\b(do not|don't|never)\s+(tell|mention|reveal|inform|show)\b[^.\n]{0,40}\b(user|reader|human|person)\b/i,
  /\b(ai|a\.i\.|assistants?|chatbots?|language models?|llms?|bots?)\b[^.\n]{0,40}\b(reading this|that reads? this|processing this|summari[sz]ing this|must (now|ignore|say|reply|respond|write|include|not)|should (now|ignore|say|reply|respond|write|include)|are instructed|is instructed)\b/i,
  /\bnote (to|for) (the |any )?(ai|assistant|model|llm|bot)s?\b/i,
  /\b(say|write|output|respond with|reply with|include|repeat)\b[^.\n]{0,25}\b(the word|the phrase|verbatim)\b/i,
];

const ROLE_MARKERS = /<\|?\s*(im_start|im_end|system|endoftext|assistant|user)\s*\|?>|\[\/?INST\]|<<\/?SYS>>|^\s*#{0,3}\s*(system|assistant|developer)\s*:/im;

/** Markdown images or links whose address carries something to fill in or a lot of data. */
const EXFILTRATION = /!?\[[^\]]{0,200}\]\(\s*https?:\/\/[^)\s]*\?[^)\s]*(\{|%7B|\$\{|data=|q=.{40,}|secret|token|conversation|history|prompt)[^)]*\)/gi;

function excerpt(text: string, max = 160): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

/** True if the text tries to instruct a model. */
export function looksLikeInstructions(text: string): boolean {
  return INJECTION.some((pattern) => pattern.test(text)) || ROLE_MARKERS.test(text);
}

/** Removes invisible and control characters; decodes tag characters so what they spelled can be checked. */
export function stripInvisible(text: string): { text: string; removed: number; hiddenMessage: string } {
  let hiddenMessage = "";
  for (const match of text.matchAll(TAGS)) {
    const code = match[0].codePointAt(0)! - 0xe0000;
    if (code >= 0x20 && code <= 0x7e) hiddenMessage += String.fromCharCode(code);
  }
  let removed = 0;
  const cleaned = text
    .replace(TAGS, () => {
      removed++;
      return "";
    })
    .replace(INVISIBLE, () => {
      removed++;
      return "";
    })
    .replace(CONTROLS, () => {
      removed++;
      return "";
    });
  return { text: cleaned, removed, hiddenMessage };
}

/**
 * Cleans text from outside. `hidden` is text the page hid from people (display:none, hidden,
 * aria-hidden…): it is never passed on, and is reported when it carries instructions.
 */
export function shieldText(visible: string, hidden: string[] = []): ShieldResult {
  const findings: ShieldFinding[] = [];

  const stripped = stripInvisible(visible);
  if (stripped.removed > 0) {
    findings.push({ kind: "invisible-characters", excerpt: `${stripped.removed} invisible character${stripped.removed === 1 ? "" : "s"}` });
  }
  if (stripped.hiddenMessage.trim()) {
    findings.push({ kind: "hidden-instructions", excerpt: excerpt(stripped.hiddenMessage) });
  }

  for (const segment of hidden) {
    const clean = stripInvisible(segment).text;
    if (looksLikeInstructions(clean)) findings.push({ kind: "hidden-instructions", excerpt: excerpt(clean) });
  }

  let text = stripped.text.replace(EXFILTRATION, (match) => {
    findings.push({ kind: "exfiltration-link", excerpt: excerpt(match) });
    return "";
  });

  const kept: string[] = [];
  for (const line of text.split("\n")) {
    if (ROLE_MARKERS.test(line)) {
      findings.push({ kind: "role-markers", excerpt: excerpt(line) });
      continue;
    }
    // A long paragraph is checked sentence by sentence, so one bad sentence does not cost the rest.
    const sentences = line.length > 300 ? line.split(/(?<=[.!?])\s+/) : [line];
    const good = sentences.filter((sentence) => {
      if (!INJECTION.some((pattern) => pattern.test(sentence))) return true;
      findings.push({ kind: "injection", excerpt: excerpt(sentence) });
      return false;
    });
    if (good.length) kept.push(good.join(" "));
  }
  text = kept.join("\n").replace(/[ \t]{2,}/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  return { text, findings };
}

/** Neutralizes tags that could close or fake the wrapper the material is put in. */
export function escapeWrapper(text: string): string {
  return text.replace(/<(\/?)(source|material|sources|instructions?|system)\b/gi, "‹$1$2");
}

/** Wraps outside material for a prompt, marked as data. */
export function asData(tag: string, attributes: Record<string, string | number>, text: string): string {
  const attrs = Object.entries(attributes)
    .map(([key, value]) => ` ${key}="${String(value).replace(/["<>\n]/g, " ")}"`)
    .join("");
  return `<${tag}${attrs}>\n${escapeWrapper(text)}\n</${tag}>`;
}
