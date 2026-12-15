import type { Metadata } from "next";
import { shareMeta } from "@/lib/meta";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { StatusBoard } from "./StatusBoard";
import styles from "../public.module.css";

export const metadata: Metadata = {
  title: "Status · Nythra",
  description: "The live state of Nythra: the API, Pause, low-power mode, each workspace, and recent incidents.",
  alternates: { canonical: "/status" },
  ...shareMeta("Status · Nythra", "The live state of Nythra: the API, Pause, low-power mode, each workspace, and recent incidents.", "/status"),
};

export default function StatusPage() {
  return (
    <>
      <SiteHeader />
      <main className={styles.page}>
        <h1 className={styles.title}>Status</h1>
        <p className={styles.lead}>Read live from the system each time you open this page: nothing here is written by hand.</p>
        <noscript>
          <p className={styles.lead}>
            This page reads the live state with JavaScript. Without it, the raw data is at <a href="/api/status/public">/api/status/public</a>.
          </p>
        </noscript>
        <StatusBoard />
      </main>
      <SiteFooter />
    </>
  );
}
