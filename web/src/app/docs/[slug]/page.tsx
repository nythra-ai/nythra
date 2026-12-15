import type { Metadata } from "next";
import { shareMeta } from "@/lib/meta";
import { notFound } from "next/navigation";
import { DocView } from "@/components/docs/DocView";
import { DOCS, docBySlug } from "@/content/docs";
import { docsUrl } from "@/lib/site";

export const dynamicParams = false;

export function generateStaticParams() {
  return DOCS.filter((doc) => doc.slug).map((doc) => ({ slug: doc.slug }));
}

export async function generateMetadata({ params }: PageProps<"/docs/[slug]">): Promise<Metadata> {
  const doc = docBySlug((await params).slug);
  if (!doc) return {};
  return {
    title: `${doc.title} · Nythra docs`,
    description: doc.description,
    alternates: { canonical: docsUrl(doc.slug) },
    ...shareMeta(`${doc.title} · Nythra docs`, doc.description, docsUrl(doc.slug)),
  };
}

export default async function DocPage({ params }: PageProps<"/docs/[slug]">) {
  const doc = docBySlug((await params).slug);
  if (!doc) notFound();
  return <DocView doc={doc} />;
}
