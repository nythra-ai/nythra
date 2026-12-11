"use client";

import { useEffect } from "react";
import { subscribeScroll } from "./scene/stage";

/**
 * On the landing, the footer rises out of the last scene: as it comes up, the closing copy fades away
 * instead of sliding under the header. Publishes how far the footer has come in as --footer-in (0 to 1).
 */
export function FooterBlend() {
  useEffect(() => {
    const root = document.documentElement;
    let last = -1;
    const update = () => {
      const footer = document.querySelector<HTMLElement>('[data-testid="site-footer"]');
      if (!footer) return;
      const top = footer.getBoundingClientRect().top;
      const value = Math.min(1, Math.max(0, (window.innerHeight - top) / (window.innerHeight * 0.45)));
      if (Math.abs(value - last) < 0.005) return;
      last = value;
      root.style.setProperty("--footer-in", value.toFixed(3));
    };
    update();
    const stop = subscribeScroll(update);
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      stop();
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      root.style.removeProperty("--footer-in");
    };
  }, []);
  return null;
}
