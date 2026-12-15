import type { Metadata } from "next";
import { fitTitle, shareMeta } from "@/lib/meta";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FeatureTool } from "@/components/feature/FeatureTool";
import { FeatureVisual } from "@/components/feature/FeatureVisual";
import { WORKSPACES } from "@/components/scene/stage";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { featureBySlug } from "@/content/features";
import { SCENE_CHECK } from "@/lib/scene-check";
import { docsHref } from "@/lib/site";
import styles from "../features.module.css";

export const dynamicParams = false;

export function generateStaticParams() {
  return WORKSPACES.map((ws) => ({ slug: ws.slug }));
}

export async function generateMetadata({ params }: PageProps<"/features/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const ws = WORKSPACES.find((item) => item.slug === slug);
  const copy = featureBySlug(slug);
  if (!ws || !copy) return {};
  const title = fitTitle(`${ws.name}: ${copy.headline} · Nythra`, `${ws.name}: ${copy.headline}`, `${ws.name} · Nythra`);
  return {
    title,
    description: ws.line,
    alternates: { canonical: `/features/${slug}` },
    ...shareMeta(`${ws.name}: ${copy.headline}`, ws.line, `/features/${slug}`),
  };
}

export default async function FeaturePage({ params }: PageProps<"/features/[slug]">) {
  const { slug } = await params;
  const index = WORKSPACES.findIndex((item) => item.slug === slug);
  const ws = WORKSPACES[index];
  const copy = featureBySlug(slug);
  if (!ws || !copy) notFound();
  const next = WORKSPACES[(index + 1) % WORKSPACES.length]!;
  const previous = WORKSPACES[(index + WORKSPACES.length - 1) % WORKSPACES.length]!;

  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: SCENE_CHECK }} />
      <SiteHeader />
      <main className={styles.main} data-testid="feature-page" data-slug={slug}>
        <section className={styles.hero}>
          <div className={styles.heroText}>
            <p className={styles.crumb}>
              <Link href="/#features">Workspaces</Link> <span aria-hidden="true">/</span> {String(index + 1).padStart(2, "0")} of {WORKSPACES.length}
            </p>
            <h1 className={styles.title}>{ws.name}</h1>
            <p className={styles.headline}>{copy.headline}</p>
            <p className={styles.intro}>{copy.intro}</p>
            <div className={styles.actions}>
              <a href="#try" className={styles.primary} data-testid="feature-try">
                Try {ws.name}
              </a>
              <Link href={docsHref(slug)} className={styles.secondary}>
                Read the docs
              </Link>
            </div>
          </div>
          <div className={styles.visual}>
            <div className={styles.canvas} data-testid="feature-canvas">
              <FeatureVisual index={index} />
            </div>
            {/* Shown when the 3D card can't run (no WebGL or no JavaScript). */}
            <div className={styles.staticCard} aria-hidden="true">
              <span className={styles.staticCount}>
                {String(index + 1).padStart(2, "0")} / {String(WORKSPACES.length).padStart(2, "0")}
              </span>
              <span className={styles.staticName}>{ws.name}</span>
              <span className={styles.staticLine}>{ws.line}</span>
            </div>
          </div>
        </section>

        <section id="try" className={styles.tool} aria-labelledby="try-title" data-testid="feature-tool">
          <h2 id="try-title">Try it here</h2>
          <p className={styles.toolNote}>It works right on this page: no sign-up. Your work is kept in this browser.</p>
          <FeatureTool slug={slug} />
        </section>

        <section className={styles.section} aria-labelledby="can-title">
          <h2 id="can-title">What you can do</h2>
          <ul className={styles.list}>
            {copy.canDo.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>

        <section className={styles.section} aria-labelledby="how-title">
          <h2 id="how-title">How it works</h2>
          <ol className={styles.steps}>
            {copy.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </section>

        <section className={styles.section} aria-labelledby="shots-title">
          <h2 id="shots-title">What it looks like</h2>
          {copy.shots.map((shot) => (
            <figure key={shot.src} className={styles.shot}>
              {/* eslint-disable-next-line @next/next/no-img-element -- static export: plain images, sized to avoid layout shift */}
              <img src={shot.src} alt={shot.alt} width={shot.width} height={shot.height} loading="lazy" decoding="async" />
              <figcaption>{shot.caption}</figcaption>
            </figure>
          ))}
        </section>

        <div className={styles.pair}>
          <section className={styles.section} aria-labelledby="privacy-title">
            <h2 id="privacy-title">What stays yours</h2>
            <ul className={styles.list}>
              {copy.privacy.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </section>
          <section className={styles.section} aria-labelledby="limits-title">
            <h2 id="limits-title">Limits</h2>
            <ul className={styles.list}>
              {copy.limits.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
            <p className={styles.more}>
              <Link href="/limitations">All limitations</Link>
            </p>
          </section>
        </div>

        <section className={styles.cta}>
          <h2>Try {ws.name} now</h2>
          <p>Free to use, within a daily limit, without signing up. The plan is always shown before anything runs.</p>
          <div className={styles.actions}>
            <a href="#try" className={styles.primary}>
              Back to {ws.name}
            </a>
            <Link href={ws.appPath} className={styles.secondary}>
              Open the full app
            </Link>
            <Link href={docsHref(slug)} className={styles.secondary}>
              Read the docs
            </Link>
          </div>
        </section>

        <nav className={styles.neighbours} aria-label="Other workspaces">
          <Link href={`/features/${previous.slug}`}>← {previous.name}</Link>
          <Link href={`/features/${next.slug}`}>{next.name} →</Link>
        </nav>
      </main>
      <SiteFooter />
    </>
  );
}
