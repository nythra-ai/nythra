import Link from "next/link";
import { NythraMark } from "./NythraMark";
import { docsHref } from "@/lib/site";
import styles from "./SceneNotice.module.css";

/**
 * What the home page shows when its 3D scene can't run (no WebGL, no JavaScript, WebGL without a
 * graphics card, or the scene failed or was too slow): a short notice with the ways in. The
 * landing's copy stays in the page, out of sight, for search engines, AI crawlers and screen
 * readers (see globals.css).
 */
export function SceneNotice() {
  return (
    <div className={styles.notice} data-testid="scene-notice">
      <NythraMark id="notice-mark" className={styles.mark} />
      <p className={styles.title}>This browser can&apos;t draw the 3D scene</p>
      <p className={styles.body}>
        Nythra&apos;s home page is a 3D scene. It needs JavaScript and WebGL on a graphics card, and one of
        them is off or unavailable here. The workspaces themselves don&apos;t need it.
      </p>
      <div className={styles.actions}>
        <Link href="/app/chat" className={styles.primary}>
          Start talking
        </Link>
        <Link href="/features" className={styles.secondary}>
          See the features
        </Link>
        <a href={docsHref()} className={styles.secondary}>
          Read the Docs
        </a>
      </div>
    </div>
  );
}
