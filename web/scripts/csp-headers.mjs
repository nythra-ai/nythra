// Writes out/_headers after `next build`: security headers for every static page, and a
// Content-Security-Policy per page that allows its own inline scripts by SHA-256 hash only
// (no 'unsafe-inline' for scripts). Workers Static Assets read this file; it is not served.
// Limits (Cloudflare docs): 100 rules, 2,000 characters per line.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

const OUT = path.resolve(import.meta.dirname, "../out");

// Shield looks these up from the browser: OSV/npm/GitHub (dependencies, CI/CD) and public chain data (Wallet Exposure Check).
const BROWSER_APIS = [
  "https://api.osv.dev",
  "https://registry.npmjs.org",
  "https://api.npmjs.org",
  "https://api.github.com",
  "https://mempool.space",
  "https://blockstream.info",
  "https://ethereum-rpc.publicnode.com",
];
const TURNSTILE = "https://challenges.cloudflare.com";

/** Extra sources a page needs beyond the strict base policy. */
const EXTRA = {
  // Slop Check renders other sites' pages (scripts removed) in a srcdoc frame, which inherits this policy.
  "/app/studio": { style: ["https:", "http:"], img: ["https:", "http:"], font: ["https:", "http:"] },
  "/features/studio": { style: ["https:", "http:"], img: ["https:", "http:"], font: ["https:", "http:"] },
  // PDF.js may use WebAssembly for some image formats.
  "/app/files": { script: ["'wasm-unsafe-eval'"] },
  "/features/file-lab": { script: ["'wasm-unsafe-eval'"] },
  // Trade Lab reads House reports with PDF.js, and asks Twelve Data directly when a visitor adds their own key.
  "/app/trade": { script: ["'wasm-unsafe-eval'"], connect: ["https://api.twelvedata.com"] },
  "/features/trade-lab": { script: ["'wasm-unsafe-eval'"], connect: ["https://api.twelvedata.com"] },
};

function htmlFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return name === "_next" ? [] : htmlFiles(full);
    return name.endsWith(".html") ? [full] : [];
  });
}

function inlineHashes(html) {
  const hashes = new Set();
  for (const match of html.matchAll(/<script(\s[^>]*)?>([\s\S]*?)<\/script>/gi)) {
    const attrs = match[1] ?? "";
    if (/\ssrc=/i.test(attrs) || /type=["']?application\/(ld\+)?json/i.test(attrs) || !match[2]) continue;
    hashes.add(`'sha256-${createHash("sha256").update(match[2], "utf8").digest("base64")}'`);
  }
  return [...hashes];
}

function policy(route, hashes) {
  const extra = EXTRA[route] ?? {};
  const list = (base, more = []) => [...base, ...more].join(" ");
  return [
    "default-src 'self'",
    `script-src ${list(["'self'", ...hashes, TURNSTILE], extra.script)}`,
    `style-src ${list(["'self'", "'unsafe-inline'"], extra.style)}`,
    `img-src ${list(["'self'", "data:", "blob:"], extra.img)}`,
    `font-src ${list(["'self'", "data:"], extra.font)}`,
    `connect-src ${list(["'self'", ...BROWSER_APIS], extra.connect)}`,
    `frame-src 'self' ${TURNSTILE}`,
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

const COMMON = [
  "Strict-Transport-Security: max-age=31536000; includeSubDomains",
  "X-Content-Type-Options: nosniff",
  "Referrer-Policy: strict-origin-when-cross-origin",
  "Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  "X-Frame-Options: DENY",
  "Cross-Origin-Opener-Policy: same-origin",
  // no-transform: Cloudflare must not change the pages on the way out. On a custom domain it otherwise
  // inserts its analytics beacon, a third-party script the CSP blocks and the Privacy page does not list.
  "! Cache-Control",
  "Cache-Control: public, max-age=0, must-revalidate, no-transform",
];

const pages = htmlFiles(OUT).map((file) => {
  const rel = path.relative(OUT, file).replace(/\\/g, "/").replace(/\.html$/, "");
  const route = rel === "index" ? "/" : `/${rel}`;
  return { route, csp: policy(route, inlineHashes(readFileSync(file, "utf8"))) };
});

// Each page gets exactly one policy: a header set by two matching rules is sent twice, and browsers
// enforce both (so a broad "/*" policy would block every page's own inline scripts).
const rules = [
  ["/*", COMMON],
  // Built files never change under the same name.
  ["/_next/static/*", ["! Cache-Control", "Cache-Control: public, max-age=31536000, immutable, no-transform"]],
  ...pages.filter((page) => page.route !== "/404" && page.route !== "/_not-found").map((page) => [page.route, [`Content-Security-Policy: ${page.csp}`]]),
];

if (rules.length > 100) throw new Error(`_headers would have ${rules.length} rules; Cloudflare allows 100.`);
const text = rules.map(([route, lines]) => `${route}\n${lines.map((line) => `  ${line}`).join("\n")}`).join("\n\n") + "\n";
for (const line of text.split("\n")) if (line.length > 2000) throw new Error(`A _headers line is ${line.length} characters; Cloudflare allows 2,000.`);
writeFileSync(path.join(OUT, "_headers"), text);
console.log(`_headers: ${rules.length} rules, longest line ${Math.max(...text.split("\n").map((line) => line.length))} characters`);
