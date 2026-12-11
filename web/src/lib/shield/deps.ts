import { REFS, buildReport } from "@nythra/shared";
import type { Finding, Severity, ShieldReport } from "@nythra/shared";

/**
 * Dependency Check for npm projects, in the browser: known vulnerabilities from OSV.dev, look-alike
 * package names (typosquatting), registry signals (missing, brand new, barely used, install scripts).
 * Parsing and name checks are pure and unit tested; lookups go straight from the browser to
 * OSV.dev, the npm registry and GitHub (all allow it), never through Nythra's server.
 */

export type Dependency = { name: string; version: string; direct: boolean; exact: boolean };

/** Widely used npm packages, the names typosquatters imitate. */
export const POPULAR = [
  "react", "react-dom", "next", "vue", "angular", "svelte", "express", "koa", "fastify", "hono", "lodash", "underscore", "axios", "node-fetch", "request",
  "moment", "dayjs", "date-fns", "chalk", "commander", "yargs", "inquirer", "debug", "dotenv", "uuid", "nanoid", "jsonwebtoken", "bcrypt", "bcryptjs",
  "mongoose", "mongodb", "mysql", "mysql2", "pg", "sequelize", "prisma", "typeorm", "redis", "ioredis", "socket.io", "ws", "cors", "helmet", "morgan",
  "body-parser", "cookie-parser", "multer", "passport", "nodemailer", "webpack", "vite", "rollup", "esbuild", "babel-core", "typescript", "eslint", "prettier",
  "jest", "mocha", "chai", "vitest", "cypress", "playwright", "puppeteer", "tailwindcss", "postcss", "autoprefixer", "sass", "styled-components", "classnames",
  "clsx", "zod", "yup", "joi", "ajv", "rxjs", "redux", "react-redux", "zustand", "mobx", "react-router", "react-router-dom", "jquery", "bootstrap", "d3",
  "three", "chart.js", "electron", "cross-env", "nodemon", "concurrently", "rimraf", "glob", "minimist", "semver", "fs-extra", "mkdirp", "colors", "ora",
  "async", "bluebird", "graphql", "apollo-server", "aws-sdk", "firebase", "stripe", "openai", "sharp", "jimp", "cheerio", "jsdom", "marked", "highlight.js",
  "core-js", "regenerator-runtime", "tslib", "qs", "form-data", "superagent", "got", "ky", "immer", "ramda", "validator", "xml2js", "yaml", "js-yaml",
  "crypto-js", "ethers", "web3", "discord.js", "telegraf", "twilio", "winston", "pino", "bunyan", "lru-cache", "node-cron", "cron", "pm2",
];

/** Damerau–Levenshtein distance (adjacent swaps count as one edit). */
export function editDistance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i]![j] = Math.min(d[i]![j]!, d[i - 2]![j - 2]! + 1);
    }
  }
  return d[a.length]![b.length]!;
}

/** The popular package a name imitates, if any (one edit away, or the same after removing separators). */
export function lookalikeOf(name: string): string | null {
  if (POPULAR.includes(name) || name.startsWith("@")) return null;
  const bare = (value: string) => value.replace(/[-_.]/g, "");
  for (const popular of POPULAR) {
    if (popular.length < 4) continue;
    if (bare(name) === bare(popular) && name !== popular) return popular;
    const limit = popular.length >= 9 ? 2 : 1;
    if (Math.abs(name.length - popular.length) <= limit && editDistance(name, popular) <= limit) return popular;
  }
  return null;
}

/** "^4.17.15" → "4.17.15"; null if no version can be read from the range. */
export function minimumVersion(range: string): string | null {
  const match = /(\d+)\.(\d+)\.(\d+)(?:-[0-9A-Za-z.-]+)?/.exec(range);
  if (match) return match[0];
  const short = /(\d+)(?:\.(\d+))?/.exec(range);
  return short ? `${short[1]}.${short[2] ?? 0}.0` : null;
}

/** Reads package.json or package-lock.json (v1, v2, v3). */
export function parseManifest(text: string): { dependencies: Dependency[]; kind: "lockfile" | "package.json" } | { error: string } {
  let json: Record<string, unknown>;
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return { error: "This is not valid JSON. Upload package.json or package-lock.json." };
  }
  const list: Dependency[] = [];
  if (typeof json.lockfileVersion === "number") {
    const root = (json.packages as Record<string, { dependencies?: Record<string, string>; devDependencies?: Record<string, string> }> | undefined)?.[""];
    const direct = new Set([...Object.keys(root?.dependencies ?? {}), ...Object.keys(root?.devDependencies ?? {})]);
    const packages = json.packages as Record<string, { version?: string; link?: boolean }> | undefined;
    if (packages) {
      for (const [path, info] of Object.entries(packages)) {
        if (!path || info.link || !info.version) continue;
        const name = path.slice(path.lastIndexOf("node_modules/") + "node_modules/".length);
        list.push({ name, version: info.version, direct: direct.has(name) && path === `node_modules/${name}`, exact: true });
      }
    } else {
      // Lockfile v1: a nested dependencies tree.
      const walk = (deps: Record<string, { version?: string; dependencies?: Record<string, unknown> }> | undefined, top: boolean) => {
        for (const [name, info] of Object.entries(deps ?? {})) {
          if (info.version) list.push({ name, version: info.version, direct: top, exact: true });
          walk(info.dependencies as typeof deps, false);
        }
      };
      walk(json.dependencies as Parameters<typeof walk>[0], true);
    }
    const unique = new Map(list.map((dep) => [`${dep.name}@${dep.version}`, dep]));
    return { dependencies: [...unique.values()], kind: "lockfile" };
  }
  for (const field of ["dependencies", "devDependencies", "optionalDependencies"]) {
    for (const [name, range] of Object.entries((json[field] as Record<string, string> | undefined) ?? {})) {
      if (typeof range !== "string" || /^(file|link|git|github|workspace|https?):/.test(range)) continue;
      const version = minimumVersion(range);
      if (version) list.push({ name, version, direct: true, exact: /^\d+\.\d+\.\d+/.test(range.trim()) });
    }
  }
  if (!list.length) return { error: "No npm dependencies were found in this file." };
  return { dependencies: list, kind: "package.json" };
}

/** "https://github.com/owner/repo" → "owner/repo". */
export function repoOf(input: string): string | null {
  const match = /^(?:https?:\/\/github\.com\/)?([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/.exec(input.trim());
  return match ? `${match[1]}/${match[2]}` : null;
}

/** Fetches package-lock.json (or package.json) from a public GitHub repository, from the browser. */
export async function fetchFromGitHub(repo: string): Promise<{ text: string; file: string } | { error: string }> {
  for (const file of ["package-lock.json", "package.json"]) {
    const response = await fetch(`https://api.github.com/repos/${repo}/contents/${file}`, { headers: { Accept: "application/vnd.github.raw+json" } });
    if (response.ok) return { text: await response.text(), file };
    if (response.status === 403) return { error: "GitHub limits how often a browser can read repositories without signing in. Try again in a while, or upload the file." };
  }
  return { error: "No package-lock.json or package.json was found at the top of that public repository." };
}

async function pool<T, R>(items: T[], size: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (next < items.length) {
        const index = next++;
        results[index] = await work(items[index]!);
      }
    }),
  );
  return results;
}

type OsvVuln = {
  id: string;
  summary?: string;
  details?: string;
  aliases?: string[];
  database_specific?: { severity?: string };
  affected?: { package?: { name?: string; ecosystem?: string }; ranges?: { events?: { fixed?: string }[] }[] }[];
};

const OSV_SEVERITY: Record<string, Severity> = { CRITICAL: "critical", HIGH: "high", MODERATE: "medium", MEDIUM: "medium", LOW: "low" };

/** Known vulnerabilities from OSV.dev: one batch query, then the details of each advisory found. */
export async function osvFindings(dependencies: Dependency[]): Promise<{ findings: Finding[]; checked: number }> {
  const queries = dependencies.slice(0, 1000).map((dep) => ({ package: { name: dep.name, ecosystem: "npm" }, version: dep.version }));
  const response = await fetch("https://api.osv.dev/v1/querybatch", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ queries }) });
  if (!response.ok) throw new Error(`OSV.dev answered ${response.status}`);
  const body = (await response.json()) as { results: { vulns?: { id: string }[] }[] };
  const affected = new Map<string, Dependency[]>();
  body.results.forEach((result, index) => {
    for (const vuln of result.vulns ?? []) affected.set(vuln.id, [...(affected.get(vuln.id) ?? []), dependencies[index]!]);
  });
  const ids = [...affected.keys()].slice(0, 60);
  const details = await pool(ids, 6, async (id) => {
    const detail = await fetch(`https://api.osv.dev/v1/vulns/${encodeURIComponent(id)}`);
    return detail.ok ? ((await detail.json()) as OsvVuln) : ({ id } as OsvVuln);
  });
  const findings: Finding[] = details.map((vuln) => {
    const deps = affected.get(vuln.id) ?? [];
    const cve = (vuln.aliases ?? []).filter((alias) => alias.startsWith("CVE-"));
    const fixed = [...new Set((vuln.affected ?? []).flatMap((item) => (item.ranges ?? []).flatMap((range) => (range.events ?? []).map((event) => event.fixed).filter(Boolean))))] as string[];
    const severity = OSV_SEVERITY[(vuln.database_specific?.severity ?? "").toUpperCase()] ?? "medium";
    const names = [...new Set(deps.map((dep) => `${dep.name}@${dep.version}`))];
    return {
      id: vuln.id,
      title: `${vuln.id}${cve.length ? ` (${cve.join(", ")})` : ""}: ${vuln.summary ?? "known vulnerability"}`,
      severity,
      evidence: `Affected: ${names.join(", ")}${deps.some((dep) => !dep.exact) ? " (version read from a range in package.json; upload the lockfile for exact versions)" : ""}`,
      impact: (vuln.details ?? vuln.summary ?? "A published vulnerability affects this version.").replace(/\s+/g, " ").slice(0, 400),
      fix: fixed.length ? `Upgrade to a version that fixes it: ${fixed.slice(0, 4).join(", ")} or later.` : "No fixed version is listed yet. Check the advisory for workarounds, or replace the package.",
      refs: [
        { label: `OSV ${vuln.id}`, url: `https://osv.dev/vulnerability/${vuln.id}` },
        ...cve.slice(0, 2).map((id) => ({ label: id, url: `https://nvd.nist.gov/vuln/detail/${id}` })),
        REFS.outdated,
        REFS.cwe1395,
        REFS.supplyDeps,
      ],
    };
  });
  return { findings, checked: queries.length };
}

type RegistryInfo = { exists: boolean; installScript: boolean; weeklyDownloads: number | null; created: string | null };

/** Registry signals for one package, straight from the npm registry and download counts. */
async function registryInfo(name: string): Promise<RegistryInfo> {
  const path = name.startsWith("@") ? `@${encodeURIComponent(name.slice(1))}` : encodeURIComponent(name);
  const meta = await fetch(`https://registry.npmjs.org/${path}`, { headers: { Accept: "application/vnd.npm.install-v1+json" } });
  if (meta.status === 404) return { exists: false, installScript: false, weeklyDownloads: null, created: null };
  if (!meta.ok) throw new Error(`npm registry answered ${meta.status}`);
  const body = (await meta.json()) as { "dist-tags"?: { latest?: string }; versions?: Record<string, { hasInstallScript?: boolean }> };
  const latest = body["dist-tags"]?.latest;
  const installScript = Boolean(latest && body.versions?.[latest]?.hasInstallScript);
  const downloads = await fetch(`https://api.npmjs.org/downloads/point/last-week/${name}`).then((response) => (response.ok ? response.json() : null)).catch(() => null);
  const weekly = typeof (downloads as { downloads?: number } | null)?.downloads === "number" ? (downloads as { downloads: number }).downloads : null;
  let created: string | null = null;
  // Only rarely used packages are small enough to fetch in full for their creation date.
  if (weekly !== null && weekly < 1000) {
    const full = await fetch(`https://registry.npmjs.org/${path}`).then((response) => (response.ok ? response.json() : null)).catch(() => null);
    created = ((full as { time?: { created?: string } } | null)?.time?.created as string | undefined) ?? null;
  }
  return { exists: true, installScript, weeklyDownloads: weekly, created };
}

export function registryFindings(name: string, info: RegistryInfo, now = Date.now()): Finding[] {
  const findings: Finding[] = [];
  if (!info.exists) {
    findings.push(
      name.startsWith("@")
        ? {
            id: `private-scope-${name}`,
            title: `${name} is not on the public npm registry`,
            severity: "info",
            evidence: `https://registry.npmjs.org/${name} answered 404.`,
            impact: "Probably a private package. Scoped names are safe from look-alike publishing only if the scope belongs to you on npm, or your .npmrc sends the scope to your own registry.",
            fix: "Make sure the scope is registered to your organization on npm, or set `@scope:registry=` in .npmrc.",
            refs: [REFS.integrity, REFS.cwe1357, REFS.supplyDeps],
          }
        : {
            id: `confusion-${name}`,
            title: `${name} does not exist on the public npm registry (dependency confusion risk)`,
            severity: "high",
            evidence: `https://registry.npmjs.org/${name} answered 404.`,
            impact: "If this is an internal package, anyone can publish a public package with the same name, and a misconfigured install can pick theirs instead of yours.",
            fix: "Move internal packages under a scope you own (@yourorg/name), or claim the name on npm, and point installs at your registry explicitly.",
            refs: [REFS.integrity, REFS.cwe1357, REFS.supplyDeps],
          },
    );
    return findings;
  }
  const ageDays = info.created ? (now - Date.parse(info.created)) / 86_400_000 : null;
  if (info.weeklyDownloads !== null && info.weeklyDownloads < 100) {
    findings.push({
      id: `rare-${name}`,
      title: `${name} is barely used${ageDays !== null && ageDays < 30 ? " and was published less than 30 days ago" : ""}`,
      severity: ageDays !== null && ageDays < 30 ? "medium" : "low",
      evidence: `${info.weeklyDownloads} downloads last week${info.created ? `; first published ${info.created.slice(0, 10)}` : ""}.`,
      impact: "New or rarely used packages get little review; malicious packages often look like this.",
      fix: "Check the package's source, author and repository before trusting it, or use a well-known alternative.",
      refs: [REFS.integrity, REFS.cwe1357, REFS.supplyDeps],
    });
  }
  if (info.installScript) {
    findings.push({
      id: `install-script-${name}`,
      title: `${name} runs a script when it is installed`,
      severity: "low",
      evidence: "The latest version has an install script (hasInstallScript in the registry).",
      impact: "Install scripts run with your user's rights on every developer machine and CI runner that installs the package.",
      fix: "Make sure you expect it (native builds often need one). Consider `npm install --ignore-scripts` and allowing scripts only for packages you trust.",
      refs: [REFS.integrity, REFS.cwe829, REFS.supplyDeps],
    });
  }
  return findings;
}

export function lookalikeFinding(name: string, popular: string): Finding {
  return {
    id: `typosquat-${name}`,
    title: `${name} looks like the popular package ${popular}`,
    severity: "high",
    evidence: `“${name}” is ${editDistance(name, popular)} edit${editDistance(name, popular) === 1 ? "" : "s"} away from “${popular}”.`,
    impact: "Typosquatting packages copy a popular name with a small change and ship malware to people who mistype it.",
    fix: `If you meant ${popular}, replace the dependency. If ${name} is intended, check its author and source first.`,
    refs: [REFS.integrity, REFS.cwe1357, REFS.supplyDeps],
  };
}

/** The whole check, run in the browser. */
export async function dependencyReport(text: string, target: string, onProgress: (message: string) => void = () => undefined): Promise<ShieldReport | { error: string }> {
  const parsed = parseManifest(text);
  if ("error" in parsed) return parsed;
  const direct = parsed.dependencies.filter((dep) => dep.direct);
  onProgress(`Checking ${parsed.dependencies.length} packages on OSV.dev…`);
  const osv = await osvFindings(parsed.dependencies);
  const findings: Finding[] = [...osv.findings];
  for (const dep of direct) {
    const popular = lookalikeOf(dep.name);
    if (popular) findings.push(lookalikeFinding(dep.name, popular));
  }
  onProgress(`Checking ${Math.min(direct.length, 40)} direct dependencies on the npm registry…`);
  const infos = await pool(direct.slice(0, 40), 6, async (dep) => ({ dep, info: await registryInfo(dep.name).catch(() => null) }));
  for (const { dep, info } of infos) if (info) findings.push(...registryFindings(dep.name, info));
  const notes = [
    `Checked ${osv.checked} package versions against OSV.dev${parsed.kind === "package.json" ? " (versions read from the ranges in package.json; a lockfile gives exact versions)" : ""}.`,
    `Registry signals and look-alike names were checked for ${Math.min(direct.length, 40)} direct dependencies.`,
    "Done in your browser: the list went straight to OSV.dev and the npm registry, not through Nythra.",
  ];
  const passed = osv.findings.length ? [] : ["No known vulnerabilities were found for these versions."];
  return buildReport("dependencies", target, findings, passed, notes);
}
