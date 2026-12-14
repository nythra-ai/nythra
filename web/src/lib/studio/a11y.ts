import { REFS, buildReport } from "@nythra/shared";
import type { Finding, Reference, Severity, ShieldReport } from "@nythra/shared";
import { selectorOf } from "./slop";

/**
 * Accessibility Check: the WCAG 2.2 problems that can be read from a rendered page without
 * running its scripts: names for images, fields, buttons and links, the page's title and
 * language, heading order, focus order, frames, autoplaying sound, zoom and target size.
 * Runs in the browser on the same sandboxed copy of the page as Slop Check. Pure DOM reading.
 */

type Hit = { id: string; severity: Severity; title: string; evidence: string; impact: string; fix: string; refs: Reference[] };

const textOf = (element: Element) => (element.textContent ?? "").replace(/\s+/g, " ").trim();
const short = (text: string) => (text.length > 60 ? `${text.slice(0, 57)}…` : text);

/** Hidden from everyone (not rendered, or hidden from assistive technology). */
function hidden(element: Element): boolean {
  if (element.closest("[hidden], [aria-hidden='true'], template, noscript")) return true;
  const view = element.ownerDocument.defaultView;
  if (!view) return false;
  for (let node: Element | null = element; node; node = node.parentElement) {
    const style = view.getComputedStyle(node);
    if (style.display === "none" || style.visibility === "hidden") return true;
  }
  return false;
}

/** The accessible name, roughly as assistive technology computes it. */
export function accessibleName(element: Element): string {
  const doc = element.ownerDocument;
  const labelledby = element.getAttribute("aria-labelledby");
  if (labelledby) {
    const text = labelledby
      .split(/\s+/)
      .map((id) => doc.getElementById(id))
      .filter((node): node is HTMLElement => !!node)
      .map(textOf)
      .join(" ")
      .trim();
    if (text) return text;
  }
  const label = element.getAttribute("aria-label")?.trim();
  if (label) return label;
  const id = element.getAttribute("id");
  if (id && /^(input|select|textarea)$/i.test(element.tagName)) {
    const forLabel = [...doc.querySelectorAll("label")].find((node) => node.getAttribute("for") === id);
    if (forLabel && textOf(forLabel)) return textOf(forLabel);
  }
  const wrapping = element.closest("label");
  if (wrapping && wrapping !== element && textOf(wrapping)) return textOf(wrapping);
  if (element.tagName === "IMG" || (element.tagName === "INPUT" && (element as HTMLInputElement).type === "image")) return element.getAttribute("alt")?.trim() ?? "";
  if (/^(button|a|summary)$/i.test(element.tagName) || element.getAttribute("role") === "button" || element.getAttribute("role") === "link") {
    const own = textOf(element);
    if (own) return own;
    const images = [...element.querySelectorAll("img[alt], svg title, [aria-label]")]
      .map((node) => (node.tagName === "IMG" ? node.getAttribute("alt") : node.getAttribute("aria-label") ?? node.textContent) ?? "")
      .join(" ")
      .trim();
    if (images) return images;
  }
  if (element.tagName === "INPUT" && /^(submit|reset|button)$/i.test((element as HTMLInputElement).type)) return (element as HTMLInputElement).value.trim() || (/^(submit|reset)$/i.test((element as HTMLInputElement).type) ? (element as HTMLInputElement).type : "");
  return element.getAttribute("title")?.trim() ?? "";
}

const VAGUE_LINKS = /^(click here|here|read more|more|learn more|link|this|continue|details|go)$/i;

export function accessibilityReport(doc: Document, target: string): ShieldReport {
  const hits: Hit[] = [];
  const add = (hit: Hit) => hits.push(hit);
  const visible = (selector: string) => [...doc.querySelectorAll(selector)].filter((element) => !hidden(element));

  // 1.1.1 Images need a text alternative (alt="" marks one as decorative).
  for (const image of visible("img")) {
    if (!image.hasAttribute("alt") && !image.getAttribute("aria-label") && !image.getAttribute("aria-labelledby") && image.getAttribute("role") !== "presentation") {
      add({
        id: "a11y-img-alt",
        severity: "high",
        title: "Images without a text alternative",
        evidence: `${selectorOf(image)} (${(image.getAttribute("src") ?? "").split("/").pop()?.slice(0, 50) ?? "image"})`,
        impact: "A screen reader announces the file name or nothing at all, so people who cannot see the image miss what it says.",
        fix: 'Add alt text that says what the image shows or does; use alt="" for images that are only decoration.',
        refs: [REFS.wcagNonText],
      });
    }
  }
  for (const svg of visible("svg[role='img']")) {
    if (!accessibleName(svg) && !svg.querySelector("title")) {
      add({ id: "a11y-img-alt", severity: "high", title: "Images without a text alternative", evidence: selectorOf(svg), impact: "A screen reader announces the file name or nothing at all, so people who cannot see the image miss what it says.", fix: 'Give the SVG a <title> or an aria-label, or mark it aria-hidden="true" if it is decoration.', refs: [REFS.wcagNonText] });
    }
  }

  // 1.3.1 / 4.1.2 Form fields need a label; a placeholder is not one.
  for (const field of visible("input, select, textarea")) {
    const type = (field as HTMLInputElement).type?.toLowerCase();
    if (field.tagName === "INPUT" && /^(hidden|submit|reset|button|image)$/.test(type)) continue;
    if (!accessibleName(field)) {
      const placeholder = field.getAttribute("placeholder");
      add({
        id: "a11y-field-label",
        severity: placeholder ? "medium" : "high",
        title: placeholder ? "Fields labelled only by their placeholder" : "Form fields without a label",
        evidence: `${selectorOf(field)}${placeholder ? ` (placeholder “${short(placeholder)}”)` : ""}`,
        impact: placeholder
          ? "The placeholder disappears as soon as someone types, and many screen readers do not read it as the field's name."
          : "A screen reader announces just “edit text”, so the person does not know what to enter.",
        fix: "Add a visible <label for> tied to the field (or wrap the field in its label). Keep the placeholder for an example only.",
        refs: [REFS.wcagInfo, REFS.wcagName],
      });
    }
  }

  // 4.1.2 / 2.4.4 Buttons and links need a name; links should say where they go.
  for (const control of visible("button, a[href], [role='button'], [role='link'], input[type='submit'], input[type='button'], input[type='reset'], input[type='image']")) {
    const name = accessibleName(control);
    const isLink = control.tagName === "A" || control.getAttribute("role") === "link";
    if (!name) {
      add({
        id: "a11y-control-name",
        severity: "high",
        title: "Buttons or links with no name",
        evidence: selectorOf(control),
        impact: "A screen reader announces only “button” or “link”: an icon-only control gives no clue what it does.",
        fix: "Add visible text, or an aria-label that says what the control does (for example “Close menu”).",
        refs: [REFS.wcagName, REFS.wcagLinkPurpose],
      });
    } else if (isLink && VAGUE_LINKS.test(name)) {
      add({
        id: "a11y-vague-link",
        severity: "low",
        title: "Links that do not say where they go",
        evidence: `${selectorOf(control)} (“${short(name)}”)`,
        impact: "People who move through a page's links one by one hear a row of “read more” with nothing to tell them apart.",
        fix: "Make the link text say where it goes, for example “Read the pricing details”.",
        refs: [REFS.wcagLinkPurpose],
      });
    }
  }

  // 2.5.8 Target size: an undersized target passes when a 24 px circle around its centre touches no
  // other target (the spacing exception), and links inside a sentence are exempt.
  const targets = visible("button, a[href], [role='button'], [role='link'], input:not([type='hidden']), select, textarea")
    .map((element) => ({ element, box: (element as HTMLElement).getBoundingClientRect() }))
    .filter(({ box }) => box.width > 1 && box.height > 1);
  const distance = (x: number, y: number, box: DOMRect) => Math.hypot(Math.max(box.left - x, 0, x - box.right), Math.max(box.top - y, 0, y - box.bottom));
  for (const { element, box } of targets) {
    if (box.width >= 24 && box.height >= 24) continue;
    const isLink = element.tagName === "A" || element.getAttribute("role") === "link";
    if (isLink && element.parentElement && textOf(element.parentElement).length > textOf(element).length + 20) continue;
    const cx = box.left + box.width / 2;
    const cy = box.top + box.height / 2;
    const crowded = targets.some((other) => other.element !== element && !other.element.contains(element) && !element.contains(other.element) && distance(cx, cy, other.box) < 12);
    if (!crowded) continue;
    add({
      id: "a11y-target-size",
      severity: "low",
      title: "Small targets packed close together",
      evidence: `${selectorOf(element)} (${Math.round(box.width)}×${Math.round(box.height)} px)`,
      impact: "Small targets right next to others are hard to hit with a finger, a tremor or a head pointer, and easy to press by mistake.",
      fix: "Make the clickable area at least 24×24 px (44×44 is better on touch screens), or leave more space around it.",
      refs: [REFS.wcagTarget],
    });
  }

  // 2.4.2 Title, 3.1.1 language.
  if (!doc.title.trim()) {
    add({ id: "a11y-title", severity: "medium", title: "The page has no title", evidence: "No text in <title>.", impact: "The title is the first thing a screen reader announces and what tabs and history show; without it every tab looks the same.", fix: "Add a <title> that says what the page is.", refs: [REFS.wcagTitled] });
  }
  const lang = doc.documentElement.getAttribute("lang")?.trim();
  if (!lang) {
    add({ id: "a11y-lang", severity: "medium", title: "The page's language is not set", evidence: "<html> has no lang attribute.", impact: "Screen readers guess the language, and may read English with another language's pronunciation.", fix: 'Add lang to the html element, for example <html lang="en">.', refs: [REFS.wcagLanguage] });
  }

  // 1.3.1 / 2.4.6 Headings: one top level, no skipped levels.
  const headings = visible("h1, h2, h3, h4, h5, h6");
  if (!headings.some((heading) => heading.tagName === "H1")) {
    add({ id: "a11y-no-h1", severity: "low", title: "No top-level heading", evidence: headings.length ? `First heading: <${headings[0]!.tagName.toLowerCase()}> “${short(textOf(headings[0]!))}”` : "No headings at all.", impact: "Screen reader users jump between headings to find their way; without a main heading the page has no clear start.", fix: "Mark the page's main title as <h1>.", refs: [REFS.wcagInfo, REFS.wcagHeadings] });
  }
  let previous = 0;
  for (const heading of headings) {
    const level = Number(heading.tagName.slice(1));
    if (previous && level > previous + 1) {
      add({ id: "a11y-heading-skip", severity: "low", title: "Heading levels are skipped", evidence: `<h${previous}> then <h${level}> “${short(textOf(heading))}”`, impact: "A skipped level suggests a missing section, so the outline that screen reader users navigate by is harder to follow.", fix: "Go down one level at a time; style headings with CSS rather than picking a level for its size.", refs: [REFS.wcagInfo] });
    }
    previous = level;
  }

  // 2.4.3 Positive tabindex reorders the keyboard path.
  for (const element of visible("[tabindex]")) {
    if (Number(element.getAttribute("tabindex")) > 0) {
      add({ id: "a11y-tabindex", severity: "medium", title: "Elements jump ahead in the keyboard order", evidence: `${selectorOf(element)} (tabindex="${element.getAttribute("tabindex")}")`, impact: "Keyboard users are pulled to these elements first and then sent back, out of reading order.", fix: 'Remove positive tabindex values; use tabindex="0" only to make a custom control focusable, and order the HTML as it should be read.', refs: [REFS.wcagFocusOrder] });
    }
  }

  // 4.1.2 Frames need a title.
  for (const frame of visible("iframe")) {
    if (!frame.getAttribute("title")?.trim() && !accessibleName(frame)) {
      add({ id: "a11y-frame-title", severity: "medium", title: "Embedded frames without a title", evidence: `${selectorOf(frame)} (${(frame.getAttribute("src") ?? "").slice(0, 60)})`, impact: "A screen reader announces only “frame”, so the person cannot tell a video from a map or an ad.", fix: 'Give each iframe a title, for example title="Map of our shop".', refs: [REFS.wcagName] });
    }
  }

  // 1.4.2 Sound that starts on its own.
  for (const media of visible("video[autoplay], audio[autoplay]")) {
    if (!media.hasAttribute("muted")) {
      add({ id: "a11y-autoplay", severity: "medium", title: "Sound that plays on its own", evidence: selectorOf(media), impact: "Sound that starts by itself drowns out a screen reader, and the person may not find the control to stop it.", fix: "Start muted (or without autoplay) and let people choose to play sound.", refs: [REFS.wcagAudio] });
    }
  }

  // 1.4.4 Zoom turned off.
  const viewport = doc.querySelector("meta[name='viewport']")?.getAttribute("content") ?? "";
  const maximum = /maximum-scale\s*=\s*([\d.]+)/i.exec(viewport)?.[1];
  if (/user-scalable\s*=\s*(no|0)/i.test(viewport) || (maximum && Number(maximum) < 2)) {
    add({ id: "a11y-zoom", severity: "medium", title: "Zooming is turned off", evidence: `<meta name="viewport" content="${viewport.slice(0, 100)}">`, impact: "People with low vision cannot pinch to enlarge text on phones.", fix: "Remove user-scalable=no and maximum-scale from the viewport tag.", refs: [REFS.wcagResize] });
  }

  const findings = group(hits);
  const checked = {
    images: visible("img, svg[role='img']").length,
    fields: visible("input, select, textarea").length,
    controls: visible("button, a[href], [role='button'], [role='link']").length,
    headings: headings.length,
  };
  const passed: string[] = [];
  if (!findings.some((finding) => finding.id === "a11y-img-alt") && checked.images) passed.push(`All ${checked.images} images have a text alternative.`);
  if (!findings.some((finding) => finding.id === "a11y-field-label") && checked.fields) passed.push(`All ${checked.fields} form fields have a label.`);
  if (!findings.some((finding) => finding.id === "a11y-control-name") && checked.controls) passed.push(`All ${checked.controls} buttons and links have a name.`);
  if (lang) passed.push(`The page's language is set (${lang}).`);
  if (doc.title.trim()) passed.push("The page has a title.");
  return buildReport("accessibility", target, findings, passed, [
    `Checked in your browser on the page with its scripts removed: ${checked.images} images, ${checked.fields} form fields, ${checked.controls} buttons and links, ${checked.headings} headings.`,
    "Not covered here: colour contrast and text size (see Slop Check), keyboard traps, focus visibility and anything a script adds later. A clean report is a good start, not a full audit; test with a keyboard and a screen reader too.",
  ]);
}

function group(hits: Hit[]): Finding[] {
  const groups = new Map<string, Hit[]>();
  for (const hit of hits) groups.set(hit.id, [...(groups.get(hit.id) ?? []), hit]);
  return [...groups.values()].map((list) => {
    const unique = [...new Set(list.map((hit) => hit.evidence))];
    return {
      id: list[0]!.id,
      title: `${list[0]!.title} (${unique.length})`,
      severity: list[0]!.severity,
      evidence: unique.slice(0, 6).join("\n") + (unique.length > 6 ? `\n…and ${unique.length - 6} more` : ""),
      impact: list[0]!.impact,
      fix: list[0]!.fix,
      refs: list[0]!.refs,
    };
  });
}
