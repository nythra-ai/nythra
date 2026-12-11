import type { Metadata } from "next";
import { ResearchDesk } from "./ResearchDesk";

export const metadata: Metadata = { title: "Research Desk · Nythra" };

export default function ResearchPage() {
  return <ResearchDesk />;
}
