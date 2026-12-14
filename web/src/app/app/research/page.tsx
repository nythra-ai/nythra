import type { Metadata } from "next";
import { Suspense } from "react";
import { ResearchDesk } from "./ResearchDesk";

export const metadata: Metadata = { title: "Research Desk · Nythra" };

export default function ResearchPage() {
  return (
    <Suspense fallback={null}>
      <ResearchDesk />
    </Suspense>
  );
}
