"use client";

import { useMemo, useRef, useState } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { splitCitations } from "@nythra/shared";
import styles from "./Markdown.module.css";

/** The hast nodes this file creates or walks (kept loose: only these fields are used). */
type HastNode = {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
};

/**
 * Turns "[Page 14]" in text into <cite> elements, outside links and code. Raw HTML from the model is
 * dropped earlier (skipHtml), so every <cite> on the page comes from here.
 */
function rehypeCitations(labels: string[]) {
  const walk = (node: HastNode) => {
    if (!node.children || node.tagName === "a" || node.tagName === "code" || node.tagName === "pre") return;
    const next: HastNode[] = [];
    for (const child of node.children) {
      if (child.type !== "text" || !child.value?.includes("[")) {
        walk(child);
        next.push(child);
        continue;
      }
      for (const piece of splitCitations(child.value, labels)) {
        next.push(
          piece.kind === "text"
            ? { type: "text", value: piece.text }
            : {
                type: "element",
                tagName: "cite",
                properties: { dataLabel: piece.label, dataKnown: piece.known ? "yes" : "no" },
                children: [{ type: "text", value: piece.label }],
              },
        );
      }
    }
    node.children = next;
  };
  return () => (tree: HastNode) => walk(tree);
}

function CodeBlock({ children }: { children?: React.ReactNode }) {
  const ref = useRef<HTMLPreElement>(null);
  const [copied, setCopied] = useState(false);
  async function copy() {
    await navigator.clipboard.writeText(ref.current?.textContent ?? "");
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }
  return (
    <div className={styles.codeBlock}>
      <button type="button" className={styles.codeCopy} onClick={copy}>
        {copied ? "Copied" : "Copy code"}
      </button>
      <pre ref={ref}>{children}</pre>
    </div>
  );
}

const SAFE_URL = /^(https?:|mailto:)/i;

const components: Components = {
  pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
  a: ({ href, children }) =>
    href && SAFE_URL.test(href) ? (
      <a href={href} target="_blank" rel="noopener noreferrer nofollow ugc">
        {children}
      </a>
    ) : (
      <span>{children}</span>
    ),
  // Images from a model answer are never loaded (no tracking pixels); they become plain links.
  img: ({ src, alt }) =>
    typeof src === "string" && SAFE_URL.test(src) ? (
      <a href={src} target="_blank" rel="noopener noreferrer nofollow ugc">
        {alt ? `Image: ${alt}` : "Image link"}
      </a>
    ) : (
      <span>{alt ?? ""}</span>
    ),
};

/**
 * Renders model output as Markdown. Raw HTML in the text is dropped, never executed;
 * links open safely; only http(s) and mailto links survive.
 */
export function Markdown({
  text,
  citations,
  onCite,
}: {
  text: string;
  /** Labels of the parts attached to the question ("Page 14"); citations of them become buttons. */
  citations?: string[];
  onCite?: (label: string) => void;
}) {
  const labels = useMemo(() => citations ?? [], [citations]);
  const plugins = useMemo(() => (labels.length ? [rehypeCitations(labels)] : []), [labels]);
  const all: Components = useMemo(
    () => ({
      ...components,
      cite: (props) => {
        const label = String((props as Record<string, unknown>)["data-label"] ?? "");
        return (props as Record<string, unknown>)["data-known"] === "yes" ? (
          <button type="button" className={styles.cite} data-testid="cite" onClick={() => onCite?.(label)}>
            {label}
          </button>
        ) : (
          <span className={styles.citeMissing} data-testid="cite-missing" title="This place was not among the parts sent with the question.">
            {label} · not in the attached parts
          </span>
        );
      },
    }),
    [onCite],
  );
  return (
    <div className={styles.markdown}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={plugins} skipHtml components={all}>
        {text}
      </ReactMarkdown>
    </div>
  );
}
