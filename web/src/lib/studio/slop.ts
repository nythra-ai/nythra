import { STARTS_WITH_EMOJI, blend, contrastRatio, gradientColors, isLargeText, isPurple, parseColor, toHex } from "./color";
import type { RGBA } from "./color";
import { SLOP_RULES } from "./slop-rules";

/**
 * Slop Check on a rendered document (an iframe with scripts off): reads computed styles and
 * applies the rules. No AI. Every finding names a real element and its real values.
 */

export type Light = "red" | "yellow" | "green";
export type SlopFinding = { rule: string; light: Exclude<Light, "green">; selector: string; detail: string; text: string };
export type SlopResult = {
  findings: SlopFinding[];
  lights: Record<"slop" | "fontSize" | "contrast", Light>;
  checked: { elements: number; textElements: number; viewport: number };
  notes: string[];
};

/** A short, readable selector for an element: tag#id.class, with up to two ancestors. */
export function selectorOf(element: Element): string {
  const part = (node: Element) => {
    const id = node.id ? `#${node.id}` : "";
    const classes = [...node.classList].slice(0, 2).map((name) => `.${name}`).join("");
    return `${node.tagName.toLowerCase()}${id}${classes}`;
  };
  const parts = [part(element)];
  let parent = element.parentElement;
  while (parent && parts.length < 3 && parent.tagName !== "BODY") {
    parts.unshift(part(parent));
    if (parent.id) break;
    parent = parent.parentElement;
  }
  return parts.join(" > ");
}

/** Text written directly in the element (not in its children). */
function ownText(element: Element): string {
  let text = "";
  for (const node of element.childNodes) if (node.nodeType === 3) text += node.textContent ?? "";
  return text.replace(/\s+/g, " ").trim();
}

/** The color behind an element: its own background, else its ancestors', over white. Null if an image or gradient is behind it. */
function backgroundOf(element: Element, view: Window): RGBA | null {
  const layers: RGBA[] = [];
  let node: Element | null = element;
  while (node) {
    const style = view.getComputedStyle(node);
    if (style.backgroundImage && style.backgroundImage !== "none") return null;
    const color = parseColor(style.backgroundColor);
    if (color && color.a > 0) {
      layers.push(color);
      if (color.a >= 1) break;
    }
    node = node.parentElement;
  }
  return layers.reverse().reduce<RGBA>((under, layer) => blend(layer, under), { r: 255, g: 255, b: 255, a: 1 });
}

function visible(element: Element, view: Window): boolean {
  const style = view.getComputedStyle(element);
  if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) return false;
  const box = element.getBoundingClientRect();
  // Visually hidden text (the usual "sr-only" pattern, 1px boxes) is for screen readers, not for the eye.
  return box.width > 1 && box.height > 1;
}

export function analyzeDocument(doc: Document): SlopResult {
  const view = doc.defaultView!;
  const findings: SlopFinding[] = [];
  const notes: string[] = [];
  const elements = [...doc.body.querySelectorAll("*")].filter((element) => !["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "SVG", "PATH"].includes(element.tagName.toUpperCase()));
  let textElements = 0;
  let unmeasured = 0;
  const seenContrast = new Set<string>();
  const seenSize = new Set<string>();
  const counts: Record<string, number> = {};
  const add = (finding: SlopFinding) => {
    counts[finding.rule] = (counts[finding.rule] ?? 0) + 1;
    if (counts[finding.rule]! <= 25) findings.push(finding);
  };

  for (const element of elements) {
    if (!visible(element, view)) continue;
    const style = view.getComputedStyle(element);
    const selector = selectorOf(element);
    const text = ownText(element);

    // Purple gradients (backgrounds), gradient text.
    if (style.backgroundImage.includes("gradient")) {
      const colors = gradientColors(style.backgroundImage);
      const purple = colors.filter(isPurple);
      const clipText = style.getPropertyValue("background-clip") === "text" || style.getPropertyValue("-webkit-background-clip") === "text";
      if (clipText) add({ rule: "gradient-text", light: "yellow", selector, detail: `background-clip: text with ${style.backgroundImage.slice(0, 120)}`, text: text.slice(0, 80) });
      else if (purple.length) {
        const box = element.getBoundingClientRect();
        const large = box.width * box.height > 0.25 * view.innerWidth * view.innerHeight;
        add({ rule: "purple-gradient", light: large ? "red" : "yellow", selector, detail: `${style.backgroundImage.slice(0, 160)} (purple stops: ${purple.map(toHex).join(", ")})`, text: text.slice(0, 80) });
      }
    }

    // Glow: colored shadows with a large blur.
    for (const [property, value] of [["box-shadow", style.boxShadow], ["text-shadow", style.textShadow]] as const) {
      if (!value || value === "none") continue;
      for (const shadow of value.split(/,(?![^(]*\))/)) {
        const color = parseColor((/rgba?\([^)]+\)|#[0-9a-f]{3,8}/i.exec(shadow) ?? [""])[0]);
        const lengths = [...shadow.replace(/rgba?\([^)]+\)/i, "").matchAll(/(-?[\d.]+)px/g)].map((match) => Number(match[1]));
        const blur = lengths[2] ?? 0;
        if (!color || color.a < 0.25 || blur < 15) continue;
        const max = Math.max(color.r, color.g, color.b);
        const min = Math.min(color.r, color.g, color.b);
        if (max - min < 60) continue; // gray or black shadows are fine
        add({ rule: "glow", light: "yellow", selector, detail: `${property}: ${shadow.trim().slice(0, 120)} (blur ${blur}px)`, text: text.slice(0, 80) });
        break;
      }
    }

    // Colored left border on a card-like box.
    const left = Number.parseFloat(style.borderLeftWidth);
    if (left >= 3 && style.borderLeftStyle !== "none" && Number.parseFloat(style.borderTopWidth) === 0 && Number.parseFloat(style.borderRightWidth) === 0) {
      const color = parseColor(style.borderLeftColor);
      const colored = color && Math.max(color.r, color.g, color.b) - Math.min(color.r, color.g, color.b) >= 40;
      if (colored && (Number.parseFloat(style.paddingLeft) >= 8 || Number.parseFloat(style.borderRadius) > 0)) {
        add({ rule: "left-border-card", light: "yellow", selector, detail: `border-left: ${style.borderLeftWidth} ${style.borderLeftStyle} ${toHex(color!)}`, text: text.slice(0, 80) });
      }
    }

    // Emoji as icons: an emoji opening a heading, button, link or list item, or standing alone.
    const iconish = /^(H[1-6]|BUTTON|A|LI|SPAN|DIV|P)$/.test(element.tagName) && text.length > 0;
    if (iconish && STARTS_WITH_EMOJI.test(text)) {
      add({ rule: "emoji-icon", light: "yellow", selector, detail: `starts with “${[...text][0]}”`, text: text.slice(0, 80) });
    }

    // Uppercase eyebrow label right before a heading.
    const next = element.nextElementSibling;
    if (text && next && /^H[1-3]$/.test(next.tagName) && !/^H[1-6]$/.test(element.tagName)) {
      const upper = style.textTransform === "uppercase" || (text === text.toUpperCase() && /[A-Z]{3}/.test(text));
      if (upper && Number.parseFloat(style.fontSize) <= 14 && text.length <= 40) {
        add({ rule: "eyebrow-labels", light: "yellow", selector, detail: `“${text}” (${style.fontSize}, uppercase) above <${next.tagName.toLowerCase()}>`, text: "" });
      }
    }

    if (!text) continue;
    textElements++;
    const size = Number.parseFloat(style.fontSize);
    const weight = Number.parseInt(style.fontWeight, 10) || 400;

    // Readability: font size.
    if (size < 14) {
      const key = `${selector}|${size}`;
      if (!seenSize.has(key)) {
        seenSize.add(key);
        add({ rule: "small-text", light: size < 12 ? "red" : "yellow", selector, detail: `font-size: ${style.fontSize}`, text: text.slice(0, 80) });
      }
    }

    // Readability: contrast (WCAG 2.2 AA).
    const color = parseColor(style.color);
    const background = backgroundOf(element, view);
    if (!color) continue;
    if (!background) {
      unmeasured++;
      continue;
    }
    const foreground = color.a < 1 ? blend(color, background) : color;
    const ratio = contrastRatio(foreground, background);
    const needed = isLargeText(size, weight) ? 3 : 4.5;
    if (ratio < needed) {
      const key = `${toHex(foreground)}|${toHex(background)}|${needed}`;
      if (!seenContrast.has(key)) {
        seenContrast.add(key);
        add({
          rule: "contrast",
          light: ratio < 3 ? "red" : "yellow",
          selector,
          detail: `${toHex(foreground)} on ${toHex(background)} = ${ratio.toFixed(2)}:1 (needs ${needed}:1 for ${needed === 3 ? "large" : "normal"} text, ${style.fontSize} ${weight})`,
          text: text.slice(0, 80),
        });
      }
    }
  }

  // Three or more of a template habit is the pattern itself.
  for (const rule of ["emoji-icon", "left-border-card", "eyebrow-labels", "glow"]) {
    if ((counts[rule] ?? 0) >= 3) for (const finding of findings) if (finding.rule === rule) finding.light = "red";
  }
  if (unmeasured) notes.push(`${unmeasured} text element${unmeasured === 1 ? " sits" : "s sit"} on an image or gradient, so ${unmeasured === 1 ? "its" : "their"} contrast could not be measured exactly.`);
  for (const [rule, count] of Object.entries(counts)) if (count > 25) notes.push(`${count} findings for “${SLOP_RULES[rule]?.title ?? rule}”; the first 25 are listed.`);

  const lightOf = (rules: string[]): Light => {
    const relevant = findings.filter((finding) => rules.includes(finding.rule));
    return relevant.some((finding) => finding.light === "red") ? "red" : relevant.length ? "yellow" : "green";
  };
  return {
    findings,
    lights: {
      slop: lightOf(["purple-gradient", "glow", "emoji-icon", "left-border-card", "eyebrow-labels", "gradient-text"]),
      fontSize: lightOf(["small-text"]),
      contrast: lightOf(["contrast"]),
    },
    checked: { elements: elements.length, textElements, viewport: view.innerWidth },
    notes,
  };
}

/** Prepares HTML for the sandboxed iframe: no scripts, no refresh, relative links resolved against the page. */
export function prepareHtml(html: string, baseUrl: string | null): string {
  let clean = html
    .replace(/<script\b[\s\S]*?<\/script\s*>/gi, "")
    .replace(/<meta[^>]+http-equiv\s*=\s*["']?refresh[^>]*>/gi, "")
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  if (baseUrl && !/<base\s/i.test(clean)) {
    const base = `<base href="${baseUrl.replace(/"/g, "&quot;")}">`;
    clean = /<head[^>]*>/i.test(clean) ? clean.replace(/<head[^>]*>/i, (head) => `${head}${base}`) : `${base}${clean}`;
  }
  return clean;
}
