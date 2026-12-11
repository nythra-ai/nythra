/**
 * The "made by AI" look, as rules Slop Check applies to computed styles. Kept in its own file so
 * the list is easy to review and extend. Each rule says what it looks for and why it matters.
 */
export type SlopRule = { id: string; title: string; why: string; fix: string };

export const SLOP_RULES: Record<string, SlopRule> = {
  "purple-gradient": {
    id: "purple-gradient",
    title: "Purple or violet gradient",
    why: "Purple-to-blue gradients are the default look of AI-generated pages; they make a site feel generic.",
    fix: "Use a flat background from your own palette, or a gradient between two close shades of your brand color.",
  },
  glow: {
    id: "glow",
    title: "Glow or neon shadow",
    why: "Large colored glows read as a stock 'futuristic' effect and lower legibility around text.",
    fix: "Use no shadow, or a small neutral shadow (gray or black, little blur) to show depth.",
  },
  "emoji-icon": {
    id: "emoji-icon",
    title: "Emoji used as icons",
    why: "Emoji as headings or button icons look different on every device and signal a quick, generated page.",
    fix: "Use one consistent icon set (SVG), or no icons at all.",
  },
  "left-border-card": {
    id: "left-border-card",
    title: "Cards with a colored left border",
    why: "Rounded cards with a thick colored stripe on the left are a common AI template pattern.",
    fix: "Separate cards with spacing or a full, subtle border; use color for meaning, not decoration.",
  },
  "eyebrow-labels": {
    id: "eyebrow-labels",
    title: "An uppercase label above every heading",
    why: "Small spaced-out uppercase labels over each heading are a template habit that adds noise without information.",
    fix: "Keep a label only where it says something the heading does not; let headings stand alone.",
  },
  "gradient-text": {
    id: "gradient-text",
    title: "Gradient-filled text",
    why: "Rainbow or purple gradient text is a hallmark of generated landing pages and is harder to read.",
    fix: "Use a solid text color with strong contrast.",
  },
  "small-text": {
    id: "small-text",
    title: "Text smaller than 14px",
    why: "Small text is hard to read, especially on phones and for people with weaker eyesight.",
    fix: "Use at least 14px for body and interface text (16px is a good default for reading).",
  },
  contrast: {
    id: "contrast",
    title: "Text contrast below WCAG AA",
    why: "WCAG 2.2 AA asks for at least 4.5:1 for normal text and 3:1 for large text; below that many people cannot read it.",
    fix: "Darken the text or lighten the background (or the other way round) until the ratio passes.",
  },
};
