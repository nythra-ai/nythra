import { SceneLoader } from "@/components/scene/SceneLoader";
import { SmoothScroll } from "@/components/SmoothScroll";
import { WorkspaceMenu } from "@/components/WorkspaceMenu";
import { BackToTop } from "@/components/BackToTop";
import { NythraMark } from "@/components/NythraMark";
import {
  CLOSING_LINE,
  CLOSING_TITLE,
  HERO_BODY,
  HERO_TITLE,
  LAB_LINE,
  LIMITS,
  PRIVACY_POINTS,
  STEPS,
  STEPS_TITLE,
  WORKSPACES,
} from "@/components/scene/stage";
import { SITE_DESCRIPTION, SITE_NAME, SITE_URL } from "@/lib/site";
import styles from "./page.module.css";

/**
 * Runs before the landing page paints: the 3D scene is only switched on when WebGL works.
 * Without it (or without JavaScript) the plain, readable layout stays, with no flash.
 */
const SCENE_CHECK = `(function(){try{var c=document.createElement("canvas");var g=c.getContext("webgl2")||c.getContext("webgl");if(g){document.documentElement.dataset.scene="on";var l=g.getExtension("WEBGL_lose_context");if(l)l.loseContext();}}catch(e){}})();`;

/** Structured data for search engines and AI crawlers. */
const JSON_LD = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebSite",
      "@id": `${SITE_URL}/#website`,
      url: `${SITE_URL}/`,
      name: SITE_NAME,
      description: SITE_DESCRIPTION,
      inLanguage: "en",
    },
    {
      "@type": "WebApplication",
      "@id": `${SITE_URL}/#app`,
      name: SITE_NAME,
      url: `${SITE_URL}/`,
      description: SITE_DESCRIPTION,
      applicationCategory: "BusinessApplication",
      operatingSystem: "Any (web browser)",
      featureList: WORKSPACES.map((ws) => `${ws.name}: ${ws.line}`),
    },
  ],
};

export default function Home() {
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: SCENE_CHECK }} />
      <script
        type="application/ld+json"
        // Escape "<" so the JSON can never close the script tag.
        dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD).replace(/</g, "\\u003c") }}
      />
      <SmoothScroll />
      <div className={styles.stage} aria-hidden="true">
        <SceneLoader />
      </div>
      {/* Shown only when the 3D scene can't run (no WebGL or no JavaScript). */}
      <div className={styles.fallbackArt} aria-hidden="true">
        <NythraMark id="fallback-mark" className={styles.fallbackMark} />
      </div>

      <nav className={styles.nav} aria-label="Main">
        <a href="#features">FEATURES</a>
        <span className={styles.rule} aria-hidden="true" />
        <a href="/app/chat">EARLY ACCESS</a>
      </nav>

      <main className="landing">
        {/*
          The scene draws these words on the canvas; the same text lives here so
          search engines, AI crawlers and screen readers get it without WebGL.
        */}
        {/* Scene 1: the pendant. Scene 2: it bursts and the hero rises. */}
        <section className={styles.intro} aria-hidden="true" />
        <section className={styles.burst} aria-hidden="true" />
        <section className={styles.hero}>
          <h1 className={`sr-only ${styles.heroTitle}`}>
            <span className={styles.heroBrand}>Nythra, </span>
            {HERO_TITLE.join(" ").toLowerCase()}
          </h1>
          {HERO_BODY.map((line) => (
            <p key={line} className={`sr-only ${styles.heroLine}`}>
              {line}
            </p>
          ))}
        </section>

        {/* Scene 3: the six workspaces on glass cards turning around the chain. */}
        <section id="features" className={styles.workspaces} aria-labelledby="workspaces-title">
          <h2 id="workspaces-title" className="sr-only">Six workspaces</h2>
          <ul className={`sr-only ${styles.workspaceList}`}>
            {WORKSPACES.map((ws) => (
              <li key={ws.name}>
                <h3>{ws.name}</h3>
                <p>{ws.line}</p>
              </li>
            ))}
          </ul>
          <WorkspaceMenu />
        </section>

        {/* Scene 4: down the cables into the engine room, where the crystals form the drop. */}
        <section className={styles.engine} aria-labelledby="engine-title">
          <div className={styles.engineCopy}>
            <h2 id="engine-title">{STEPS_TITLE}</h2>
            <ol>
              {STEPS.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          </div>
        </section>

        {/* Scene 5: through the floor to the sea bed, where a glass bubble keeps the drop: privacy. */}
        <section className={styles.lab} aria-labelledby="lab-title">
          <div className={`${styles.engineCopy} ${styles.labCopy}`}>
            <h2 id="lab-title">Your work stays yours</h2>
            <p>{LAB_LINE}</p>
            <ul>
              {PRIVACY_POINTS.map((point) => (
                <li key={point}>{point}</li>
              ))}
            </ul>
          </div>
        </section>

        {/* Scene 6: a comet leads the camera up out of the water, back to the pendant. */}
        <section className={styles.closing} aria-labelledby="closing-title">
          {/* Anchor sits where the pendant has settled, so the nav link lands on the finished frame. */}
          <span id="access" className={styles.anchor} aria-hidden="true" />
          <div className={styles.closingCopy}>
            <h2 id="closing-title">{CLOSING_TITLE}</h2>
            <p>{CLOSING_LINE}</p>
            <p className={styles.closingLinks}>
              <a href="/app/chat" className={styles.startLink}>
                Start talking
              </a>
              <a href="/status">Status</a>
              <a href="/limitations">All limitations</a>
            </p>
            <h3>What Nythra can&apos;t do yet</h3>
            <ul>
              {LIMITS.map((limit) => (
                <li key={limit}>{limit}</li>
              ))}
            </ul>
            <BackToTop />
          </div>
        </section>
      </main>
    </>
  );
}
