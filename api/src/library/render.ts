import { LIBRARY_KINDS } from "@nythra/shared";
import type { LibraryKind } from "@nythra/shared";

/**
 * Server-rendered pages for saved results: the public share page (/s/:token) and the owner's preview.
 * Content may come from the owner's browser, so every value is escaped and only http(s) links are kept.
 */

export type RenderItem = {
  kind: LibraryKind;
  title: string;
  origin: "server" | "browser";
  producedAt: number;
  createdAt: number;
  content: unknown;
  verified: boolean;
};

const esc = (value: unknown) =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
const str = (value: unknown, max = 2000) => (typeof value === "string" ? value.slice(0, max) : typeof value === "number" || typeof value === "boolean" ? String(value) : "");
const arr = (value: unknown, max = 500): unknown[] => (Array.isArray(value) ? value.slice(0, max) : []);
const obj = (value: unknown): Record<string, unknown> => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null);
const safeUrl = (value: unknown) => {
  const text = str(value);
  try {
    const url = new URL(text);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
};
const link = (href: unknown, label: unknown) => {
  const url = safeUrl(href);
  return url ? `<a href="${esc(url)}" rel="nofollow noopener noreferrer" target="_blank">${esc(label || url)}</a>` : esc(label);
};
const date = (ms: number) => new Date(ms).toISOString().replace("T", " ").slice(0, 16) + " UTC";

function research(content: unknown): string {
  const report = obj(content);
  const sources = arr(report.sources, 100).map(obj);
  const sourceById = new Map(sources.map((source) => [num(source.id), source]));
  let html = `<p class="lead">${esc(str(report.summary, 4000))}</p>`;
  html += `<p class="muted">Question: ${esc(str(report.question, 1000))} · ${num(report.verifiedCount) ?? 0} verified, ${num(report.unconfirmedCount) ?? 0} could not be confirmed</p>`;
  for (const section of arr(report.sections, 30).map(obj)) {
    html += `<h2>${esc(str(section.heading, 300))}</h2><ul class="claims">`;
    for (const claim of arr(section.claims, 60).map(obj)) {
      const cites = arr(claim.sources, 10)
        .map((id) => num(id))
        .filter((id): id is number => id !== null)
        .map((id) => (sourceById.has(id) ? `<a href="#source-${id}">[${id}]</a>` : `[${id}]`))
        .join("");
      const evidence = obj(claim.evidence);
      html += `<li><span class="badge ${claim.verified === true ? "ok" : "warn"}">${claim.verified === true ? "Verified" : "Couldn't confirm"}</span> ${esc(str(claim.text, 2000))} ${cites}`;
      if (claim.verified === true && str(evidence.excerpt)) html += `<blockquote>“${esc(str(evidence.excerpt, 1200))}” [${esc(num(evidence.source) ?? "")}]</blockquote>`;
      html += `</li>`;
    }
    html += `</ul>`;
  }
  html += `<h2>Sources</h2><ol class="sources">`;
  for (const source of sources) {
    html += `<li id="source-${esc(num(source.id) ?? "")}" value="${esc(num(source.id) ?? "")}">${link(source.url, str(source.title, 300) || str(source.url))}<span class="muted"> · read ${esc(str(source.accessedAt, 40).slice(0, 10))}${str(source.publishedAt) ? `, published ${esc(str(source.publishedAt, 40).slice(0, 10))}` : ""}</span></li>`;
  }
  return `${html}</ol>`;
}

function findings(report: Record<string, unknown>): string {
  let html = "";
  const list = arr(report.findings, 200).map(obj);
  if (!list.length) html += `<p>No findings.</p>`;
  for (const finding of list) {
    const refs = arr(finding.refs, 10).map(obj);
    html += `<div class="card"><h3><span class="sev sev-${esc(str(finding.severity, 20))}">${esc(str(finding.severity, 20))}</span> ${esc(str(finding.title, 300))}</h3>`;
    html += `<pre>${esc(str(finding.evidence, 3000))}</pre><p>${esc(str(finding.impact, 2000))}</p><p><strong>Fix:</strong> ${esc(str(finding.fix, 2000))}</p>`;
    if (refs.length) html += `<p class="muted">${refs.map((ref) => link(ref.url, str(ref.label, 200) || str(ref.id, 100))).join(" · ")}</p>`;
    html += `</div>`;
  }
  const passed = arr(report.passed, 100).map((item) => str(item, 300)).filter(Boolean);
  if (passed.length) html += `<h3>Checked and fine</h3><ul>${passed.map((item) => `<li>${esc(item)}</li>`).join("")}</ul>`;
  const notes = arr(report.notes, 30).map((item) => str(item, 600)).filter(Boolean);
  if (notes.length) html += `<ul class="muted">${notes.map((item) => `<li>${esc(item)}</li>`).join("")}</ul>`;
  return html;
}

const CHECK_NAMES: Record<string, string> = {
  site: "Site Check",
  dependencies: "Dependency Check",
  secrets: "Secret Leak Check",
  cicd: "CI/CD Check",
  injection: "Prompt Injection Scan",
  visibility: "Visibility Check",
  "quantum-tls": "Post-Quantum TLS Check",
  "quantum-ssh": "Post-Quantum SSH Check",
  "quantum-code": "Crypto Inventory",
  "quantum-wallet": "Wallet Exposure Check",
  "mcp-config": "MCP Config Check",
  "mcp-tools": "Tool & Skill Check",
  "mcp-remote": "Remote MCP Check",
  accessibility: "Accessibility Check",
};

function shield(content: unknown): string {
  const report = obj(content);
  const kind = str(report.kind, 40);
  return `<p class="grade">Grade <strong>${esc(str(report.grade, 2))}</strong> · score ${esc(num(report.score) ?? "")}/100</p><p class="muted">${esc(CHECK_NAMES[kind] ?? kind)} of ${esc(str(report.target, 500))}, ${esc(str(report.checkedAt, 40))}</p>${findings(report)}`;
}

function visibility(content: unknown): string {
  const report = obj(content);
  let html = shield(report);
  const bots = arr(report.aiBots, 40).map(obj);
  if (bots.length) {
    html += `<h2>AI crawlers</h2><table><thead><tr><th>Bot</th><th>Run by</th><th>This page</th></tr></thead><tbody>`;
    for (const bot of bots) html += `<tr><td>${esc(str(bot.token, 60))}</td><td>${esc(str(bot.owner, 60))}</td><td>${bot.allowed === true ? "Allowed" : "Blocked"}</td></tr>`;
    html += `</tbody></table>`;
  }
  const kit = arr(report.fixKit, 10).map(obj);
  if (kit.length) html += `<h2>Fix Kit</h2>${kit.map((file) => `<h3>${esc(str(file.name, 100))}</h3><p class="muted">${esc(str(file.why, 500))}</p><pre>${esc(str(file.content, 20000))}</pre>`).join("")}`;
  const security = obj(report.security);
  if (security.grade) html += `<h2>Security (same visit)</h2>${shield(security)}`;
  return html;
}

function review(content: unknown): string {
  const data = obj(content);
  let html = `<p class="grade"><strong>${esc(num(data.overall) ?? "")}</strong>/100</p><p class="lead">${esc(str(data.summary, 1200))}</p><table><thead><tr><th>Dimension</th><th>Weight</th><th>Score</th><th>Why</th></tr></thead><tbody>`;
  for (const dimension of arr(data.dimensions, 10).map(obj)) html += `<tr><td>${esc(str(dimension.name, 60))}</td><td>${esc(num(dimension.weight) ?? "")}%</td><td>${esc(num(dimension.score) ?? "")}/10</td><td>${esc(str(dimension.reason, 600))}</td></tr>`;
  html += `</tbody></table>`;
  for (const [key, label] of [["keep", "Keep"], ["fix", "Fix"], ["quickWins", "Quick wins"]] as const) {
    const points = arr(data[key], 10).map(obj);
    if (points.length) html += `<h2>${label}</h2><ul>${points.map((point) => `<li>${esc(str(point.point, 400))}${str(point.where) ? ` <span class="muted">· ${esc(str(point.where, 200))}</span>` : ""}${str(point.why) ? `<br><span class="muted">${esc(str(point.why, 400))}</span>` : ""}</li>`).join("")}</ul>`;
  }
  if (str(data.modelLabel)) html += `<p class="muted">Reviewed by ${esc(str(data.modelLabel, 80))}. The overall score is a weighted average computed by code.</p>`;
  return html;
}

function slop(content: unknown): string {
  const data = obj(content);
  const lights = obj(data.lights);
  let html = `<p class="muted">${esc(str(data.target, 500))}</p><p>${[["slop", "AI look"], ["fontSize", "Text size"], ["contrast", "Contrast"]].map(([key, label]) => `<span class="light light-${esc(str(lights[key!], 10))}"></span>${label}: ${esc(str(lights[key!], 10))}`).join(" &nbsp; ")}</p>`;
  const list = arr(data.findings, 300).map(obj);
  html += list.length ? `<ul class="findings">${list.map((finding) => `<li><span class="light light-${esc(str(finding.light, 10))}"></span><strong>${esc(str(finding.title, 120))}</strong> <code>${esc(str(finding.selector, 300))}</code> ${esc(str(finding.detail, 400))}${str(finding.text) ? ` <span class="muted">“${esc(str(finding.text, 120))}”</span>` : ""}</li>`).join("")}</ul>` : `<p>No findings.</p>`;
  const notes = arr(data.notes, 10).map((item) => str(item, 400)).filter(Boolean);
  if (notes.length) html += `<ul class="muted">${notes.map((item) => `<li>${esc(item)}</li>`).join("")}</ul>`;
  return html;
}

function fileAnswer(content: unknown): string {
  const data = obj(content);
  const table = obj(data.table);
  const columns = arr(table.columns, 50).map(obj);
  let html = `<p class="muted">File: ${esc(str(data.fileName, 200))} · question: ${esc(str(data.question, 1000))}</p>`;
  if (num(data.value) !== null) html += `<p class="grade"><strong>${esc(num(data.value)!.toLocaleString("en-US", { maximumFractionDigits: 6 }))}</strong></p>`;
  html += `<pre>${esc(str(data.formula, 2000))}</pre><p class="muted">Computed in the browser from ${esc(num(data.rowsUsed) ?? "")} of ${esc(num(data.rowsTotal) ?? "")} rows.</p>`;
  if (columns.length) {
    html += `<table><thead><tr>${columns.map((column) => `<th>${esc(str(column.name, 100))}</th>`).join("")}</tr></thead><tbody>`;
    for (const row of arr(table.rows, 500)) html += `<tr>${arr(row, 50).map((cell) => `<td>${esc(str(cell, 300))}</td>`).join("")}</tr>`;
    html += `</tbody></table>`;
  }
  return html;
}

const BODY: Record<LibraryKind, (content: unknown) => string> = {
  "research-report": research,
  "shield-report": shield,
  "visibility-report": visibility,
  "design-review": review,
  "slop-check": slop,
  "file-answer": fileAnswer,
};

const STYLE = `@font-face{font-family:Manrope;src:url(/fonts/Manrope-Regular.ttf)}@font-face{font-family:Manrope;font-weight:700;src:url(/fonts/Manrope-Bold.ttf)}
*{box-sizing:border-box}body{margin:0;background:#0B0812;color:#EDE8F5;font:16px/1.6 Manrope,system-ui,sans-serif}main{max-width:860px;margin:0 auto;padding:32px 20px 64px}
a{color:#EDE8F5}header{display:flex;align-items:center;gap:10px;font-weight:700}header img{width:22px;height:28px}h1{font-size:30px;line-height:1.2;margin:28px 0 8px}h2{font-size:21px;margin:30px 0 8px}h3{font-size:17px;margin:18px 0 6px}
.muted{color:#A79FB8;font-size:14px}.lead{font-size:17px}.label{display:inline-block;margin:6px 0;padding:6px 12px;border:1px solid rgba(237,232,245,.2);border-radius:999px;font-size:14px}.label.ok{border-color:#8fdcaa;color:#c9f2d6}.label.bad{border-color:#ff8a8a;color:#ffc4c4}
.card{margin:12px 0;padding:14px 16px;border:1px solid rgba(237,232,245,.12);border-radius:14px;background:#120D1C}pre{white-space:pre-wrap;overflow-wrap:anywhere;padding:10px 12px;border-radius:10px;background:#1E1533;font-size:13px}
table{width:100%;border-collapse:collapse;font-size:14px;display:block;overflow-x:auto}th,td{padding:6px 8px;border-bottom:1px solid rgba(237,232,245,.1);text-align:left;vertical-align:top}
.badge{font-size:12px;padding:2px 8px;border-radius:999px;background:#1E1533}.badge.ok{color:#c9f2d6}.badge.warn{color:#f2cf6b}blockquote{margin:6px 0 0;padding-left:12px;border-left:2px solid rgba(237,232,245,.2);color:#A79FB8;font-size:14px}
.claims li,.findings li,.sources li{margin:8px 0}.grade{font-size:20px}.grade strong{font-size:40px}.sev{font-size:12px;text-transform:capitalize;padding:2px 8px;border-radius:999px;background:#1E1533}
.light{display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:6px}.light-red{background:#ff8a8a}.light-yellow{background:#f2cf6b}.light-green{background:#8fdcaa}code{font-size:13px;overflow-wrap:anywhere}footer{margin-top:40px;color:#A79FB8;font-size:14px}`;

/** A whole HTML page for a saved result. `preview` adds a line for the owner. */
export function renderItemPage(item: RenderItem, options: { preview?: boolean; origin?: string; pageUrl?: string } = {}): string {
  const label = item.verified
    ? `<span class="label ok" data-testid="verified-label">Unedited · verified</span>`
    : `<span class="label bad" data-testid="unverified-label">Not verified: this content changed after it was saved</span>`;
  const made =
    item.origin === "server"
      ? `Produced by Nythra's server on ${date(item.producedAt)}`
      : `Computed in the owner's browser; saved on ${date(item.createdAt)}`;
  const explain = item.verified
    ? item.origin === "server"
      ? "Nythra signed this result when it produced it and checked the signature again just now: it is exactly what Nythra made."
      : "Nythra signed this result when it was saved and checked the signature again just now: it has not changed since it was saved."
    : "The stored content no longer matches the signature Nythra made when it was saved.";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><meta name="referrer" content="no-referrer"><title>${esc(item.title)} · Nythra</title><style>${STYLE}</style></head>
<body><main><header><img src="/brand/nythra-mark.svg" alt="">Nythra</header>
${options.preview ? `<p class="muted">Preview of your saved result. This is how it looks to anyone with its share link.</p>` : ""}
<h1>${esc(item.title)}</h1><p class="muted">${esc(LIBRARY_KINDS[item.kind].label)} · ${esc(made)}</p>${label}<p class="muted">${esc(explain)}</p>
<article data-testid="shared-content">${BODY[item.kind](item.content)}</article>
<footer>Shared from <a href="${esc(options.origin ?? "")}/">Nythra</a>, an AI agent that does the work. The person who shared this can turn the link off at any time.${options.pageUrl ? ` <a href="${esc(options.origin ?? "")}/report?kind=shared-link&amp;url=${esc(encodeURIComponent(options.pageUrl))}" data-testid="report-page">Report this page</a>` : ""}</footer></main></body></html>`;
}

/** A plain page for links that do not (or no longer) exist. */
export function notFoundPage(): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex,nofollow"><title>Link not found · Nythra</title><style>${STYLE}</style></head><body><main><header><img src="/brand/nythra-mark.svg" alt="">Nythra</header><h1>This link does not work</h1><p>It may have been turned off by the person who shared it, or it was mistyped.</p></main></body></html>`;
}

export const PAGE_HEADERS: Record<string, string> = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "no-store, no-transform",
  "X-Robots-Tag": "noindex, nofollow",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; font-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'",
};
