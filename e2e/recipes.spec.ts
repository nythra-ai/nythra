import { expect, test, type Browser } from "@playwright/test";
import { BASE_URL, d1, hasProviderKey, sqlString, uniqueIp, useClientIp, visitor } from "./support/auth";

async function browserWithNythra(browser: Browser) {
  const ip = uniqueIp();
  const context = await browser.newContext();
  await useClientIp(context, ip);
  const owner = await visitor(context, ip);
  return { context, owner, page: await context.newPage() };
}

const count = (table: string, owner: string) => d1<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table} WHERE owner = ${sqlString(owner)}`)[0]!.n;

test("ready-made recipes fill Research Desk, Chat, Watchers and Visibility Check, and start nothing", async ({ browser }) => {
  const { context, owner, page } = await browserWithNythra(browser);
  await page.goto("/app/recipes");
  await expect(page.getByTestId("built-in-recipe")).toHaveCount(12);

  // Research: the blanks become fields; the question arrives in the box, nothing is planned.
  const compare = page.locator('[data-recipe="compare-two"]');
  await compare.getByRole("button", { name: "Use this recipe" }).click();
  const open = compare.getByRole("button", { name: "Open in Research Desk" });
  await expect(open).toBeDisabled();
  await compare.getByLabel("First option").fill("Postgres");
  await compare.getByLabel("Second option").fill("SQLite");
  await compare.getByLabel("Who it is for").fill("a small web app on one server");
  await open.click();
  await expect(page).toHaveURL(/\/app\/research\?recipe=1$/);
  await expect(page.getByLabel("Your question")).toHaveValue(
    "How do Postgres and SQLite compare on cost, features and known problems, for a small web app on one server?",
  );
  expect(count("tasks", owner)).toBe(0);
  // The hand-over is used once: reloading does not fill the box again.
  await page.reload();
  await expect(page.getByRole("button", { name: "Plan the research" })).toBeVisible();
  await expect(page.getByLabel("Your question")).toHaveValue("");

  // Chat: a recipe without blanks opens at once with the prompt in the message box, not sent.
  await page.goto("/app/recipes");
  await page.locator('[data-recipe="action-items"]').getByRole("button", { name: "Use this recipe" }).click();
  await expect(page).toHaveURL(/\/app\/chat\?recipe=1$/);
  await expect(page.getByLabel("Message", { exact: true })).toHaveValue(/^List every action item in the notes I paste below/);
  await expect(page.getByTestId("user-message")).toHaveCount(0);

  // Watchers: a weekly Trend Briefing with its topics, waiting for "Plan the watcher".
  await page.goto("/app/recipes");
  const briefing = page.locator('[data-recipe="trend-briefing"]');
  await briefing.getByRole("button", { name: "Use this recipe" }).click();
  await briefing.getByLabel("Topics (2 to 5, one per line)").fill("solar power\nheat pumps");
  await briefing.getByRole("button", { name: "Open in Watchers" }).click();
  await expect(page).toHaveURL(/\/app\/watchers\?recipe=1$/);
  await expect(page.getByLabel("Trend Briefing (several news topics)")).toBeChecked();
  await expect(page.getByLabel(/Topics \(2 to 5, one per line\)/)).toHaveValue("solar power\nheat pumps");
  await expect(page.getByLabel("How often")).toHaveValue("weekly");
  expect(count("watchers", owner)).toBe(0);

  // Visibility Check: the address is filled, the check waits for its button.
  await page.goto("/app/recipes");
  const visibility = page.locator('[data-recipe="ai-ready"]');
  await visibility.getByRole("button", { name: "Use this recipe" }).click();
  await visibility.getByLabel("Your site address").fill("https://example.com");
  await visibility.getByRole("button", { name: "Open in Visibility Check" }).click();
  await expect(page).toHaveURL(/\/app\/visibility\?recipe=1$/);
  await expect(page.locator("#visibility-url")).toHaveValue("https://example.com");
  await context.close();
});

test("your own recipes: write, use with blanks, edit, delete, save from Research Desk; kept per browser", async ({ browser }) => {
  const { context, owner, page } = await browserWithNythra(browser);
  await page.goto("/app/recipes");
  await expect(page.getByTestId("recipe-count")).toHaveText("0 of 30");

  await page.getByRole("button", { name: "New recipe" }).click();
  await page.getByLabel("Name").fill("Tool comparison");
  await page.getByLabel("Opens in").selectOption("research");
  await page.getByLabel("The question").fill("How do {first tool} and {second tool} compare on price and privacy?");
  await expect(page.getByTestId("recipe-editor")).toContainText("Blanks: {first tool}, {second tool}.");
  await page.getByRole("button", { name: "Save recipe" }).click();
  const mine = page.getByTestId("my-recipe");
  await expect(mine).toHaveCount(1);
  await expect(page.getByTestId("recipe-count")).toHaveText("1 of 30");
  expect(d1<{ title: string; target: string }>(`SELECT title, target FROM recipes WHERE owner = ${sqlString(owner)}`)).toEqual([
    { title: "Tool comparison", target: "research" },
  ]);

  // Use: fill the blanks, the filled question arrives in Research Desk.
  await mine.getByRole("button", { name: "Use" }).click();
  await mine.getByLabel("First tool").fill("Signal");
  await mine.getByLabel("Second tool").fill("WhatsApp");
  await mine.getByRole("button", { name: "Open in Research Desk" }).click();
  await expect(page.getByLabel("Your question")).toHaveValue("How do Signal and WhatsApp compare on price and privacy?");

  // Save as a recipe from Research Desk.
  await page.getByLabel("Your question").fill("What are the newest rules for drones in the EU?");
  await page.getByRole("button", { name: "Save as a recipe" }).click();
  await expect(page.getByTestId("recipe-saved")).toContainText("Saved to your recipes");
  await page.goto("/app/recipes");
  await expect(mine).toHaveCount(2);
  await expect(mine.first()).toContainText("What are the newest rules for drones in the EU?");

  // Edit: turn it into a chat recipe with a blank.
  await mine.first().getByRole("button", { name: "Edit" }).click();
  await page.getByLabel("Opens in").selectOption("chat");
  await page.getByLabel("The question").fill("Explain the newest rules for {topic} in the EU in five bullet points.");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(mine.first()).toContainText("Chat");
  await mine.first().getByRole("button", { name: "Use" }).click();
  await mine.first().getByLabel("Topic").fill("drones");
  await mine.first().getByRole("button", { name: "Open in Chat" }).click();
  await expect(page.getByLabel("Message", { exact: true })).toHaveValue("Explain the newest rules for drones in the EU in five bullet points.");

  // Delete.
  await page.goto("/app/recipes");
  await mine.first().getByRole("button", { name: "Delete" }).click();
  await expect(mine).toHaveCount(1);

  // The server checks recipes too, and another browser sees none of them.
  const bad = await context.request.post("/api/recipes", { headers: { Origin: BASE_URL }, data: { title: "x", target: "shield", template: "Something long enough" } });
  expect(bad.status()).toBe(400);
  const other = await browserWithNythra(browser);
  expect((await (await other.context.request.get("/api/recipes")).json()).recipes).toEqual([]);
  const theirs = d1<{ id: string }>(`SELECT id FROM recipes WHERE owner = ${sqlString(owner)}`)[0]!.id;
  expect((await other.context.request.delete(`/api/recipes/${theirs}`, { headers: { Origin: BASE_URL }, data: {} })).status()).toBe(404);
  await other.context.close();

  // At most 30 per browser, counted in the same statement as the insert.
  const saves = await Promise.all(
    Array.from({ length: 31 }, (_, n) =>
      context.request.post("/api/recipes", { headers: { Origin: BASE_URL }, data: { title: `Recipe ${n}`, target: "chat", template: `Question number ${n} for the limit` } }),
    ),
  );
  expect(saves.filter((response) => response.status() === 201)).toHaveLength(29);
  expect(saves.filter((response) => response.status() === 409)).toHaveLength(2);
  expect(count("recipes", owner)).toBe(30);

  // Delete everything removes them.
  expect((await context.request.post("/api/browser/delete", { headers: { Origin: BASE_URL }, data: { confirm: "DELETE" } })).status()).toBe(200);
  expect(count("recipes", owner)).toBe(0);
  await context.close();
});

test("What Nythra remembers: notes the person writes go with chat questions, can be switched off, edited and forgotten", async ({ browser }) => {
  test.skip(!hasProviderKey("OPENROUTER_API_KEY"), "OPENROUTER_API_KEY is not set");
  test.setTimeout(150_000);
  d1("DELETE FROM quota_usage");
  d1("DELETE FROM budget_days");
  const { context, owner, page } = await browserWithNythra(browser);

  await page.goto("/app/account");
  const panel = page.locator("#memory");
  await expect(panel.getByText("No notes yet.")).toBeVisible();
  await panel.getByLabel(/Add a note/).fill("My bakery is called Larkspur Loaves and it is in Porto.");
  await panel.getByRole("button", { name: "Remember this" }).click();
  await expect(panel.getByTestId("memory-note")).toHaveCount(1);
  await expect(panel.getByTestId("memory-toggle")).toBeChecked();

  // Chat uses the note, and says so under the answer.
  await page.goto("/app/chat");
  await page.getByLabel("Message", { exact: true }).fill("In which city is my bakery, and what is it called? Answer in one short sentence.");
  await page.getByRole("button", { name: "Send" }).click();
  const answer = page.getByTestId("answer").last();
  await expect(answer).toHaveAttribute("data-status", "complete", { timeout: 60_000 });
  await expect(answer).toContainText("Porto");
  await expect(answer).toContainText("Larkspur");
  await expect(answer.getByTestId("answer-memories")).toHaveText("Used 1 note from What Nythra remembers");

  // "Remember this" on a message: the person edits the note before it is kept.
  await page.getByTestId("user-message").last().hover();
  await page.getByRole("button", { name: "Remember this" }).click();
  await page.getByLabel("Note to remember").fill("I prefer answers in metric units.");
  await page.getByRole("button", { name: "Save note" }).click();
  await expect(page.getByTestId("remembered")).toBeVisible();
  expect(count("memories", owner)).toBe(2);

  // Switched off: the notes stay, but chat no longer sends them.
  await page.goto("/app/account");
  await expect(panel.getByTestId("memory-note")).toHaveCount(2);
  await panel.getByTestId("memory-toggle").uncheck();
  await expect(panel.getByTestId("memory-toggle")).not.toBeChecked();
  await page.goto("/app/chat");
  await page.getByLabel("Message", { exact: true }).fill("Reply with just the word ready.");
  await page.getByRole("button", { name: "Send" }).click();
  const second = page.getByTestId("answer").last();
  await expect(second).toHaveAttribute("data-status", "complete", { timeout: 60_000 });
  await expect(second.getByTestId("answer-memories")).toHaveCount(0);

  // Edit and forget.
  await page.goto("/app/account");
  await panel.getByTestId("memory-note").first().getByRole("button", { name: "Edit" }).click();
  await panel.getByLabel("Edit note").fill("My bakery is called Larkspur Loaves, in Porto, Portugal.");
  await panel.getByRole("button", { name: "Save" }).click();
  await expect(panel.getByTestId("memory-note").first()).toContainText("Porto, Portugal.");
  await panel.getByTestId("memory-note").last().getByRole("button", { name: "Forget" }).click();
  await expect(panel.getByTestId("memory-note")).toHaveCount(1);
  expect(d1<{ use_memory: number }>(`SELECT use_memory FROM browser_prefs WHERE owner = ${sqlString(owner)}`)[0]!.use_memory).toBe(0);

  // Delete everything removes the notes.
  expect((await context.request.post("/api/browser/delete", { headers: { Origin: BASE_URL }, data: { confirm: "DELETE" } })).status()).toBe(200);
  expect(count("memories", owner)).toBe(0);
  await context.close();
});
