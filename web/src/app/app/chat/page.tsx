import type { Metadata } from "next";
import { Suspense } from "react";
import { Chat } from "./Chat";
import styles from "../app.module.css";

export const metadata: Metadata = {
  title: "Chat — Nythra",
  alternates: { canonical: "/app/chat" },
};

export default function ChatPage() {
  return (
    <Suspense fallback={<p className={styles.muted}>Loading…</p>}>
      <Chat />
    </Suspense>
  );
}
