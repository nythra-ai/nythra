import { defineConfig } from "@playwright/test";

/**
 * End-to-end tests run in real Chrome against the production shape: the static web
 * build served by the Worker (wrangler dev) together with the API and local D1.
 */
const BASE_URL = process.env.E2E_BASE_URL ?? "http://127.0.0.1:8788";
/** A second Worker whose Turnstile check always fails (Cloudflare test key). */
export const REJECT_URL = "http://127.0.0.1:8789";

// The 3D tests need a real GPU (Metal on macOS). Without one the site keeps the 3D scenes off on
// purpose (software WebGL froze the page), which the "software-webgl" project checks.
const webglArgs = ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"];

export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: BASE_URL,
    channel: "chrome",
    viewport: { width: 1470, height: 860 },
  },
  projects: [
    {
      name: "webgl",
      testMatch: ["app.spec.ts", "landing.spec.ts", "auth.spec.ts", "gateway.spec.ts", "chat.spec.ts", "tasks.spec.ts", "research.spec.ts", "files.spec.ts", "watchers.spec.ts", "shield.spec.ts", "visibility.spec.ts", "studio.spec.ts", "library.spec.ts", "guardian.spec.ts", "release.spec.ts", "site.spec.ts", "reports.spec.ts", "quantum.spec.ts", "mcp.spec.ts", "watch-health.spec.ts", "browser-link.spec.ts", "accessibility.spec.ts", "trade.spec.ts", "recipes.spec.ts"],
      use: { launchOptions: { args: webglArgs } },
    },
    {
      name: "no-webgl",
      testMatch: ["fallback.spec.ts"],
      use: { launchOptions: { args: ["--disable-webgl", "--disable-3d-apis"] } },
    },
    {
      name: "no-js",
      testMatch: ["fallback.spec.ts"],
      use: { javaScriptEnabled: false },
    },
    {
      name: "software-webgl",
      testMatch: ["software-webgl.spec.ts"],
      use: { launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] } },
    },
  ],
  // Own ports and own local D1 (api/.wrangler/e2e-*), so tests never touch the dev database.
  webServer: [
    {
      // SITE_URL is the test Worker, as it will be the real domain in production (canonical, sitemap, robots).
      command: "SITE_URL=http://127.0.0.1:8788 npm run build -w @nythra/web && npm run e2e:serve -w @nythra/api",
      url: `${BASE_URL}/api/health`,
      reuseExistingServer: !process.env.CI,
      timeout: 240_000,
    },
    {
      // A small website the tests control (Watchers): changeable pages and a robots.txt that forbids /private/.
      command: "node e2e/support/test-site.mjs",
      url: "http://127.0.0.1:8790/__health",
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
    },
    {
      command: "npm run e2e:serve:reject -w @nythra/api",
      url: `${REJECT_URL}/api/health`,
      reuseExistingServer: !process.env.CI,
      timeout: 240_000,
    },
  ],
});
