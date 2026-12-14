"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { heroAnchors } from "./scene/anchors";
import { phases, scrollProgress, smooth, subscribeScroll } from "./scene/stage";
import styles from "./HeroActions.module.css";

/**
 * The hero's buttons and scroll cue. The title and copy are drawn in 3D; these are real links,
 * placed right under the drawn copy and following it as the hero leaves. Without the 3D scene
 * (no WebGL or no JavaScript) they sit under the plain hero text.
 */
export function HeroActions() {
  const actions = useRef<HTMLDivElement>(null);
  const cue = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      if (document.documentElement.dataset.scene !== "on") return;
      const ph = phases(scrollProgress());
      // In once the words have decoded, out as the hero slides away (it moves up with the panel).
      const shown = smooth(0.75, 1, ph.reveal) * (1 - smooth(0.05, 0.4, ph.exit));
      const lift = ph.exit * 1.3 * window.innerHeight;
      if (actions.current) {
        const style = actions.current.style;
        style.top = `${heroAnchors.bodyBottom * 100}vh`;
        style.left = `${heroAnchors.left * 100}vw`;
        style.opacity = shown.toFixed(3);
        style.transform = `translateY(${(-lift + (1 - shown) * 12).toFixed(1)}px)`;
        style.visibility = shown > 0.02 ? "visible" : "hidden";
      }
      if (cue.current) {
        const cueShown = smooth(0.85, 1, ph.reveal) * (1 - smooth(0, 0.12, ph.exit));
        cue.current.style.opacity = cueShown.toFixed(3);
        cue.current.style.visibility = cueShown > 0.02 ? "visible" : "hidden";
      }
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    const stop = subscribeScroll(schedule);
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    // The copy's position is known once its fonts load and it is drawn; check again shortly after.
    const late = window.setTimeout(schedule, 1200);
    return () => {
      stop();
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      window.clearTimeout(late);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <>
      <div ref={actions} className={styles.actions} data-testid="hero-actions">
        <Link href="/app/chat" className={styles.primary}>
          Start talking
        </Link>
        <a href="#features" className={styles.secondary}>
          <span className={styles.long}>See the features</span>
          <span className={styles.short}>Features</span> <span aria-hidden="true">→</span>
        </a>
      </div>
      <div ref={cue} className={styles.cue} aria-hidden="true">
        <span>Scroll</span>
        <span className={styles.line} />
      </div>
    </>
  );
}
