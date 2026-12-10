"use client";

import { useRef, useState } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import styles from "./Markdown.module.css";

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
export function Markdown({ text }: { text: string }) {
  return (
    <div className={styles.markdown}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml components={components}>
        {text}
      </ReactMarkdown>
    </div>
  );
}
