import type { Metadata } from "next";
import { Suspense } from "react";
import { Watchers } from "./Watchers";

export const metadata: Metadata = { title: "Watchers · Nythra" };

export default function WatchersPage() {
  return (
    <Suspense fallback={null}>
      <Watchers />
    </Suspense>
  );
}
