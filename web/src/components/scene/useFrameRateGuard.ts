"use client";

import { useEffect, useState } from "react";

/** Time for the scene's first frames (shader compiles, textures) before the count starts. */
const WARM_UP_MS = 1500;
/** How long the frame rate is measured, once. */
const WINDOW_MS = 4000;
/** Below this the page is effectively frozen; a weak but real GPU stays well above it. */
const MIN_FPS = 10;

/**
 * Watches the first seconds after the 3D canvas appears. If the page can't reach MIN_FPS
 * (WebGL drawn without a usable GPU that the head check could not recognise), it marks the
 * page data-scene="slow" and returns true, so the caller unmounts the scene and the page shows
 * its no-3D view instead of staying frozen. Time in a hidden tab doesn't count.
 */
export function useFrameRateGuard(): boolean {
  const [tooSlow, setTooSlow] = useState(false);

  useEffect(() => {
    let raf = 0;
    let begin = Infinity;
    let frames = 0;
    let done = false;

    const tick = (now: number) => {
      if (done) return;
      if (begin === Infinity) {
        // Start the clock once the scene has a canvas (its code loads separately).
        if (document.querySelector("canvas")) begin = now + WARM_UP_MS;
      } else if (now >= begin) {
        frames++;
        const elapsed = now - begin;
        if (elapsed >= WINDOW_MS) {
          done = true;
          if ((frames * 1000) / elapsed < MIN_FPS) {
            document.documentElement.dataset.scene = "slow";
            setTooSlow(true);
          }
          return;
        }
      }
      raf = requestAnimationFrame(tick);
    };

    const onVisibility = () => {
      cancelAnimationFrame(raf);
      if (done || document.hidden) return;
      // Measure again from the start: a hidden tab gets no frames.
      begin = Infinity;
      frames = 0;
      raf = requestAnimationFrame(tick);
    };

    if (!document.hidden) raf = requestAnimationFrame(tick);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      done = true;
      cancelAnimationFrame(raf);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  return tooSlow;
}
