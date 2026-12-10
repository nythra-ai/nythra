import { defineConfig } from "@playwright/test";

/**
 * End-to-end tests run in real Chrome against the production shape: the static web
 * build served by the Worker (wrangler dev) together with the API and local D1.
 */
const BASE_URL = process.env.E2E_BASE_URL ?? "http://127.0.0.1:8787";

// Real GPU on macOS; software WebGL elsewhere (e.g. CI).
const webglArgs =
  process.platform === "darwin"
    ? ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"]
    : ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"];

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
      testMatch: ["app.spec.ts", "landing.spec.ts"],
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
  ],
  webServer: {
    command: "npm run build -w @nythra/web && npm run e2e:serve -w @nythra/api",
    url: `${BASE_URL}/api/health`,
    reuseExistingServer: !process.env.CI,
    timeout: 240_000,
  },
});
