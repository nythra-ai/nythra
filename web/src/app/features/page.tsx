import type { Metadata } from "next";
import { shareMeta } from "@/lib/meta";
import Link from "next/link";
import { WORKSPACES } from "@/components/scene/stage";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { featureBySlug } from "@/content/features";
import styles from "./features.module.css";

export const metadata: Metadata = {
  title: "Workspaces · Nythra",
  description: "Nythra's eight workspaces: Research Desk, File Lab, Watchers, Shield, Studio, Visibility Check, Quantum Readiness and Trade Lab.",
  alternates: { canonical: "/features" },
  ...shareMeta("Workspaces · Nythra", "Nythra's eight workspaces: Research Desk, File Lab, Watchers, Shield, Studio, Visibility Check, Quantum Readiness and Trade Lab.", "/features"),
};

export default function FeaturesIndex() {
  return (
    <>
      <SiteHeader />
      <main className={styles.main}>
        <h1 className={styles.title}>Eight workspaces</h1>
        <p className={styles.intro}>Each one does a real piece of work end to end, and shows you its plan before it runs.</p>
        <ul className={styles.grid}>
          {WORKSPACES.map((ws, i) => (
            <li key={ws.slug}>
              <Link href={`/features/${ws.slug}`} className={styles.tile}>
                <span className={styles.staticCount}>{String(i + 1).padStart(2, "0")}</span>
                <span className={styles.tileName}>{ws.name}</span>
                <span className={styles.tileLine}>{featureBySlug(ws.slug)?.headline}</span>
              </Link>
            </li>
          ))}
        </ul>
      </main>
      <SiteFooter />
    </>
  );
}
