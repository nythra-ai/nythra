"use client";

import { Suspense } from "react";
import { FileLab } from "@/app/app/files/FileLab";
import { Quantum } from "@/app/app/quantum/Quantum";
import { ResearchDesk } from "@/app/app/research/ResearchDesk";
import { Shield } from "@/app/app/shield/Shield";
import { Studio } from "@/app/app/studio/Studio";
import { Trade } from "@/app/app/trade/Trade";
import { Visibility } from "@/app/app/visibility/Visibility";
import { Watchers } from "@/app/app/watchers/Watchers";

/** The workspace itself, working on its own feature page: no trip to the app needed. */
export function FeatureTool({ slug }: { slug: string }) {
  const tool = (() => {
    switch (slug) {
      case "research-desk":
        return <ResearchDesk embedded />;
      case "file-lab":
        return <FileLab embedded />;
      case "watchers":
        return <Watchers embedded />;
      case "shield":
        return <Shield embedded />;
      case "studio":
        return <Studio embedded />;
      case "visibility-check":
        return <Visibility embedded />;
      case "quantum-readiness":
        return <Quantum embedded />;
      case "trade-lab":
        return <Trade embedded />;
      default:
        return null;
    }
  })();
  // Watchers reads ?id= from the address (a static page needs a Suspense boundary for that).
  return <Suspense fallback={null}>{tool}</Suspense>;
}
