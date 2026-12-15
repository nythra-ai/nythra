import type { Metadata } from "next";
import { DocView } from "@/components/docs/DocView";
import { docBySlug } from "@/content/docs";
import { docsUrl } from "@/lib/site";

export const metadata: Metadata = {
  title: "Docs · Nythra",
  description: "How to use Nythra: getting started, chat, plans and tasks, each workspace, the Library and your data.",
  alternates: { canonical: docsUrl() },
};

export default function DocsHome() {
  return <DocView doc={docBySlug("")!} />;
}
