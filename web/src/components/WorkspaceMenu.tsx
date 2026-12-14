"use client";

import { useEffect, useRef } from "react";
import {
  WORKSPACES,
  carouselPosition,
  progressForCard,
  scrollProgress,
  scrollToProgress,
  smooth,
  subscribeScroll,
} from "./scene/stage";
import styles from "./WorkspaceMenu.module.css";

/**
 * Lists the eight workspaces beside the carousel. The card facing the camera is
 * marked as current; choosing another turns the carousel to it.
 */
export function WorkspaceMenu() {
  const menu = useRef<HTMLElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const more = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    let current = -1;
    let shown = -1;
    const sync = () => {
      const p = scrollProgress();
      // The menu is pinned from the moment its section reaches the screen, which is while the
      // hero is still up. Keep it hidden until the carousel has risen in, and let it go as the
      // camera heads down to the engine room.
      const opacity = smooth(2.7, 3.0, p) * (1 - smooth(6.2, 6.55, p));
      if (menu.current && opacity !== shown) {
        shown = opacity;
        menu.current.style.opacity = String(opacity);
        menu.current.style.visibility = opacity > 0.01 ? "visible" : "hidden";
      }
      const index = Math.round(carouselPosition(p));
      if (index === current || !list.current) return;
      current = index;
      const ws = WORKSPACES[index];
      if (more.current && ws) {
        more.current.href = `/features/${ws.slug}`;
        more.current.textContent = `Explore ${ws.name} →`;
      }
      list.current.querySelectorAll("button").forEach((button, i) => {
        if (i === index) button.setAttribute("aria-current", "true");
        else button.removeAttribute("aria-current");
      });
    };
    sync();
    return subscribeScroll(sync);
  }, []);

  return (
    <nav ref={menu} className={styles.menu} aria-label="Workspaces">
      <p className={styles.heading}>What do you need done?</p>
      <ul ref={list} className={styles.list}>
        {WORKSPACES.map((ws, i) => (
          <li key={ws.name}>
            <button type="button" className={styles.item} onClick={() => scrollToProgress(progressForCard(i))}>
              <span className={styles.arrow} aria-hidden="true">→</span>
              {ws.name}
            </button>
          </li>
        ))}
      </ul>
      <a ref={more} className={styles.more} href={`/features/${WORKSPACES[0]!.slug}`} data-testid="explore-current">
        Explore {WORKSPACES[0]!.name} →
      </a>
    </nav>
  );
}
