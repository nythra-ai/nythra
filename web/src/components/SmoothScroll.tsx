"use client";

import { useEffect } from "react";
import Lenis from "lenis";
import gsap from "gsap";
import "lenis/dist/lenis.css";
import { carouselSnapTarget, registerScrollTo, setScroll } from "./scene/stage";

/**
 * Smooth wheel scrolling (Lenis, driven by the GSAP ticker) that also feeds the
 * scroll position to the 3D scene. With reduced motion, native scrolling is kept.
 */
export function SmoothScroll() {
  useEffect(() => {
    const update = (y: number) => setScroll(y, window.innerHeight);
    update(window.scrollY);
    const onResize = () => update(window.scrollY);
    window.addEventListener("resize", onResize);

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const onScroll = () => update(window.scrollY);
      window.addEventListener("scroll", onScroll, { passive: true });
      registerScrollTo((y) => window.scrollTo({ top: y }));
      return () => {
        registerScrollTo(null);
        window.removeEventListener("scroll", onScroll);
        window.removeEventListener("resize", onResize);
      };
    }

    // In-page links (#features, #access) glide through the scenes instead of jumping.
    const lenis = new Lenis({ lerp: 0.085, smoothWheel: true, anchors: { duration: 2.4 } });

    // In the carousel, a scroll that comes to rest between two cards glides on to the nearer one.
    let settle: number | undefined;
    let touching = false;
    let direction = 0;
    const snap = () => {
      if (touching) return;
      const target = carouselSnapTarget(lenis.scroll / window.innerHeight, direction);
      if (target !== null) lenis.scrollTo(target * window.innerHeight, { duration: 0.9 });
    };
    const scheduleSnap = () => {
      window.clearTimeout(settle);
      settle = window.setTimeout(snap, 160);
    };
    const onTouchStart = () => {
      touching = true;
      window.clearTimeout(settle);
    };
    const onTouchEnd = () => {
      touching = false;
      scheduleSnap();
    };
    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchend", onTouchEnd, { passive: true });
    window.addEventListener("touchcancel", onTouchEnd, { passive: true });

    lenis.on("scroll", (instance: Lenis) => {
      update(instance.scroll);
      if (instance.direction) direction = instance.direction;
      scheduleSnap();
    });
    const tick = (time: number) => lenis.raf(time * 1000);
    gsap.ticker.add(tick);
    gsap.ticker.lagSmoothing(0);
    registerScrollTo((y) => lenis.scrollTo(y, { duration: 1.4 }));

    return () => {
      registerScrollTo(null);
      window.clearTimeout(settle);
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchend", onTouchEnd);
      window.removeEventListener("touchcancel", onTouchEnd);
      gsap.ticker.remove(tick);
      lenis.destroy();
      window.removeEventListener("resize", onResize);
    };
  }, []);

  return null;
}
