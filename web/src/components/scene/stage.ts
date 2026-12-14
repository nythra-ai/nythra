/**
 * Shared choreography for the landing scene.
 *
 * Scroll position lives in a plain mutable object (not React state) so the
 * render loop can read it every frame without re-rendering React.
 * Progress is measured in viewport heights: 1 = scrolled one screen.
 */

export const scrollState = { y: 0, viewport: 1 };

export function scrollProgress(): number {
  return scrollState.y / Math.max(1, scrollState.viewport);
}

const scrollListeners = new Set<() => void>();

/** Called by the scroller; DOM widgets that follow the scene subscribe below. */
export function setScroll(y: number, viewport: number) {
  scrollState.y = y;
  scrollState.viewport = viewport;
  scrollListeners.forEach((listener) => listener());
}

export function subscribeScroll(listener: () => void): () => void {
  scrollListeners.add(listener);
  return () => scrollListeners.delete(listener);
}

let scrollToImpl: ((y: number) => void) | null = null;

export function registerScrollTo(impl: ((y: number) => void) | null) {
  scrollToImpl = impl;
}

/** Scroll the page to a progress value (in viewport heights). */
export function scrollToProgress(p: number) {
  const y = p * scrollState.viewport;
  if (scrollToImpl) scrollToImpl(y);
  else window.scrollTo({ top: y });
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** 0 → 1 across [a, b], eased at both ends. */
export function smooth(a: number, b: number, x: number): number {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

export type Phases = {
  /** Camera closes in on the pendant. */
  descend: number;
  /** Dust is drawn in toward the drop just before it bursts. */
  gather: number;
  /** Dust flies outward from the drop. */
  spread: number;
  /** Brightness of the gold flash (rises, peaks, falls). */
  flash: number;
  /** Flash colour shifts from gold toward white-pink. */
  pink: number;
  /** The dark hero panel rises from the bottom. */
  rise: number;
  /** The glass drop moves from pendant pose to hero pose. */
  hero: number;
  /** Hero text lines decode in. */
  reveal: number;
  /** The hero slides up and away while the card carousel rises in. */
  exit: number;
  /** The carousel lifts away as the camera follows the cables down into the engine room. */
  leave: number;
  /** Crystals fly in and settle into the shape of the drop. */
  assemble: number;
  /** Slow turn around the reactor while it is on screen (unbounded). */
  orbit: number;
  /** The camera sinks through the reactor floor into the water below. */
  dive: number;
  /** On the sea bed: the glass bubble's glow and the rising bubbles come up. */
  seabed: number;
  /** A comet rises from the sea bed toward the surface (linear, 0 → 1). */
  comet: number;
  /** The camera follows it up out of the water; a dark veil covers the cut. */
  surface: number;
  /** Back above water: the veil lifts and the pendant comes down to where the page began. */
  home: number;
  /** Opacity of the dark veil between the sea bed and the pendant. */
  veil: number;
};

export function phases(p: number): Phases {
  return {
    descend: smooth(0, 0.75, p),
    gather: smooth(0.3, 0.6, p) * (1 - smooth(0.6, 0.78, p)),
    spread: smooth(0.6, 1.4, p),
    flash: smooth(0.55, 0.95, p) * (1 - smooth(1.05, 1.5, p)),
    pink: smooth(0.85, 1.15, p),
    rise: easeOutCubic(clamp01((p - 0.95) / 0.75)),
    hero: smooth(1.0, 1.75, p),
    reveal: clamp01((p - 1.3) / 0.5),
    exit: smooth(2.25, 3.0, p),
    leave: smooth(6.3, 7.3, p),
    assemble: smooth(6.9, 8.1, p),
    orbit: Math.max(0, p - 6.8),
    dive: smooth(9.0, 10.0, p),
    seabed: smooth(9.55, 10.45, p),
    comet: clamp01((p - 11.3) / 1.0),
    surface: smooth(12.0, 12.5, p),
    home: smooth(12.45, 13.3, p),
    veil: smooth(12.0, 12.45, p) * (1 - smooth(12.5, 12.95, p)),
  };
}

/* ---------- Workspace carousel ---------- */

/** Scroll progress at which the first card faces the camera, and the scroll per card. */
export const CAROUSEL_START = 3.0;
/** Eight cards between p 3.0 and p 6.0 (the last card rests before the carousel leaves at 6.3). */
export const CARD_STEP = 3 / 7;

/**
 * Which card faces the camera, as a float from 0 to the last index.
 * Each step lingers on its card before turning to the next.
 */
export function carouselPosition(p: number): number {
  const raw = Math.min(WORKSPACES.length - 1, Math.max(0, (p - CAROUSEL_START) / CARD_STEP));
  const index = Math.floor(raw);
  return index + smooth(0.2, 0.8, raw - index);
}

export function progressForCard(index: number): number {
  return CAROUSEL_START + index * CARD_STEP + 0.02;
}

/**
 * Where to glide to when scrolling stops halfway through a turn between two
 * cards, so a card never rests cut off at the edge. Null when a card is
 * already at rest. Leans towards the way the reader was scrolling.
 */
export function carouselSnapTarget(p: number, direction: number): number | null {
  const raw = (p - CAROUSEL_START) / CARD_STEP;
  if (raw <= 0 || raw >= WORKSPACES.length - 1) return null;
  const index = Math.floor(raw);
  const turn = raw - index;
  if (turn <= 0.2 || turn >= 0.8) return null;
  const threshold = direction > 0 ? 0.35 : direction < 0 ? 0.65 : 0.5;
  return progressForCard(turn > threshold ? index + 1 : index);
}

export type Workspace = {
  name: string;
  /** Its public page: /features/<slug> (and /docs/<slug>). */
  slug: string;
  /** Where it lives in the app. */
  appPath: string;
  line: string;
  /** Three linear-space colours for the card's moving image. */
  palette: [[number, number, number], [number, number, number], [number, number, number]];
  /** Overlay pattern drawn into the card image. */
  pattern: number;
};

export const WORKSPACES: Workspace[] = [
  {
    name: "Research Desk",
    slug: "research-desk",
    appPath: "/app/research",
    line: "Web research with sources. Every claim says where it came from, or that it couldn't be confirmed.",
    palette: [[0.01, 0.06, 0.08], [0.05, 0.3, 0.32], [0.55, 0.5, 0.38]],
    pattern: 0,
  },
  {
    name: "File Lab",
    slug: "file-lab",
    appPath: "/app/files",
    line: "PDF, Word, Excel and slides, read in your browser. Numbers are computed, not guessed.",
    palette: [[0.05, 0.02, 0.08], [0.45, 0.28, 0.06], [0.32, 0.24, 0.55]],
    pattern: 1,
  },
  {
    name: "Watchers",
    slug: "watchers",
    appPath: "/app/watchers",
    line: "Agents on a schedule that watch pages, news and competitors, then tell you what changed.",
    palette: [[0.01, 0.02, 0.1], [0.08, 0.12, 0.45], [0.6, 0.16, 0.34]],
    pattern: 2,
  },
  {
    name: "Shield",
    slug: "shield",
    appPath: "/app/shield",
    line: "Passive security checks for your site, dependencies, leaked secrets and CI. Defensive only.",
    palette: [[0.005, 0.03, 0.03], [0.04, 0.22, 0.16], [0.36, 0.42, 0.4]],
    pattern: 3,
  },
  {
    name: "Studio",
    slug: "studio",
    appPath: "/app/studio",
    line: "Design review and a slop check for what you make, with fixes you can act on.",
    palette: [[0.06, 0.01, 0.04], [0.55, 0.12, 0.26], [0.6, 0.34, 0.1]],
    pattern: 4,
  },
  {
    name: "Visibility Check",
    slug: "visibility-check",
    appPath: "/app/visibility",
    line: "SEO basics, speed, schema and AI readiness, with ready-to-use fix files.",
    palette: [[0.02, 0.01, 0.07], [0.22, 0.16, 0.5], [0.08, 0.36, 0.45]],
    pattern: 5,
  },
  {
    name: "Quantum Readiness",
    slug: "quantum-readiness",
    appPath: "/app/quantum",
    line: "Post-quantum checks for your site's TLS, your SSH server, your code and your wallets.",
    palette: [[0.008, 0.016, 0.035], [0.1, 0.26, 0.42], [0.62, 0.64, 0.7]],
    pattern: 6,
  },
  {
    name: "Trade Lab",
    slug: "trade-lab",
    appPath: "/app/trade",
    line: "US stock setups planned, replayed on past days and sized to your risk. Analysis only, never orders.",
    palette: [[0.008, 0.03, 0.02], [0.05, 0.3, 0.2], [0.62, 0.5, 0.2]],
    pattern: 7,
  },
];

/* ---------- Camera and view geometry ---------- */

export const CAMERA_Z = 6;
export const CAMERA_FOV = 35;
/** Where the camera looks; the hero is laid out around this point. */
export const VIEW_CENTER_Y = -0.1;

/** Visible height and width of the frame at depth z (world units). */
export function viewSizeAt(z: number, aspect: number): { w: number; h: number } {
  const h = 2 * Math.tan(((CAMERA_FOV / 2) * Math.PI) / 180) * (CAMERA_Z - z);
  return { w: h * aspect, h };
}

/** The pendant "world" moves up and grows a little as the camera closes in. */
export function pendantWorld(descend: number): { y: number; scale: number } {
  return { y: -0.7 * descend, scale: 1 + 0.15 * descend };
}

/* ---------- Hero layout ---------- */

/** Fractions of the frame: x from -0.5 (left) to 0.5, y from -0.5 (bottom) to 0.5 (top). */
export type HeroLayout = {
  portrait: boolean;
  /** Top-left corner of the title block; size is the font size as a fraction of frame height. */
  title: { x: number; y: number; size: number; maxWidth: number };
  /** Top-left corner of the body copy; `y: null` puts it right under the title. */
  body: { x: number; y: number | null; size: number; maxWidth: number };
  /** Centre of the glass drop and its height, as fractions of the frame. */
  drop: { x: number; y: number; height: number };
};

export function heroLayout(aspect: number): HeroLayout {
  if (aspect < 1.05) {
    return {
      portrait: true,
      // Title under the header, the drop beside its last line, then the copy and the buttons.
      title: { x: -0.42, y: 0.35, size: 0.15 * aspect, maxWidth: 0.84 },
      body: { x: -0.42, y: -0.1, size: 0.036 * aspect, maxWidth: 0.84 },
      drop: { x: 0.2, y: 0.09, height: 0.24 },
    };
  }
  return {
    portrait: false,
    // Two balanced halves: the words on the left (title, copy, then the buttons in HTML), the drop
    // centred in the right half, both centred on the same line.
    title: { x: -0.38, y: 0.21, size: 0.1, maxWidth: 0.48 },
    body: { x: -0.38, y: null, size: 0.0185, maxWidth: 0.32 },
    drop: { x: 0.25, y: 0.0, height: 0.46 },
  };
}

/** The headline as a sentence (HTML, metadata) and as the lines drawn in 3D (decided 13 Dec 2026). */
export const HERO_HEADLINE = "Eight workspaces. One agent. Real work.";
export const HERO_TITLE = ["EIGHT WORKSPACES.", "ONE AGENT.", "REAL WORK."];

export const HERO_BODY = [
  "Research with sources. Files read in your browser. Watchers on the pages you care about. Checks on what you build. Post-quantum checks for your keys. Stock setups tested on the past.",
  "You approve the plan; Nythra follows through.",
];

/** Scene 4 (engine room): how a task runs. */
export const STEPS_TITLE = "From a question to finished work";
export const STEPS = [
  "Ask in plain words, or drop in a file.",
  "Nythra drafts a plan. Nothing runs until you approve it.",
  "It works in the background, with sources you can check.",
  "You get the result, and the trail of how it got there.",
];

/** Scene 5 (under water): privacy, "beneath the surface". */
export const LAB_LINE = "Beneath the surface, you decide what is kept.";
export const PRIVACY_POINTS = [
  "Files are opened and counted in your browser. Only what a task needs is sent to the AI model.",
  "Secret leak checks run entirely in your browser and are never stored.",
  "No sign-up, and you can delete everything from your browser in one click.",
];

/** Scene 6 (closing): back at the pendant, an honest status instead of a sign-up form. */
export const CLOSING_TITLE = "Nythra is still being built";
export const CLOSING_LINE = "The eight workspaces are open and free to use, within a daily limit. More is on the way.";

/** Honest limits; shown quietly in the closing scene, near early access. */
export const LIMITS = [
  "Log in to sites or fill in forms for you.",
  "Read scanned PDFs that have no text layer.",
  "Run active security tests on a site you haven't verified as yours.",
  "Talk by voice, or answer you on Telegram.",
  "Place trades, show live stock prices or send price alerts.",
  "Work without limits: free use has a daily quota, so a big research job may wait a day.",
];

/** Pendant drop: logo units → world units, resting height, and full height in logo units. */
export const DROP_SCALE = 0.0034;
export const PENDANT_DROP_Y = 0.78;
export const DROP_HEIGHT_UNITS = 200;

/** Depth of the hero panel and of the drop floating in front of it. */
export const PANEL_Z = 0;
export const HERO_DROP_Z = 0.9;
