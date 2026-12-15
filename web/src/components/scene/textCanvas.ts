import { display, mono } from "@/app/fonts";

/**
 * A canvas for text that becomes a WebGL texture. It is CPU-backed (`willReadFrequently`): on some
 * Android phones, uploading a GPU-accelerated 2D canvas into WebGL gives an empty texture, and the
 * hero title and the card text vanished there. The context attributes are fixed by the first
 * `getContext` call, so it is made here, before anything draws.
 */
export function textCanvas(width = 1, height = 1): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d", { willReadFrequently: true });
  return canvas;
}

/**
 * Runs `draw` once the display fonts are ready. If they are slow or fail to load, it draws after
 * `waitMs` with the fallback fonts (text in the wrong font beats no text), and draws again when the
 * real fonts arrive. Returns a cancel function for effect cleanup.
 */
export function whenFontsReady(draw: () => void, waitMs = 2500): () => void {
  let cancelled = false;
  let drawn = false;
  const timer = window.setTimeout(() => {
    if (cancelled || drawn) return;
    drawn = true;
    draw();
  }, waitMs);
  Promise.all([
    document.fonts.load(`700 64px ${display.style.fontFamily}`),
    document.fonts.load(`400 16px ${mono.style.fontFamily}`),
  ]).then(
    () => {
      if (cancelled) return;
      window.clearTimeout(timer);
      drawn = true;
      draw();
    },
    () => {
      if (cancelled) return;
      window.clearTimeout(timer);
      if (drawn) return;
      drawn = true;
      draw();
    },
  );
  return () => {
    cancelled = true;
    window.clearTimeout(timer);
  };
}
