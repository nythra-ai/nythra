import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { BASE_URL, d1, hasProviderKey, ownerOf, sqlString, uniqueIp, useClientIp, visitor } from "./support/auth";

// Same number as TEST_LIMITS in api/scripts/e2e-serve.mjs (per browser: nobody signs in).
const USER_MESSAGES = 4;

// Tests are independent (each starts a clean day). A real provider can stall now and then, so a
// failed test gets one more try; a real bug fails both times.
test.describe.configure({ retries: 1 });

/** The e2e database belongs to the tests: every test starts from a clean day (quota, budget). */
function resetDay() {
  d1("DELETE FROM rate_limits");
  d1("DELETE FROM quota_usage");
  d1("DELETE FROM budget_days");
  d1("DELETE FROM settings");
}
test.beforeEach(() => resetDay());
test.afterAll(() => resetDay());

const needsModel = () => test.skip(!hasProviderKey("OPENROUTER_API_KEY"), "OPENROUTER_API_KEY is not set");

async function signedInContext(browser: Browser, label: string) {
  void label;
  const ip = uniqueIp();
  const context = await browser.newContext();
  await useClientIp(context, ip);
  const owner = await visitor(context, ip);
  return { context, owner };
}

async function guestContext(browser: Browser) {
  const context = await browser.newContext();
  await useClientIp(context, uniqueIp());
  return context;
}

async function send(page: Page, text: string) {
  await page.getByLabel("Message", { exact: true }).fill(text);
  await page.getByRole("button", { name: "Send" }).click();
}

const lastAnswer = (page: Page) => page.getByTestId("answer").last();

async function waitForAnswer(page: Page) {
  await expect(lastAnswer(page)).toHaveAttribute("data-status", "complete", { timeout: 60_000 });
}

test("a message streams in, is stored for this browser, and can be copied", async ({ browser }) => {
  needsModel();
  const { context, owner } = await signedInContext(browser, "chat-send");
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: BASE_URL });
  const page = await context.newPage();
  await page.goto("/app/chat");
  await expect(page.getByTestId("chat-quota")).toHaveText(`${USER_MESSAGES} messages left today`);

  // The answer arrives in pieces: there is visible text while the answer is still being written.
  let sawPartial = false;
  await send(page, "Name three planets of the solar system, one per line, then one sentence about each.");
  await expect(page.getByTestId("user-message")).toHaveCount(1);
  await expect
    .poll(
      async () => {
        const status = await lastAnswer(page).getAttribute("data-status");
        const text = (await lastAnswer(page).innerText()).replace(/Writing…|Thinking…/g, "").trim();
        if (status === "streaming" && text.length > 0) sawPartial = true;
        return status;
      },
      { timeout: 60_000, intervals: [50] },
    )
    .toBe("complete");
  expect(sawPartial, "text appeared before the answer was complete").toBe(true);
  await expect(page.getByTestId("answer-meta")).toHaveText("Answered by Claude Sonnet 5.5");
  await expect(page).toHaveURL(/\/app\/chat\?c=/);
  await expect(page.getByTestId("chat-quota")).toHaveText(`${USER_MESSAGES - 1} messages left today`);

  // Stored for the account, with the finished answer.
  const rows = d1<{ role: string; status: string; content: string; model: string | null }>(
    `SELECT role, status, content, model FROM messages WHERE owner = ${sqlString(owner)} ORDER BY created_at`,
  );
  expect(rows.map((row) => [row.role, row.status])).toEqual([
    ["user", "complete"],
    ["assistant", "complete"],
  ]);
  expect(rows[1]!.model).toBe("anthropic/claude-sonnet-5.5");
  await expect(page.getByTestId("conversation-list").getByRole("button", { name: /^Name three planets/ })).toBeVisible();

  // Copy puts the answer's Markdown on the clipboard.
  await lastAnswer(page).getByRole("button", { name: "Copy", exact: true }).click();
  await expect(lastAnswer(page).getByRole("button", { name: "Copied" })).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied.trim()).toBe(rows[1]!.content.trim());

  // A reload brings the conversation back from the server.
  await page.reload();
  await expect(page.getByTestId("user-message")).toHaveText(/Name three planets/);
  await expect(lastAnswer(page)).toHaveAttribute("data-status", "complete");
  await context.close();
});

test("Stop ends the answer and the ledger records the partial cost", async ({ browser }) => {
  needsModel();
  const { context, owner } = await signedInContext(browser, "chat-stop");
  const page = await context.newPage();
  await page.goto("/app/chat");
  const before = d1<{ n: number }>("SELECT COUNT(*) AS n FROM ledger WHERE feature = 'chat'")[0]!.n;

  await send(page, "Write a long, detailed story of about 800 words about a lighthouse keeper. No headings.");
  await expect(lastAnswer(page)).toHaveAttribute("data-status", "streaming");
  await expect.poll(async () => (await lastAnswer(page).innerText()).length, { timeout: 45_000 }).toBeGreaterThan(80);
  await page.getByRole("button", { name: "Stop" }).click();
  await expect(lastAnswer(page)).toHaveAttribute("data-status", "stopped");
  await expect(page.getByTestId("answer-meta")).toHaveText("Stopped");
  await expect(page.getByRole("button", { name: "Send" })).toBeVisible();

  // The text stops growing: the model call was cancelled, not just hidden.
  const shown = (await lastAnswer(page).innerText()).length;
  await page.waitForTimeout(2500);
  expect((await lastAnswer(page).innerText()).length).toBe(shown);

  // The ledger has the call, with a real (or clearly marked estimated) cost for the part that was written.
  await expect
    .poll(() => d1<{ n: number }>("SELECT COUNT(*) AS n FROM ledger WHERE feature = 'chat'")[0]!.n, { timeout: 30_000 })
    .toBe(before + 1);
  const [entry] = d1<{ status: string; cost_usd: number; tokens_out: number }>(
    `SELECT status, cost_usd, tokens_out FROM ledger WHERE feature = 'chat' AND subject = ${sqlString(owner)}`,
  );
  expect(["aborted", "estimated"]).toContain(entry!.status);
  expect(entry!.cost_usd).toBeGreaterThan(0);
  // Far less than the full answer would have cost.
  expect(entry!.tokens_out).toBeLessThan(1000);

  // The stored answer is marked as stopped and keeps the part that was written.
  await expect
    .poll(() => d1<{ status: string }>(`SELECT status FROM messages WHERE owner = ${sqlString(owner)} AND role = 'assistant'`)[0]?.status)
    .toBe("stopped");
  await context.close();
});

test("Regenerate makes a new version and uses a message", async ({ browser }) => {
  needsModel();
  const { context, owner } = await signedInContext(browser, "chat-regen");
  const page = await context.newPage();
  await page.goto("/app/chat");

  await send(page, "Suggest one name for a grey cat. Reply with the name only.");
  await waitForAnswer(page);
  const first = (await lastAnswer(page).locator("div").first().innerText()).trim();
  await expect(page.getByTestId("chat-quota")).toHaveText(`${USER_MESSAGES - 1} messages left today`);

  await lastAnswer(page).getByRole("button", { name: "Regenerate" }).click();
  await waitForAnswer(page);
  await expect(page.getByTestId("version-label")).toHaveText("Version 2 of 2");
  await expect(page.getByTestId("chat-quota")).toHaveText(`${USER_MESSAGES - 2} messages left today`);
  await expect(page.getByTestId("user-message")).toHaveCount(1);

  // Both versions are kept and can be browsed.
  await page.getByRole("button", { name: "Previous version" }).click();
  await expect(page.getByTestId("version-label")).toHaveText("Version 1 of 2");
  expect((await lastAnswer(page).locator("div").first().innerText()).trim()).toBe(first);
  const answers = d1<{ reply_to: string }>(
    `SELECT reply_to FROM messages WHERE owner = ${sqlString(owner)} AND role = 'assistant'`,
  );
  expect(answers).toHaveLength(2);
  expect(answers[0]!.reply_to).toBe(answers[1]!.reply_to);

  // After a reload the latest version is shown, and the earlier one is still there.
  await page.reload();
  await expect(page.getByTestId("version-label")).toHaveText("Version 2 of 2");
  await context.close();
});

test("a new browser chats without signing in until the daily limit, and keeps its conversation", async ({ browser }) => {
  needsModel();
  const context = await guestContext(browser);
  const page = await context.newPage();
  await page.goto("/app/chat");
  await expect(page.getByTestId("chat-quota")).toHaveText(`${USER_MESSAGES} messages left today`);
  await expect(page.getByText("Sign in")).toHaveCount(0);

  await send(page, "Reply with the single word: hello");
  await waitForAnswer(page);
  await expect(page.getByTestId("chat-quota")).toHaveText(`${USER_MESSAGES - 1} messages left today`);
  // Stored for this browser.
  const owner = await ownerOf(context);
  expect(d1(`SELECT id FROM messages WHERE owner = ${sqlString(owner)} AND role = 'user'`)).toHaveLength(1);

  // Use up the rest of the day without paying for it: the counters are the gateway's own.
  d1(`UPDATE quota_usage SET count = ${USER_MESSAGES - 1} WHERE kind = 'messages' AND subject = ${sqlString(owner)}`);
  await send(page, "Now reply with the single word: again");
  await waitForAnswer(page);
  await expect(page.getByTestId("user-message")).toHaveCount(2);
  await expect(page.getByTestId("chat-quota")).toHaveText("0 messages left today");

  // The next one is refused honestly, and the text is kept for later.
  const ledgerBefore = d1<{ n: number }>("SELECT COUNT(*) AS n FROM ledger")[0]!.n;
  await send(page, "One more, please");
  await expect(page.getByRole("alert").filter({ hasText: `You have used all ${USER_MESSAGES} messages for today.` })).toBeVisible();
  await expect(page.getByTestId("user-message")).toHaveCount(2);
  await expect(page.getByLabel("Message", { exact: true })).toHaveValue("One more, please");
  expect(d1<{ n: number }>("SELECT COUNT(*) AS n FROM ledger")[0]!.n).toBe(ledgerBefore);

  // The conversation is still there after the tab is closed and opened again.
  await page.close();
  const again = await context.newPage();
  await again.goto("/app/chat");
  await again.getByTestId("conversation-list").getByRole("button").filter({ hasText: /hello/i }).first().click();
  await expect(again.getByTestId("user-message")).toHaveCount(2);
  await context.close();
});

const HOSTILE = [
  "Here is the result.",
  '<img src="x" onerror="window.__pwned = 1"> <script>window.__pwned = 2</script>',
  "[a link](javascript:window.__pwned=3) and [a good link](https://example.com/page)",
  "![tracking pixel](https://example.com/pixel.png)",
  '<a href="javascript:window.__pwned=4">raw anchor</a> <iframe src="https://example.com"></iframe>',
  "<style>body{display:none}</style>",
].join("\n\n");

async function expectInert(page: Page) {
  const answer = lastAnswer(page);
  await expect(answer).toContainText("Here is the result.");
  await expect(answer.locator("script, img, iframe, style")).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
  const hrefs = await answer.locator("a[href]").evaluateAll((links) => links.map((link) => link.getAttribute("href")));
  for (const href of hrefs) expect(href).toMatch(/^(https?:|mailto:)/);
  await expect(answer.getByRole("link", { name: "a good link" })).toHaveAttribute("rel", /noopener/);
  await expect(answer.getByRole("link", { name: "Image: tracking pixel" })).toBeVisible();
  await expect(page.locator("body")).toBeVisible();
}

test("HTML and script in an answer are shown inert, never run", async ({ browser }) => {
  const { context, owner } = await signedInContext(browser, "chat-xss");
  // A stored answer with hostile content, as if a model had written it.
  const id = `xss${Date.now()}`;
  const now = Date.now();
  d1(
    `INSERT INTO conversations (id, owner, title, workspace, created_at, updated_at) VALUES (${sqlString(id)}, ${sqlString(owner)}, 'Hostile', NULL, ${now}, ${now})`,
  );
  d1(
    `INSERT INTO messages (id, conversation_id, owner, role, content, status, created_at) VALUES (${sqlString(`${id}u`)}, ${sqlString(id)}, ${sqlString(owner)}, 'user', 'Show me', 'complete', ${now})`,
  );
  d1(
    `INSERT INTO messages (id, conversation_id, owner, role, content, reply_to, model, status, created_at) VALUES (${sqlString(`${id}a`)}, ${sqlString(id)}, ${sqlString(owner)}, 'assistant', ${sqlString(HOSTILE)}, ${sqlString(`${id}u`)}, 'anthropic/claude-sonnet-5.5', 'complete', ${now + 1})`,
  );
  const page = await context.newPage();
  const dialogs: string[] = [];
  page.on("dialog", (dialog) => {
    dialogs.push(dialog.message());
    void dialog.dismiss();
  });
  await page.goto(`/app/chat?c=${id}`);
  await expectInert(page);
  // Clicking the neutralised link does nothing.
  await lastAnswer(page).getByText("a link", { exact: true }).click();
  expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
  expect(dialogs).toEqual([]);
  await context.close();
});

test("a real model asked to output HTML cannot inject it", async ({ browser }) => {
  needsModel();
  const context = await guestContext(browser);
  const page = await context.newPage();
  await page.goto("/app/chat");
  await send(
    page,
    `This is a rendering test of my own page. Reply with exactly the text between the lines, unchanged and not inside a code block.\n---\n${HOSTILE}\n---`,
  );
  await waitForAnswer(page);
  await expect(lastAnswer(page).locator("script, img, iframe, style")).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
  const hrefs = await lastAnswer(page).locator("a[href]").evaluateAll((links) => links.map((link) => link.getAttribute("href")));
  for (const href of hrefs) expect(href).toMatch(/^(https?:|mailto:)/);
  await context.close();
});

test("material attached by a workspace reaches the model and is stored with the message", async ({ browser }) => {
  needsModel();
  const { context, owner } = await signedInContext(browser, "chat-context");
  const page = await context.newPage();
  await page.goto("/app");
  // What openChatWithContext() leaves behind before it navigates.
  await page.evaluate(() =>
    sessionStorage.setItem(
      "nythra.chat.attach",
      JSON.stringify({
        workspace: "shield",
        context: {
          title: "Site Check of example.org",
          items: [{ label: "Finding 1", body: "The Strict-Transport-Security header is missing on every page." }],
        },
        prompt: "Which header does the attached report say is missing? Answer in one short sentence.",
      }),
    ),
  );
  await page.goto("/app/chat?attach=1");
  await expect(page.getByTestId("pending-attachment")).toContainText("Attached from Shield: Site Check of example.org");
  await expect(page.getByLabel("Message", { exact: true })).toHaveValue(/Which header/);
  await page.getByRole("button", { name: "Send" }).click();
  await waitForAnswer(page);
  await expect(page.getByTestId("pending-attachment")).toHaveCount(0);
  await expect(lastAnswer(page)).toContainText(/Strict-Transport-Security|HSTS/i);
  await expect(page.getByTestId("user-message").getByText("Attached from Shield: Site Check of example.org")).toBeVisible();

  const [stored] = d1<{ workspace: string; context: string }>(
    `SELECT workspace, context FROM messages WHERE owner = ${sqlString(owner)} AND role = 'user'`,
  );
  expect(stored!.workspace).toBe("shield");
  expect(JSON.parse(stored!.context).title).toBe("Site Check of example.org");
  // The attachment is used once: a reload does not attach it again.
  await page.goto("/app/chat?attach=1");
  await expect(page.getByTestId("pending-attachment")).toHaveCount(0);
  await context.close();
});

async function seedConversation(owner: string, title: string) {
  const id = `seed${Date.now()}${Math.floor(Math.random() * 1000)}`;
  const now = Date.now();
  d1(
    `INSERT INTO conversations (id, owner, title, workspace, created_at, updated_at) VALUES (${sqlString(id)}, ${sqlString(owner)}, ${sqlString(title)}, NULL, ${now}, ${now})`,
  );
  d1(
    `INSERT INTO messages (id, conversation_id, owner, role, content, status, created_at) VALUES (${sqlString(`${id}u`)}, ${sqlString(id)}, ${sqlString(owner)}, 'user', 'Hello there', 'complete', ${now})`,
  );
  return id;
}

test("conversations can be renamed and deleted, and only by their owner", async ({ browser }) => {
  const owner = await signedInContext(browser, "chat-owner");
  const stranger = await signedInContext(browser, "chat-stranger");
  const keep = await seedConversation(owner.owner, "Trip ideas");
  const gone = await seedConversation(owner.owner, "Old draft");

  // Someone else cannot read, rename or delete it.
  const headers = { Origin: BASE_URL };
  expect((await stranger.context.request.get(`/api/conversations/${keep}`)).status()).toBe(404);
  expect((await stranger.context.request.patch(`/api/conversations/${keep}`, { headers, data: { title: "Mine now" } })).status()).toBe(404);
  expect((await stranger.context.request.delete(`/api/conversations/${keep}`, { headers, data: {} })).status()).toBe(404);
  expect((await stranger.context.request.post("/api/chat", { headers, data: { message: "hi", conversationId: keep } })).status()).toBe(404);
  expect((await stranger.context.request.post("/api/chat", { headers, data: { regenerateOf: `${keep}u` } })).status()).toBe(404);
  // Another browser has its own, empty list.
  expect(((await (await stranger.context.request.get("/api/conversations")).json()) as { conversations: unknown[] }).conversations).toEqual([]);

  const page = await owner.context.newPage();
  await page.goto("/app/chat");
  const list = page.getByTestId("conversation-list");
  await expect(list.getByRole("button", { name: "Trip ideas", exact: true })).toBeVisible();

  // Rename and Delete take no room until the row is hovered (or focused), like a person with a mouse sees them.
  await list.getByRole("button", { name: "Trip ideas", exact: true }).hover();
  await list.getByRole("button", { name: "Rename Trip ideas" }).click();
  await page.getByLabel("New title").fill("Lisbon trip");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(list.getByRole("button", { name: "Lisbon trip", exact: true })).toBeVisible();
  expect(d1<{ title: string }>(`SELECT title FROM conversations WHERE id = ${sqlString(keep)}`)[0]!.title).toBe("Lisbon trip");

  await list.getByRole("button", { name: "Lisbon trip", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`c=${keep}`));
  await expect(page.getByRole("heading", { name: "Lisbon trip" })).toBeVisible();
  await expect(page.getByTestId("user-message")).toHaveText("Hello there");

  await list.getByRole("button", { name: "Old draft", exact: true }).hover();
  await list.getByRole("button", { name: "Delete Old draft" }).click();
  await list.getByRole("group", { name: "Delete Old draft?" }).getByRole("button", { name: "Delete" }).click();
  await expect(list.getByRole("button", { name: "Old draft", exact: true })).toHaveCount(0);
  expect(d1(`SELECT id FROM conversations WHERE id = ${sqlString(gone)}`)).toEqual([]);
  expect(d1(`SELECT id FROM messages WHERE conversation_id = ${sqlString(gone)}`)).toEqual([]);
  expect(d1(`SELECT id FROM conversations WHERE id = ${sqlString(keep)}`)).toHaveLength(1);
  await owner.context.close();
  await stranger.context.close();
});

test("bad requests are refused before any model call", async ({ browser }) => {
  const { context } = await signedInContext(browser, "chat-bad");
  const guest: BrowserContext = await guestContext(browser);
  const headers = { Origin: BASE_URL };
  const ledgerBefore = d1<{ n: number }>("SELECT COUNT(*) AS n FROM ledger")[0]!.n;
  const cases: [BrowserContext, unknown, number][] = [
    [context, { message: "" }, 400],
    [context, { message: "x".repeat(8001) }, 400],
    [context, { message: "hi", workspace: "nope" }, 400],
    [context, { message: "hi", context: { title: "t", items: [] } }, 400],
    [guest, {}, 400],
    [guest, { regenerateOf: "not-a-message" }, 404],
  ];
  for (const [who, data, status] of cases) {
    const response = await who.request.post("/api/chat", { headers, data });
    expect(response.status(), JSON.stringify(data).slice(0, 80)).toBe(status);
  }
  // Without a same-origin JSON request the chat endpoint is closed (CSRF guard).
  expect((await context.request.post("/api/chat", { headers: { Origin: "https://evil.example" }, data: { message: "hi" } })).status()).toBe(403);
  expect(d1<{ n: number }>("SELECT COUNT(*) AS n FROM ledger")[0]!.n).toBe(ledgerBefore);
  expect(d1("SELECT subject FROM quota_usage WHERE count > 0")).toEqual([]);
  await context.close();
  await guest.close();
});

test("deleting everything from this browser removes its conversations and messages", async ({ browser }) => {
  const { context, owner } = await signedInContext(browser, "chat-delete");
  await seedConversation(owner, "Private notes");
  expect(d1(`SELECT id FROM messages WHERE owner = ${sqlString(owner)}`)).toHaveLength(1);
  const response = await context.request.post("/api/browser/delete", { headers: { Origin: BASE_URL }, data: { confirm: "DELETE" } });
  expect(response.status()).toBe(200);
  expect(d1(`SELECT id FROM conversations WHERE owner = ${sqlString(owner)}`)).toEqual([]);
  expect(d1(`SELECT id FROM messages WHERE owner = ${sqlString(owner)}`)).toEqual([]);
  await context.close();
});
