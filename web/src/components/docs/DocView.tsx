import Link from "next/link";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { DOCS, type DocBlock, type DocPage } from "@/content/docs";
import { docsHref, fromDocs } from "@/lib/site";
import styles from "./docs.module.css";

const href = (doc: DocPage) => docsHref(doc.slug);
const GROUPS: DocPage["group"][] = ["Start", "Workspaces", "Your data"];

function Block({ block }: { block: DocBlock }) {
  if ("p" in block) return <p>{block.p}</p>;
  if ("note" in block) return <p className={styles.note}>{block.note}</p>;
  if ("ol" in block)
    return (
      <ol className={styles.ol}>
        {block.ol.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ol>
    );
  return (
    <ul className={styles.ul}>
      {block.ul.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
}

/** One docs page: the sidebar of all pages, the content, and links to the previous and next page. */
export function DocView({ doc }: { doc: DocPage }) {
  const index = DOCS.indexOf(doc);
  const previous = DOCS[index - 1];
  const next = DOCS[index + 1];
  return (
    <>
      <SiteHeader onDocs />
      <div className={styles.layout}>
        <nav className={styles.sidebar} aria-label="Docs">
          {GROUPS.map((group) => (
            <div key={group} className={styles.group}>
              <p className={styles.groupTitle}>{group}</p>
              <ul>
                {DOCS.filter((item) => item.group === group).map((item) => (
                  <li key={item.slug}>
                    <Link href={href(item)} className={item === doc ? styles.current : styles.link} aria-current={item === doc ? "page" : undefined}>
                      {item.title}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
        <main className={styles.content} data-testid="doc-page" data-slug={doc.slug}>
          <h1 className={styles.title}>{doc.title}</h1>
          <p className={styles.lead}>{doc.description}</p>
          {doc.sections.map((section) => (
            <section key={section.heading} className={styles.section}>
              <h2>{section.heading}</h2>
              {section.blocks.map((block, i) => (
                <Block key={i} block={block} />
              ))}
            </section>
          ))}
          {doc.app && (
            <p className={styles.app}>
              <Link href={fromDocs(doc.app.href)} className={styles.appLink}>
                {doc.app.label}
              </Link>
            </p>
          )}
          <nav className={styles.pager} aria-label="Previous and next">
            {previous ? <Link href={href(previous)}>← {previous.title}</Link> : <span />}
            {next ? <Link href={href(next)}>{next.title} →</Link> : <span />}
          </nav>
        </main>
      </div>
      <SiteFooter onDocs />
    </>
  );
}
