// Starts a Worker for the end-to-end tests with fixed, non-secret test settings.
// It never reads real keys: every value below overrides .dev.vars.
//
//   node scripts/e2e-serve.mjs main    → :8788, Turnstile test key that always passes
//   node scripts/e2e-serve.mjs reject  → :8789, Turnstile test key that always fails
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";

/** Only the provider keys are taken from the environment or .dev.vars; nothing else. */
function providerKey(name) {
  if (process.env[name]) return process.env[name];
  if (!existsSync(".dev.vars")) return "";
  const line = readFileSync(".dev.vars", "utf8")
    .split("\n")
    .find((row) => row.startsWith(`${name}=`));
  return line ? line.slice(name.length + 1).trim() : "";
}

const mode = process.argv[2] === "reject" ? "reject" : "main";
const port = mode === "reject" ? 8789 : 8788;
const persist = `.wrangler/e2e-${mode}`;
const origin = `http://127.0.0.1:${port}`;

const vars = {
  ENVIRONMENT: "development",
  APP_ORIGIN: origin,
  // The /docs pages are served here, as in local development (production sends them to docs.nythra.run).
  DOCS_ORIGIN: "",
  // Test-only secret, used for nothing but the local e2e database.
  SESSION_SECRET: "e2e-only-session-secret-not-used-anywhere-else-000",
  // Cloudflare's documented Turnstile test keys.
  TURNSTILE_SITE_KEY: "1x00000000000000000000AA",
  TURNSTILE_SECRET_KEY:
    mode === "reject" ? "2x0000000000000000000000000000000AA" : "1x0000000000000000000000000000000AA",
  EMAIL_SEND_IN_DEV: "0",
  RESEND_API_KEY: "",
  GOOGLE_CLIENT_ID: "",
  GOOGLE_CLIENT_SECRET: "",
  // Real providers, so tests see real models, real costs and real search results.
  OPENROUTER_API_KEY: providerKey("OPENROUTER_API_KEY"),
  TAVILY_API_KEY: providerKey("TAVILY_API_KEY"),
  GOOGLE_API_KEY: providerKey("GOOGLE_API_KEY"),
  // Trade Lab never calls the real Twelve Data, SEC or House Clerk in tests: the test site stands in for
  // all three (e2e/support/test-site.mjs), with a made-up key.
  TWELVE_DATA_API_KEY: "e2e-test-key",
  TRADE_TEST_ORIGIN: "http://127.0.0.1:8790",
  ADMIN_EMAILS: "admin-e2e@example.test",
  // Test guardians for the 2-of-3 approvals (phase 12), and operators for the sign-in tests: only
  // admins and guardians can sign in (there are no visitor accounts).
  GUARDIAN_EMAILS: [1, 2, 3].map((n) => `guardian-${n}-e2e@example.test`).concat([1, 2, 3, 4, 5, 6, 7, 8].map((n) => `operator-${n}-e2e@example.test`)).join(","),
  // Small numbers so tests cannot spend much: 15 cents a day (one research report fits), 4 messages per person.
  TEST_LIMITS: JSON.stringify({ aiBudgetUsdPerDay: 0.15, user: { messagesPerDay: 4 } }),
  // Research tests read the Worker's own test pages (/api/dev/fixtures/…), which are not public.
  // 8792–8796: the Quantum Readiness TLS and SSH test servers (e2e/support/test-site.mjs).
  TEST_FETCH_HOSTS: `${origin.replace(/^http:\/\//, "")},127.0.0.1:8790,127.0.0.1:8791,127.0.0.1:8792,127.0.0.1:8793,127.0.0.1:8794,127.0.0.1:8795,127.0.0.1:8796`,
};

mkdirSync("../web/out", { recursive: true });
const npx = process.platform === "win32" ? "npx.cmd" : "npx";
const migrate = spawnSync(npx, ["wrangler", "d1", "migrations", "apply", "nythra", "--local", "--persist-to", persist], {
  stdio: "inherit",
  env: { ...process.env, CI: "1" },
});
if (migrate.status !== 0) process.exit(migrate.status ?? 1);

const args = ["wrangler", "dev", "--port", String(port), "--inspector-port", String(port + 1000), "--persist-to", persist];
for (const [key, value] of Object.entries(vars)) args.push("--var", `${key}:${value}`);
const child = spawn(npx, args, { stdio: "inherit" });
const stop = () => child.kill("SIGTERM");
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
child.on("exit", (code) => process.exit(code ?? 0));
