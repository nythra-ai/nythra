"use client";

import { useEffect, useRef } from "react";
import { cardScreens } from "./scene/anchors";
import { WORKSPACES, progressForCard, scrollToProgress } from "./scene/stage";
import styles from "./CardLinks.module.css";

/**
 * Clickable areas over the 3D workspace cards (the canvas sits behind the page, so it cannot take clicks).
 * The card in front opens that workspace's page; a card to the side turns the carousel to it first.
 * Keyboard and screen-reader users get the same links in the workspace menu and the page's list.
 */
export function CardLinks() {
  const layer = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let frame = 0;
    const tick = () => {
      frame = requestAnimationFrame(tick);
      const items = layer.current?.children;
      if (!items) return;
      cardScreens.forEach((card, i) => {
        const el = items[i] as HTMLElement | undefined;
        if (!el) return;
        const near = Math.abs(card.offset);
        const show = card.shown && near < 1.4 && card.w > 40;
        el.style.display = show ? "block" : "none";
        if (!show) return;
        const front = near < 0.25;
        el.dataset.front = front ? "true" : "false";
        el.style.transform = `translate(${card.x}px, ${card.y}px)`;
        el.style.width = `${card.w}px`;
        el.style.height = `${card.h}px`;
        el.style.zIndex = String(10 - Math.round(near * 4));
      });
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <div ref={layer} className={styles.layer} aria-hidden="true">
      {WORKSPACES.map((ws, i) => (
        <a
          key={ws.slug}
          href={`/features/${ws.slug}`}
          tabIndex={-1}
          className={styles.card}
          data-testid="card-link"
          data-slug={ws.slug}
          onClick={(event) => {
            // A card to the side turns to the front first; only the front card opens its page.
            if ((event.currentTarget as HTMLElement).dataset.front !== "true") {
              event.preventDefault();
              scrollToProgress(progressForCard(i));
            }
          }}
        >
          <span className={styles.hint}>Explore {ws.name} →</span>
        </a>
      ))}
    </div>
  );
}
