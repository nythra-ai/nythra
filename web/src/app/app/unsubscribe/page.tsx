import type { Metadata } from "next";
import { Suspense } from "react";
import { Unsubscribe } from "./Unsubscribe";

export const metadata: Metadata = { title: "Stop watcher emails · Nythra" };

export default function UnsubscribePage() {
  return (
    <Suspense fallback={null}>
      <Unsubscribe />
    </Suspense>
  );
}
