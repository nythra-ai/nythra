"use client";

import { scrollToProgress } from "./scene/stage";
import styles from "./BackToTop.module.css";

/** Scrolls back to the pendant at the top; the closing scene ends where the page began. */
export function BackToTop() {
  return (
    <button type="button" className={styles.button} onClick={() => scrollToProgress(0)}>
      Back to the top
    </button>
  );
}
