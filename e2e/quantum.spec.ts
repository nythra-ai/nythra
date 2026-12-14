import { expect, test, type Browser, type Page, type Request } from "@playwright/test";
import { d1, sqlString, uniqueIp, useClientIp, visitor } from "./support/auth";

// Quantum Readiness (the seventh workspace). TLS against real OpenSSL 3.5 servers and SSH against small SSH servers,
// all run by e2e/support/test-site.mjs (:8792–:8796); the code check in the browser; the wallet check
// with the chain lookups answered by the test (they go from the browser straight to those services).
test.describe.configure({ retries: 1, timeout: 120_000 });

function resetDay() {
  d1("DELETE FROM rate_limits");
  d1("DELETE FROM quota_usage");
  d1("DELETE FROM fetch_hosts");
}
test.beforeEach(() => resetDay());
test.afterAll(() => resetDay());

async function open(browser: Browser, path = "/app/quantum") {
  const ip = uniqueIp();
  const context = await browser.newContext();
  await useClientIp(context, ip);
  const owner = await visitor(context, ip);
  const page = await context.newPage();
  const requests: { url: string; body: string }[] = [];
  page.on("request", (request: Request) => requests.push({ url: request.url(), body: request.postData() ?? "" }));
  await page.goto(path);
  if (path === "/app/quantum") await expect(page.getByRole("heading", { level: 1, name: "Quantum Readiness" })).toBeVisible();
  return { context, page, requests, owner };
}

const report = (page: Page) => page.getByTestId("shield-report");
// The form's own error (Next also keeps an empty role="alert" route announcer on the page).
const problem = (page: Page) => page.locator('p[role="alert"]');
const findingIds = (page: Page) => page.getByTestId("finding").evaluateAll((items) => items.map((item) => item.getAttribute("data-id")));

async function hostCheck(page: Page, kind: "Site (TLS)" | "SSH server", host: string) {
  await page.getByRole("radio", { name: kind }).click();
  const field = page.getByLabel(kind === "Site (TLS)" ? "Site or host to check" : "SSH server (host or host:port)");
  await field.fill(host);
  await page.getByRole("button", { name: kind === "Site (TLS)" ? "Check TLS" : "Check SSH" }).click();
}

test("Post-Quantum TLS Check reads what real OpenSSL servers choose", async ({ browser }) => {
  const { context, page } = await open(browser);

  await hostCheck(page, "Site (TLS)", "127.0.0.1:8792");
  await expect(report(page)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("shield-grade")).toHaveText("A");
  expect(await findingIds(page)).toEqual([]);
  await expect(page.getByTestId("shield-passed")).toContainText("Post-quantum key exchange: X25519MLKEM768");
  await expect(page.getByTestId("shield-passed")).toContainText("prefers the post-quantum group");

  await hostCheck(page, "Site (TLS)", "127.0.0.1:8793");
  await expect(page.getByTestId("finding")).toHaveCount(1, { timeout: 60_000 });
  expect(await findingIds(page)).toEqual(["no-pq-kex"]);
  await expect(page.getByTestId("shield-grade")).toHaveText("B");
  // The evidence is what the server really did with each offer.
  await expect(page.getByTestId("finding-evidence")).toContainText("the server refused (TLS alert handshake_failure)");
  await expect(page.getByTestId("finding-evidence")).toContainText("the server chose X25519 (TLS 1.3)");

  await hostCheck(page, "Site (TLS)", "127.0.0.1:8794");
  await expect(page.locator('[data-testid="finding"][data-id="pq-not-preferred"]')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("shield-passed")).toContainText("X25519MLKEM768");
  await expect(page.getByTestId("quota-shieldChecks")).toHaveText("2 of 5");
  await context.close();
});

test("Post-Quantum SSH Check reads the key exchange list, and wrong targets cost nothing", async ({ browser }) => {
  const { context, page, owner } = await open(browser);

  await hostCheck(page, "SSH server", "127.0.0.1:8795");
  await expect(report(page)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("shield-grade")).toHaveText("A");
  await expect(page.getByTestId("shield-passed")).toContainText("mlkem768x25519-sha256");
  await expect(report(page)).toContainText('introduced itself as "SSH-2.0-OpenSSH_10.0"');

  await hostCheck(page, "SSH server", "127.0.0.1:8796");
  await expect(page.locator('[data-testid="finding"][data-id="ssh-no-pq"]')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("finding-evidence")).toContainText("curve25519-sha256, ecdh-sha2-nistp256, diffie-hellman-group14-sha256");
  await expect(report(page)).toContainText("This is OpenSSH_8.2p1. Upgrade to OpenSSH 9.9 or later");

  // An HTTP port is recognized at once, a private address is refused before any connection,
  // and neither uses up a check.
  await hostCheck(page, "SSH server", "127.0.0.1:8790");
  await expect(problem(page)).toContainText("did not answer like an SSH server (this port speaks HTTP)", { timeout: 30_000 });
  await hostCheck(page, "SSH server", "192.168.1.10");
  await expect(problem(page)).toContainText("192.168.1.10 is not a public address.");
  await expect.poll(() => d1<{ count: number }>(`SELECT count FROM quota_usage WHERE subject = ${sqlString(owner)} AND kind = 'shieldChecks'`)[0]?.count).toBe(2);
  await context.close();
});

test("Crypto Inventory lists quantum-vulnerable cryptography in the browser, sending nothing", async ({ browser }) => {
  const { context, page, requests } = await open(browser);
  await page.getByRole("radio", { name: "Code" }).click();
  const code = [
    `const keys = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });`,
    `const shared = crypto.createECDH("prime256v1");`,
    `jwt.sign(claims, key, { algorithm: "ES256" });`,
    `import { ml_kem768 } from "@noble/post-quantum/ml-kem";`,
  ].join("\n");
  await page.getByLabel("Paste code, a config file").fill(code);
  const before = requests.length;
  await page.getByRole("button", { name: "List the cryptography" }).click();
  await expect(report(page)).toBeVisible();
  expect((await findingIds(page)).sort()).toEqual(["pq-exchange-ecdh", "pq-keys-rsa", "pq-signature-ecdsa-jwt-"]);
  await expect(page.locator('[data-testid="finding"][data-id="pq-exchange-ecdh"]')).toHaveAttribute("data-severity", "high");
  await expect(page.getByTestId("shield-passed")).toContainText("@noble/post-quantum");
  expect(requests.slice(before).filter((request) => request.body.includes("createECDH"))).toEqual([]);
  await context.close();
});

test("Wallet Exposure Check asks the chain services from the browser and explains the exposure", async ({ browser }) => {
  const { context, page, requests } = await open(browser);
  const asked: string[] = [];
  await page.route("https://mempool.space/api/address/**", async (route) => {
    asked.push(route.request().url());
    await route.fulfill({
      contentType: "application/json",
      headers: { "Access-Control-Allow-Origin": "*" },
      body: JSON.stringify({
        chain_stats: { funded_txo_count: 5, funded_txo_sum: 250_000_000, spent_txo_count: 2, spent_txo_sum: 100_000_000 },
        mempool_stats: { funded_txo_count: 0, funded_txo_sum: 0, spent_txo_count: 0, spent_txo_sum: 0 },
      }),
    });
  });
  await page.route("https://ethereum-rpc.publicnode.com/", async (route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "content-type", "Access-Control-Allow-Methods": "POST" } });
    await route.fulfill({
      contentType: "application/json",
      headers: { "Access-Control-Allow-Origin": "*" },
      body: JSON.stringify([
        { jsonrpc: "2.0", id: 1, result: "0x0" },
        { jsonrpc: "2.0", id: 2, result: "0xde0b6b3a7640000" },
        { jsonrpc: "2.0", id: 3, result: "0x" },
      ]),
    });
  });
  await page.getByRole("radio", { name: "Wallet" }).click();

  await page.getByLabel("Bitcoin or Ethereum address").fill("bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh");
  await page.getByRole("button", { name: "Check the address" }).click();
  await expect(page.locator('[data-testid="finding"][data-id="wallet-exposed-funds"]')).toBeVisible();
  await expect(page.getByTestId("finding-evidence")).toContainText("Received 5 times, spent from 2 times, balance 1.5 BTC.");
  expect(asked).toEqual(["https://mempool.space/api/address/bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh"]);

  await page.getByLabel("Bitcoin or Ethereum address").fill("0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045");
  await page.getByRole("button", { name: "Check the address" }).click();
  await expect(page.getByTestId("shield-passed")).toContainText("never sent a transaction");
  await expect(page.getByTestId("shield-grade")).toHaveText("A");

  // A typo is caught by the checksum before anything is asked.
  await page.getByLabel("Bitcoin or Ethereum address").fill("bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlj");
  await page.getByRole("button", { name: "Check the address" }).click();
  await expect(problem(page)).toContainText("checksum does not match");
  expect(asked).toHaveLength(1);
  // Nythra's own server never saw an address.
  const own = new URL(page.url()).origin;
  expect(requests.filter((request) => request.url.startsWith(own) && /bc1q|0xd8da/i.test(request.url + request.body))).toEqual([]);
  await context.close();
});

test("the post-quantum watcher presets fill the Watchers form", async ({ browser }) => {
  const { context, page } = await open(browser);
  await page.getByTestId("pq-watch-news").click();
  await expect(page).toHaveURL(/\/app\/watchers\?preset=post-quantum$/);
  await expect(page.getByRole("textbox", { name: "Topic" })).toHaveValue("post-quantum cryptography");
  await expect(page.getByRole("radio", { name: "News on a topic" })).toBeChecked();
  await expect(page.getByLabel("How often")).toHaveValue("weekly");
  await page.getByRole("button", { name: "NIST post-quantum updates" }).click();
  await expect(page.getByRole("textbox", { name: "Page address" })).toHaveValue("https://csrc.nist.gov/projects/post-quantum-cryptography/news");
  await expect(page.getByLabel("Name (optional)")).toHaveValue("NIST post-quantum updates");
  await context.close();
});

test("Quantum Readiness also runs on its own feature page", async ({ browser }) => {
  const { context, page } = await open(browser, "/features/quantum-readiness");
  await page.getByRole("radio", { name: "Code" }).click();
  await page.getByLabel("Paste code, a config file").fill("KexAlgorithms curve25519-sha256");
  await page.getByRole("button", { name: "List the cryptography" }).click();
  await expect(page.locator('[data-testid="finding"][data-id="pq-exchange-ssh-key-exchange-kexalgorithms-"]')).toBeVisible();
  await context.close();
});
