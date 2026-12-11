import type { Finding, Speed, SpeedMetric } from "@nythra/shared";
import { REFS } from "@nythra/shared";
import { withDeadline } from "../lib/deadline";

/**
 * Speed from Google: a Lighthouse lab run (PageSpeed Insights API) and real-user data (Chrome UX
 * Report API) when Google has it. Both need the GOOGLE_API_KEY secret; without it Speed says so.
 */

type Rating = SpeedMetric["rating"];
const rate = (value: number, good: number, poor: number): Rating => (value <= good ? "good" : value <= poor ? "needs-improvement" : "poor");

/** Real-user metrics at the 75th percentile, with Google's thresholds. */
export function fieldMetrics(record: { metrics?: Record<string, { percentiles?: { p75?: number | string } }> }): SpeedMetric[] {
  const metrics = record.metrics ?? {};
  const out: SpeedMetric[] = [];
  const p75 = (name: string) => {
    const value = metrics[name]?.percentiles?.p75;
    return value === undefined ? null : Number(value);
  };
  const lcp = p75("largest_contentful_paint");
  if (lcp !== null) out.push({ name: "Largest Contentful Paint (p75)", value: `${(lcp / 1000).toFixed(1)} s`, rating: rate(lcp, 2500, 4000) });
  const inp = p75("interaction_to_next_paint");
  if (inp !== null) out.push({ name: "Interaction to Next Paint (p75)", value: `${Math.round(inp)} ms`, rating: rate(inp, 200, 500) });
  const cls = p75("cumulative_layout_shift");
  if (cls !== null) out.push({ name: "Cumulative Layout Shift (p75)", value: cls.toFixed(2), rating: rate(cls, 0.1, 0.25) });
  return out;
}

const LAB: [string, string][] = [
  ["largest-contentful-paint", "Largest Contentful Paint"],
  ["first-contentful-paint", "First Contentful Paint"],
  ["total-blocking-time", "Total Blocking Time"],
  ["cumulative-layout-shift", "Cumulative Layout Shift"],
  ["speed-index", "Speed Index"],
];

async function crux(key: string, body: Record<string, string>) {
  const response = await withDeadline(
    (signal) => fetch(`https://chromeuxreport.googleapis.com/v1/records:queryRecord?key=${encodeURIComponent(key)}`, { method: "POST", signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    15_000,
  );
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`CrUX answered ${response.status}`);
  return ((await response.json()) as { record?: { metrics?: Record<string, { percentiles?: { p75?: number | string } }> } }).record ?? null;
}

export async function speedOf(url: string, key: string | null): Promise<Speed> {
  if (!key) return { available: false, reason: "Speed needs a Google API key, which is not set up on this Nythra yet." };
  let performanceScore: number | null;
  const lab: SpeedMetric[] = [];
  try {
    const response = await withDeadline(
      (signal) => fetch(`https://www.googleapis.com/pagespeedonline/v5/runPagespeed?url=${encodeURIComponent(url)}&strategy=mobile&category=performance&key=${encodeURIComponent(key)}`, { signal }),
      90_000,
    );
    if (!response.ok) {
      const message = ((await response.json().catch(() => ({}))) as { error?: { message?: string } }).error?.message ?? `HTTP ${response.status}`;
      return { available: false, reason: `PageSpeed Insights could not test the page: ${message.slice(0, 200)}` };
    }
    const body = (await response.json()) as { lighthouseResult?: { categories?: { performance?: { score?: number } }; audits?: Record<string, { displayValue?: string; score?: number | null }> } };
    const score = body.lighthouseResult?.categories?.performance?.score;
    performanceScore = typeof score === "number" ? Math.round(score * 100) : null;
    for (const [id, name] of LAB) {
      const audit = body.lighthouseResult?.audits?.[id];
      if (!audit?.displayValue) continue;
      const s = audit.score;
      lab.push({ name, value: audit.displayValue, rating: typeof s === "number" ? (s >= 0.9 ? "good" : s >= 0.5 ? "needs-improvement" : "poor") : null });
    }
  } catch {
    return { available: false, reason: "PageSpeed Insights did not answer in time. Try again later." };
  }
  // Real-user data: this page first, then the whole site.
  let field: { scope: "page" | "origin"; metrics: SpeedMetric[] } | null = null;
  let fieldNote: string | null = null;
  try {
    const page = await crux(key, { url });
    if (page) field = { scope: "page", metrics: fieldMetrics(page) };
    else {
      const origin = await crux(key, { origin: new URL(url).origin });
      if (origin) field = { scope: "origin", metrics: fieldMetrics(origin) };
      else fieldNote = "The Chrome UX Report has no real-user data for this page or site (it needs enough Chrome visitors). Only the lab test is shown.";
    }
  } catch {
    fieldNote = "Real-user data (Chrome UX Report) could not be read this time. Only the lab test is shown.";
  }
  return { available: true, strategy: "mobile", performanceScore, lab, field, fieldNote };
}

export function speedFindings(speed: Speed): Finding[] {
  if (!speed.available) return [];
  const findings: Finding[] = [];
  if (speed.performanceScore !== null && speed.performanceScore < 90) {
    findings.push({
      id: "speed-score",
      title: `Mobile performance score ${speed.performanceScore}/100`,
      severity: speed.performanceScore < 50 ? "high" : "medium",
      evidence: speed.lab.map((metric) => `${metric.name}: ${metric.value}`).join(" · "),
      impact: "Slow pages lose visitors, and page experience is one of Google's ranking signals.",
      fix: "Open the PageSpeed Insights report for this address to see which images, scripts or fonts slow it down.",
      refs: [REFS.webVitals],
    });
  }
  for (const metric of speed.field?.metrics ?? []) {
    if (metric.rating === "poor") {
      findings.push({ id: `field-${metric.name}`, title: `Real visitors see a poor ${metric.name.replace(" (p75)", "")}`, severity: "medium", evidence: `${metric.name}: ${metric.value} (Chrome UX Report, ${speed.field!.scope === "page" ? "this page" : "whole site"})`, impact: "This is what real visitors experience, and what Google uses for page experience.", fix: "See web.dev's guide for this metric.", refs: [REFS.webVitals] });
    }
  }
  return findings;
}
