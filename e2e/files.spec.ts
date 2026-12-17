import { readFileSync } from "node:fs";
import path from "node:path";
import ExcelJS from "exceljs";
import { expect, test, type Browser, type Page, type Request } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import { d1, hasProviderKey, sqlString, uniqueIp, useClientIp , visitor } from "./support/auth";

// Real files (e2e/fixtures/files, invented example data), opened in real Chrome; questions use the real model.
test.describe.configure({ retries: 1, timeout: 180_000 });

const FILES = path.join(__dirname, "fixtures/files");
const fixture = (name: string) => path.join(FILES, name);

function resetDay() {
  d1("DELETE FROM rate_limits");
  d1("DELETE FROM quota_usage");
  d1("DELETE FROM budget_days");
  d1("DELETE FROM settings");
}
test.beforeEach(() => resetDay());
test.afterAll(() => resetDay());

const needsModel = () => test.skip(!hasProviderKey("OPENROUTER_API_KEY"), "OPENROUTER_API_KEY is not set");

/** The example orders, read independently of File Lab: plain splitting of the CSV text. */
const orders = readFileSync(fixture("example-orders.csv"), "utf8")
  .trim()
  .split(/\r?\n/)
  .slice(1)
  .map((line) => line.split(","))
  .map(([id, region, product, quantity, price, amount, date]) => ({ id: id!, region: region!, product: product!, quantity: Number(quantity), price: Number(price), amount: Number(amount), date: date! }));

async function signedIn(browser: Browser, label: string) {
  void label;
  const ip = uniqueIp();
  const context = await browser.newContext({ acceptDownloads: true });
  await useClientIp(context, ip);
  const owner = await visitor(context, ip);
  const page = await context.newPage();
  // Every request body the page sends, to prove what does and does not leave the browser.
  const bodies: { url: string; body: string }[] = [];
  page.on("request", (request: Request) => bodies.push({ url: request.url(), body: request.postData() ?? "" }));
  await page.goto("/app/files");
  await expect(page.getByRole("heading", { name: "File Lab" })).toBeVisible();
  return { context, page, bodies, owner };
}

async function openFile(page: Page, name: string, kind: string) {
  await page.getByTestId("file-input").setInputFiles(fixture(name));
  await expect(page.locator(`[data-testid="file-view"][data-kind="${kind}"]`)).toBeVisible({ timeout: 30_000 });
}

test("every format opens in the browser", async ({ browser }) => {
  const { context, page, bodies } = await signedIn(browser, "files-formats");
  const content = page.getByTestId("file-content");
  const show = async () => {
    const tab = page.getByRole("tab", { name: "Content" });
    await tab.click();
  };

  await openFile(page, "example-orders.csv", "csv");
  await show();
  await expect(content.locator("td", { hasText: "ORD-020" })).toBeVisible();
  await expect(content).toContainText("example-orders · 40 rows");
  await expect(page.getByTestId("file-summary")).toContainText("CSV table");

  await openFile(page, "example-orders.xlsx", "xlsx");
  await show();
  await expect(page.getByTestId("table-preview")).toHaveCount(2);
  await expect(content).toContainText("Orders · 40 rows");
  await expect(page.getByText("Formulas are read as the values Excel last saved with them.")).toBeVisible();

  await openFile(page, "example-plan.docx", "docx");
  await show();
  await expect(content).toContainText("The total budget is 40,000 euros");

  await openFile(page, "example-slides.pptx", "pptx");
  await show();
  await expect(content).toContainText("Slide 2");
  await expect(content).toContainText("Orders grew in the North region.");

  await openFile(page, "example-notes.pdf", "pdf");
  await show();
  await expect(content).toContainText("Page 2");
  await expect(content).toContainText("The tallest sunflower measured 3.2 metres.");

  await openFile(page, "example-notes.txt", "txt");
  await show();
  await expect(content).toContainText("The pond in the east garden is 14 metres across.");

  // Six files opened, six uploads counted; none of their content was sent anywhere.
  await expect(page.getByTestId("quota-uploads")).toHaveText("4 of 10");
  for (const marker of ["ORD-040", "40,000 euros", "Orders grew", "3.2 metres", "14 metres"]) {
    expect(bodies.filter((entry) => entry.body.includes(marker)), marker).toEqual([]);
  }
  await context.close();
});

test("number questions are answered by code, exactly, with a chart and exports that open", async ({ browser }) => {
  needsModel();
  const { context, page, bodies } = await signedIn(browser, "files-numbers");
  await openFile(page, "example-orders.csv", "csv");

  // One number: computed over all 40 rows, equal to an independent sum.
  await page.getByLabel("Your question about “example-orders”").fill("What is the total Amount for orders in the North region?");
  await page.getByRole("button", { name: "Work it out" }).click();
  const value = page.getByTestId("answer-value");
  await expect(value).toBeVisible({ timeout: 60_000 });
  const north = orders.filter((order) => order.region === "North").reduce((sum, order) => sum + order.amount, 0);
  expect(Number(await value.getAttribute("data-value"))).toBe(north);
  await expect(page.getByTestId("answer-formula")).toContainText(/SUM\(Amount\) WHERE Region = "north"/i);

  // What the AI received: the question, column names and at most five rows (the first five).
  const sent = bodies.filter((entry) => entry.url.endsWith("/api/files/query")).map((entry) => JSON.parse(entry.body));
  expect(sent).toHaveLength(1);
  expect(sent[0].table.sample.length).toBeLessThanOrEqual(5);
  expect(sent[0].table.sample.map((row: unknown[]) => row[0])).toEqual(["ORD-001", "ORD-002", "ORD-003", "ORD-004", "ORD-005"]);
  expect(bodies.filter((entry) => entry.body.includes("ORD-040"))).toEqual([]);
  await page.getByTestId("numbers-answer").getByText("What was sent to the AI").click();
  await expect(page.getByTestId("numbers-answer").getByTestId("sent-to-ai")).toContainText('"rowCount": 40');

  // A grouped answer: a table, a chart, and every export.
  await page.getByLabel("Your question about “example-orders”").fill("Total Amount by Region, highest first");
  await page.getByRole("button", { name: "Work it out" }).click();
  const table = page.getByTestId("answer-table");
  await expect(table).toBeVisible({ timeout: 60_000 });
  const expected = ["North", "South", "East", "West"]
    .map((region) => ({ region, total: orders.filter((order) => order.region === region).reduce((sum, order) => sum + order.amount, 0) }))
    .sort((a, b) => b.total - a.total);
  const shown = await table.locator("tbody tr").evaluateAll((rows) => rows.map((row) => [...row.querySelectorAll("td")].map((cell) => cell.getAttribute("data-value"))));
  expect(shown.map(([region, total]) => [region, Number(total)])).toEqual(expected.map((row) => [row.region, row.total]));
  await expect(page.getByTestId("answer-chart").locator("rect[data-value]")).toHaveCount(4);

  const save = async (name: string) => {
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name }).click()]);
    const file = test.info().outputPath(download.suggestedFilename());
    await download.saveAs(file);
    return file;
  };
  const csv = readFileSync(await save("Download CSV"), "utf8").trim().split(/\r?\n/).map((line) => line.split(","));
  expect(csv.slice(1).map(([region, total]) => [region, Number(total)])).toEqual(expected.map((row) => [row.region, row.total]));
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(await save("Download Excel"));
  const sheet = workbook.worksheets[0]!;
  expect(sheet.getRow(2).getCell(1).value).toBe(expected[0]!.region);
  expect(sheet.getRow(2).getCell(2).value).toBe(expected[0]!.total);
  const png = readFileSync(await save("Chart as PNG"));
  expect(png.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  expect(readFileSync(await save("Chart as SVG"), "utf8")).toContain("<svg");
  expect(readFileSync(await save("Summary as Markdown"), "utf8")).toContain("GROUP BY Region");
  const pdf = await PDFDocument.load(readFileSync(await save("Summary as PDF")));
  expect(pdf.getPageCount()).toBeGreaterThan(0);

  // The same question on the Excel version of the data gives the same number.
  await openFile(page, "example-orders.xlsx", "xlsx");
  await page.getByLabel("Your question about “Orders”").fill("What is the total Amount for orders in the North region?");
  await page.getByRole("button", { name: "Work it out" }).click();
  await expect(page.getByTestId("answer-value")).toHaveAttribute("data-value", String(north), { timeout: 60_000 });
  await context.close();
});

test("comparing two documents and two tables shows the real differences", async ({ browser }) => {
  const { context, page } = await signedIn(browser, "files-compare");
  await openFile(page, "example-plan.docx", "docx");
  await page.getByRole("tab", { name: "Compare with another file" }).click();
  await page.getByTestId("compare-input").setInputFiles(fixture("example-plan-v2.docx"));
  const text = page.getByTestId("compare-text");
  await expect(text).toBeVisible();
  await expect(page.getByTestId("line-removed")).toHaveText([
    "− The total budget is 40,000 euros, including furniture and the first month of rent.",
    "− The café opens on 1 May 2026. Building work takes six weeks before that.",
  ]);
  await expect(page.getByTestId("line-added")).toHaveText([
    "+ The total budget is 45,000 euros, including furniture and the first month of rent.",
    "+ The café opens on 15 May 2026. Building work takes six weeks before that.",
  ]);
  await expect(page.getByTestId("number-change").first()).toContainText("40,000 → 45,000");
  // The menu table did not change.
  await expect(page.getByTestId("compare-tables")).toContainText("0 changed values");

  await openFile(page, "example-orders.csv", "csv");
  await page.getByRole("tab", { name: "Compare with another file" }).click();
  await page.getByTestId("compare-input").setInputFiles(fixture("example-orders-v2.csv"));
  await expect(page.getByTestId("cell-change")).toHaveCount(3);
  await expect(page.getByTestId("cell-change").first()).toContainText("ORD-005");
  await expect(page.getByTestId("compare-tables")).toContainText("Only in example-orders-v2.csv: ORD-041");
  await context.close();
});

test("a question about the text sends only the parts shown, after the person approves", async ({ browser }) => {
  needsModel();
  const { context, page, bodies } = await signedIn(browser, "files-ask");
  await openFile(page, "example-plan.docx", "docx");
  await page.getByRole("tab", { name: "Ask about the text" }).click();
  await page.getByLabel("Your question about the text").fill("What is the total budget?");
  await page.getByRole("button", { name: "Find the relevant parts" }).click();
  const passages = page.getByTestId("passage");
  await expect(passages.first()).toContainText("40,000 euros");
  // Nothing has been sent yet.
  expect(bodies.filter((entry) => entry.body.includes("40,000"))).toEqual([]);

  await page.getByRole("button", { name: "Send these to Nythra" }).click();
  await expect(page).toHaveURL(/\/app\/chat\?attach=1/);
  await expect(page.getByTestId("pending-attachment")).toContainText("Attached from File Lab: example-plan.docx");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByTestId("answer").last()).toHaveAttribute("data-status", "complete", { timeout: 60_000 });
  await expect(page.getByTestId("answer").last()).toContainText(/40[,.]?000/);
  // What went out is the shown passages, not the whole document.
  const chat = bodies.filter((entry) => entry.url.endsWith("/api/chat")).map((entry) => JSON.parse(entry.body));
  expect(chat).toHaveLength(1);
  const sentText = JSON.stringify(chat[0].context);
  expect(sentText).toContain("40,000 euros");
  expect(sentText.length).toBeLessThan(readFileSync(fixture("example-plan.docx")).length);
  await context.close();
});

test("an answer about a PDF cites the page it used, and the citation opens that page's text", async ({ browser }) => {
  needsModel();
  const { context, page } = await signedIn(browser, "files-cite");
  await openFile(page, "example-notes.pdf", "pdf");
  await page.getByRole("tab", { name: "Ask about the text" }).click();
  await page.getByLabel("Your question about the text").fill("How tall was the tallest sunflower?");
  await page.getByRole("button", { name: "Find the relevant parts" }).click();
  await expect(page.getByTestId("passage").first()).toContainText("Page 2");
  await page.getByRole("button", { name: "Send these to Nythra" }).click();
  await page.getByRole("button", { name: "Send" }).click();
  const answer = page.getByTestId("answer").last();
  await expect(answer).toHaveAttribute("data-status", "complete", { timeout: 60_000 });
  // The model cites the page it took the figure from; the app turns that into a button.
  const cite = answer.getByTestId("cite").filter({ hasText: "Page 2" }).first();
  await expect(cite).toBeVisible();
  await expect(answer.getByTestId("cite-missing")).toHaveCount(0);
  await cite.click();
  await expect(answer.getByTestId("cite-source")).toContainText("The tallest sunflower measured 3.2 metres.");
  await answer.getByTestId("cite-source").getByRole("button", { name: "Close" }).click();
  await expect(answer.getByTestId("cite-source")).toHaveCount(0);
  await context.close();
});

test("files that are too large, renamed or scanned are refused honestly", async ({ browser }) => {
  const { context, page } = await signedIn(browser, "files-refuse");
  const error = page.getByTestId("file-error");

  await page.getByTestId("file-input").setInputFiles({ name: "big.csv", mimeType: "text/csv", buffer: Buffer.alloc(10 * 1024 * 1024 + 1, "a") });
  await expect(error).toHaveText("This file is larger than 10 MB, the most File Lab opens.");

  await page.getByTestId("file-input").setInputFiles(fixture("fake-orders.xlsx"));
  await expect(error).toHaveText("This file is named .xlsx, but its content is a PDF file. It was not opened.");

  await page.getByTestId("file-input").setInputFiles({ name: "tool.exe", mimeType: "application/octet-stream", buffer: Buffer.from("MZ\u0000\u0000binary") });
  await expect(error).toContainText("File Lab opens PDF, Word (.docx), Excel (.xlsx), CSV, PowerPoint (.pptx) and text files, not .exe.");

  // Refused before anything is counted.
  await expect(page.getByTestId("quota-uploads")).toHaveText("10 of 10");

  await page.getByTestId("file-input").setInputFiles(fixture("example-scan.pdf"));
  await expect(error).toHaveText("This PDF has no text layer (1 page of images, probably a scan). Reading scanned PDFs is not supported yet.");
  await context.close();
});

test("File Lab keeps to the daily uploads, and the API refuses whole tables", async ({ browser }) => {
  const { context, page, owner } = await signedIn(browser, "files-quota");
  d1(`INSERT INTO quota_usage (subject, kind, day, count) VALUES (${sqlString(owner)}, 'uploads', '${new Date().toISOString().slice(0, 10)}', 10)`);
  await page.getByTestId("file-input").setInputFiles(fixture("example-orders.csv"));
  await expect(page.getByTestId("file-error")).toContainText("You have used all 10 file uploads for today.");
  await expect(page.getByTestId("file-view")).toHaveCount(0);

  // The question endpoint takes at most five sample rows, so a whole table cannot be sent through it.
  const status = await page.evaluate(
    async (rows) =>
      (
        await fetch("/api/files/query", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ question: "total?", table: { name: "t", columns: [{ name: "A", type: "number" }], sample: rows, rowCount: 6 } }),
        })
      ).status,
    [[1], [2], [3], [4], [5], [6]],
  );
  expect(status).toBe(400);
  await context.close();
});
