"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { DesignReview, MeResponse, Seal, ShieldReport, SlopCheckContent } from "@nythra/shared";
import { SaveToLibrary } from "@/components/SaveToLibrary";
import { apiGet, apiSend } from "@/lib/api";
import { openChatWithContext } from "@/lib/chat-context";
import { refreshStatus } from "@/lib/status";
import { accessibilityReport } from "@/lib/studio/a11y";
import { analyzeDocument, prepareHtml } from "@/lib/studio/slop";
import type { Light, SlopResult } from "@/lib/studio/slop";
import { SLOP_RULES } from "@/lib/studio/slop-rules";
import { prepareScreenshot } from "@/lib/studio/image";
import shield from "../shield/shield.module.css";
import { ReportView } from "../shield/ReportView";
import { Radar } from "./Radar";
import styles from "./studio.module.css";

type Tab = "review" | "slop" | "a11y";

export function Studio({ embedded = false }: { embedded?: boolean } = {}) {
  const [tab, setTab] = useState<Tab>("review");
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  useEffect(() => {
    apiGet<MeResponse>("/me").then((result) => setSignedIn(result.ok ? Boolean(result.data.user) : false));
  }, []);
  return (
    <div className={shield.page}>
      {!embedded && (
        <>
          <h1 className={shield.title}>Studio</h1>
        <p className={shield.lead}>
          A second pair of eyes on what you design. Design Review scores a screenshot on six dimensions, with the concept weighing most.
          Slop Check looks for the generic &ldquo;made by AI&rdquo; look and for text that is too small or too faint, and Accessibility Check
          for what keeps people using screen readers, keyboards or zoom out, both without AI.
        </p>
        </>
      )}
      <div className={shield.tabs} role="tablist">
        {(
          [
            ["review", "Design Review"],
            ["slop", "Slop Check"],
            ["a11y", "Accessibility"],
          ] as [Tab, string][]
        ).map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? shield.tabActive : shield.tab} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>
      {tab === "review" ? <Review signedIn={signedIn} /> : tab === "slop" ? <Slop key="slop" check="slop" /> : <Slop key="a11y" check="a11y" />}
    </div>
  );
}

function Review({ signedIn }: { signedIn: boolean | null }) {
  const router = useRouter();
  const [image, setImage] = useState<{ dataUrl: string; name: string; width: number; height: number; resized: boolean } | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [review, setReview] = useState<DesignReview | null>(null);
  const [seal, setSeal] = useState<Seal | null>(null);

  async function pick(file: File | undefined) {
    setError(null);
    setReview(null);
    setImage(null);
    if (!file) return;
    const prepared = await prepareScreenshot(file);
    if ("error" in prepared) setError(prepared.error);
    else setImage({ ...prepared, name: file.name });
  }

  async function run(event: React.FormEvent) {
    event.preventDefault();
    if (!image) return;
    setBusy(true);
    setError(null);
    setReview(null);
    const result = await apiSend<{ review: DesignReview; seal: Seal }>("POST", "/studio/review", { image: image.dataUrl, note });
    setBusy(false);
    void refreshStatus();
    if (result.ok) {
      setReview(result.data.review);
      setSeal(result.data.seal);
    }
    else setError(result.error);
  }

  const ask = (current: DesignReview) =>
    openChatWithContext(
      {
        workspace: "studio",
        context: {
          title: `Design Review${image ? `: ${image.name}` : ""}`,
          items: [
            { label: "Overall", body: `${current.overall}/100. ${current.summary}` },
            { label: "Scores", body: current.dimensions.map((d) => `${d.name} ${d.score}/10: ${d.reason}`).join("\n") },
            { label: "Fix", body: current.fix.map((item) => `${item.point} (${item.where})${item.why ? ` — ${item.why}` : ""}`).join("\n") || "None" },
            { label: "Quick wins", body: current.quickWins.map((item) => `${item.point} (${item.where})`).join("\n") || "None" },
          ],
        },
        prompt: "How do I fix the most important problems in this design review? Be specific.",
      },
      router.push,
    );

  return (
    <>
      <form className={shield.panel} onSubmit={run}>
        <label className={shield.label} htmlFor="review-file">
          Screenshot (PNG or JPEG)
        </label>
        <input id="review-file" type="file" accept="image/png,image/jpeg" className={shield.input} onChange={(event) => pick(event.target.files?.[0])} />
        {image && (
          <div className={styles.preview}>
            {/* eslint-disable-next-line @next/next/no-img-element -- a local data URL, not a remote image */}
            <img src={image.dataUrl} alt={`Your screenshot ${image.name}`} />
            <p className={shield.note} data-testid="review-image-info">
              {image.width}×{image.height}px{image.resized ? " (scaled down in your browser before sending)" : ""}
            </p>
          </div>
        )}
        <label className={shield.label} htmlFor="review-note">
          What is it for? (optional)
        </label>
        <input id="review-note" className={shield.input} value={note} maxLength={300} placeholder="A landing page for a note-taking app, aimed at students" onChange={(event) => setNote(event.target.value)} />
        <button type="submit" className={shield.primaryButton} disabled={busy || !image || signedIn === null}>
          {busy ? "Reviewing… (about 20 seconds)" : "Review the design"}
        </button>
        <p className={shield.note}>
          The screenshot is sent to an AI model for this review and is not stored. The overall score is computed by code from the six scores:
          concept 30%, hierarchy 20%, typography 15%, color 15%, usability 10%, craft and originality 10%. Uses 1 of today&apos;s reviews.
        </p>
        {error && (
          <p className={shield.error} role="alert">
            {error}
          </p>
        )}
      </form>
      {review && (
        <section className={shield.report} aria-label="Design Review" data-testid="review">
          <div className={styles.reviewHead}>
            <div>
              <p className={styles.overall} data-testid="review-overall">
                {review.overall}
                <span>/100</span>
              </p>
              <p className={shield.note}>Reviewed by {review.modelLabel}</p>
            </div>
            <p className={styles.summary}>{review.summary}</p>
          </div>
          <div className={styles.scores}>
            <Radar dimensions={review.dimensions} />
            <ul className={styles.dimensions}>
              {review.dimensions.map((dimension) => (
                <li key={dimension.id} data-testid="review-dimension" data-id={dimension.id} data-score={dimension.score}>
                  <div className={styles.dimensionHead}>
                    <strong>{dimension.name}</strong>
                    <span>
                      {dimension.score}/10 · weight {dimension.weight}%
                    </span>
                  </div>
                  <p className={shield.note}>{dimension.reason}</p>
                </li>
              ))}
            </ul>
          </div>
          <Points title="Keep" items={review.keep} testId="review-keep" />
          <Points title="Fix" items={review.fix} testId="review-fix" />
          <Points title="Quick wins" items={review.quickWins} testId="review-quick" />
          {review.uncertain.length > 0 && (
            <>
              <h3 className={shield.sub}>What a screenshot can&apos;t show</h3>
              <ul className={styles.points}>
                {review.uncertain.map((item, index) => (
                  <li key={index}>{item}</li>
                ))}
              </ul>
            </>
          )}
          <div className={shield.actions}>
            <button type="button" className={shield.button} onClick={() => ask(review)}>
              Ask Nythra how to fix this
            </button>
          </div>
          {seal && <SaveToLibrary request={() => ({ kind: "design-review", title: `Design Review: ${image?.name ?? "screenshot"}`, content: review, seal })} />}
        </section>
      )}
    </>
  );
}

function Points({ title, items, testId }: { title: string; items: DesignReview["fix"]; testId: string }) {
  if (!items.length) return null;
  return (
    <>
      <h3 className={shield.sub}>{title}</h3>
      <ul className={styles.points} data-testid={testId}>
        {items.map((item, index) => (
          <li key={index}>
            {item.point}
            {item.where && <span className={styles.where}> · {item.where}</span>}
            {item.why && <p className={shield.note}>{item.why}</p>}
          </li>
        ))}
      </ul>
    </>
  );
}

/** What a saved Slop Check keeps: the page, the lights and every finding with its rule's title. */
function slopContent(target: string, result: SlopResult): SlopCheckContent {
  return {
    target,
    lights: result.lights,
    findings: result.findings.map((finding) => ({ ...finding, title: SLOP_RULES[finding.rule]?.title ?? finding.rule })),
    notes: result.notes,
    checked: result.checked,
  };
}

const LIGHT_LABEL: Record<Light, string> = { red: "Red", yellow: "Yellow", green: "Green" };

/** Slop Check, or Accessibility Check on the same sandboxed copy of a page. */
function Slop({ check }: { check: "slop" | "a11y" }) {
  const router = useRouter();
  const [a11y, setA11y] = useState<ShieldReport | null>(null);
  const [mode, setMode] = useState<"url" | "html">("url");
  const [url, setUrl] = useState("");
  const [html, setHtml] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [doc, setDoc] = useState<{ html: string; target: string } | null>(null);
  const [result, setResult] = useState<SlopResult | null>(null);
  const frame = useRef<HTMLIFrameElement>(null);

  async function run(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setResult(null);
    setA11y(null);
    setDoc(null);
    if (mode === "html") {
      if (!html.trim()) return;
      setBusy(true);
      setDoc({ html: prepareHtml(html, null), target: "Pasted HTML" });
      return;
    }
    setBusy(true);
    const fetched = await apiSend<{ html: string; finalUrl: string }>("POST", "/studio/fetch", { url });
    if (!fetched.ok) {
      setBusy(false);
      setError(fetched.error);
      return;
    }
    setDoc({ html: prepareHtml(fetched.data.html, fetched.data.finalUrl), target: fetched.data.finalUrl });
  }

  async function analyze() {
    const element = frame.current;
    const inner = element?.contentDocument;
    if (!element || !inner?.body) return;
    // Give web fonts and stylesheets from the page a moment, then read the computed styles.
    await Promise.race([inner.fonts?.ready, new Promise((resolve) => setTimeout(resolve, 3000))]);
    await new Promise((resolve) => setTimeout(resolve, 300));
    try {
      if (check === "a11y") setA11y(accessibilityReport(inner, doc?.target ?? "the page"));
      else setResult(analyzeDocument(inner));
    } catch {
      setError("Nythra could not read this page's layout.");
    }
    setBusy(false);
  }

  const ask = (current: SlopResult) =>
    openChatWithContext(
      {
        workspace: "studio",
        context: {
          title: `Slop Check: ${doc?.target ?? ""}`,
          items: current.findings.slice(0, 30).map((finding) => ({ label: SLOP_RULES[finding.rule]?.title ?? finding.rule, body: `${finding.selector}: ${finding.detail}${finding.text ? ` — “${finding.text}”` : ""}` })),
        },
        prompt: "How do I fix these Slop Check findings? Give me concrete CSS changes.",
      },
      router.push,
    );

  const byRule = result ? Object.keys(SLOP_RULES).map((rule) => [rule, result.findings.filter((finding) => finding.rule === rule)] as const).filter(([, list]) => list.length) : [];

  return (
    <>
      <form className={shield.panel} onSubmit={run}>
        <div className={styles.modes}>
          <label className={shield.radio}>
            <input type="radio" name={`${check}-mode`} checked={mode === "url"} onChange={() => setMode("url")} /> A page address
          </label>
          <label className={shield.radio}>
            <input type="radio" name={`${check}-mode`} checked={mode === "html"} onChange={() => setMode("html")} /> Paste HTML
          </label>
        </div>
        {mode === "url" ? (
          <>
            <label className={shield.label} htmlFor={`${check}-url`}>
              Page address
            </label>
            <input id={`${check}-url`} className={shield.input} value={url} placeholder="https://example.com" onChange={(event) => setUrl(event.target.value)} />
          </>
        ) : (
          <>
            <label className={shield.label} htmlFor={`${check}-html`}>
              HTML (with its CSS inline or in a style tag)
            </label>
            <textarea id={`${check}-html`} className={shield.textarea} rows={10} value={html} onChange={(event) => setHtml(event.target.value)} />
          </>
        )}
        <button type="submit" className={shield.primaryButton} disabled={busy || (mode === "url" ? !url.trim() : !html.trim())}>
          {busy ? "Checking…" : check === "a11y" ? "Run Accessibility Check" : "Run Slop Check"}
        </button>
        <p className={shield.note}>
          No AI and no daily allowance. The page is shown below in a sandbox with its scripts removed, and the check reads the styles your
          browser computes. Nythra fetches a page address once as a polite crawler (robots.txt is respected); its images and stylesheets
          then load in your browser.
        </p>
        {error && (
          <p className={shield.error} role="alert">
            {error}
          </p>
        )}
      </form>
      {doc && (
        <div className={styles.frameWrap}>
          <iframe ref={frame} title="The checked page (scripts off)" sandbox="allow-same-origin" srcDoc={doc.html} className={styles.frame} onLoad={analyze} data-testid={check === "a11y" ? "a11y-frame" : "slop-frame"} />
        </div>
      )}
      {a11y && <ReportView report={a11y} />}
      {result && (
        <section className={shield.report} aria-label="Slop Check" data-testid="slop-result">
          <h2 className={shield.reportTitle}>Slop Check</h2>
          <p className={shield.note}>
            {doc?.target} · {result.checked.textElements} text elements checked at {result.checked.viewport}px wide
          </p>
          <ul className={styles.lights}>
            {(
              [
                ["slop", "AI look"],
                ["fontSize", "Text size"],
                ["contrast", "Contrast"],
              ] as const
            ).map(([key, label]) => (
              <li key={key} data-testid={`light-${key}`} data-light={result.lights[key]}>
                <span className={styles[`light_${result.lights[key]}`]} aria-hidden="true" />
                {label}: {LIGHT_LABEL[result.lights[key]]}
              </li>
            ))}
          </ul>
          {byRule.length === 0 && <p data-testid="slop-clean">No findings. Nothing generic and nothing hard to read was found.</p>}
          {byRule.map(([rule, list]) => (
            <div key={rule} className={shield.finding} data-testid="slop-rule" data-rule={rule}>
              <h3 className={shield.findingTitle}>
                {SLOP_RULES[rule]!.title} ({list.length})
              </h3>
              <p className={shield.note}>{SLOP_RULES[rule]!.why}</p>
              <ul className={styles.slopList}>
                {list.map((finding, index) => (
                  <li key={index} data-testid="slop-finding" data-light={finding.light} data-detail={finding.detail}>
                    <span className={styles[`light_${finding.light}`]} aria-hidden="true" />
                    <code>{finding.selector}</code> {finding.detail}
                    {finding.text && <span className={styles.where}> · “{finding.text}”</span>}
                  </li>
                ))}
              </ul>
              <p className={shield.note}>Fix: {SLOP_RULES[rule]!.fix}</p>
            </div>
          ))}
          {result.notes.map((note) => (
            <p key={note} className={shield.note}>
              {note}
            </p>
          ))}
          {result.findings.length > 0 && (
            <div className={shield.actions}>
              <button type="button" className={shield.button} onClick={() => ask(result)}>
                Ask Nythra how to fix this
              </button>
            </div>
          )}
          <SaveToLibrary request={() => ({ kind: "slop-check", title: `Slop Check: ${doc?.target ?? "page"}`, content: slopContent(doc?.target ?? "", result) })} />
        </section>
      )}
    </>
  );
}
