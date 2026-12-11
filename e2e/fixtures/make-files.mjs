// Generates File Lab's test files: real PDF, Word, Excel, CSV, PowerPoint and text files.
// The data is invented example data, made for automated tests and labelled as such (see files/README.md).
//
//   node e2e/fixtures/make-files.mjs
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ExcelJS from "exceljs";
import PptxGenJS from "pptxgenjs";
import { Document, Packer, Paragraph, HeadingLevel, Table, TableRow, TableCell, TextRun } from "docx";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "files");
mkdirSync(dir, { recursive: true });
const out = (name, data) => writeFileSync(path.join(dir, name), data);

/* ---------- orders: one deterministic example table ---------- */
const regions = ["North", "South", "East", "West"];
const products = ["Tea", "Coffee", "Cocoa"];
const prices = { Tea: 3.5, Coffee: 4.25, Cocoa: 5.1 };
export const orders = Array.from({ length: 40 }, (_, i) => {
  const product = products[i % 3];
  const quantity = ((i * 7) % 13) + 1;
  return {
    id: `ORD-${String(i + 1).padStart(3, "0")}`,
    region: regions[(i * 3) % 4],
    product,
    quantity,
    price: prices[product],
    amount: Math.round(quantity * prices[product] * 100) / 100,
    date: `2026-0${1 + Math.floor(i / 14)}-${String((i % 14) * 2 + 1).padStart(2, "0")}`,
  };
});

const csvHeader = "Order ID,Region,Product,Quantity,Unit price,Amount,Date";
const csvRows = orders.map((o) => [o.id, o.region, o.product, o.quantity, o.price, o.amount.toFixed(2), o.date].join(","));
out("example-orders.csv", [csvHeader, ...csvRows].join("\r\n") + "\r\n");

// Version 2: three amounts changed, one order added.
const v2 = orders.map((o) => ({ ...o }));
v2[4].amount = 99.99;
v2[9].amount = 12.5;
v2[20].quantity = 2;
v2.push({ id: "ORD-041", region: "North", product: "Tea", quantity: 3, price: 3.5, amount: 10.5, date: "2026-03-30" });
out(
  "example-orders-v2.csv",
  [csvHeader, ...v2.map((o) => [o.id, o.region, o.product, o.quantity, o.price, o.amount.toFixed(2), o.date].join(","))].join("\r\n") + "\r\n",
);

/* ---------- Excel ---------- */
const workbook = new ExcelJS.Workbook();
workbook.creator = "Nythra tests";
const sheet = workbook.addWorksheet("Orders");
sheet.columns = [
  { header: "Order ID", key: "id", width: 10 },
  { header: "Region", key: "region", width: 10 },
  { header: "Product", key: "product", width: 10 },
  { header: "Quantity", key: "quantity", width: 10 },
  { header: "Unit price", key: "price", width: 10 },
  { header: "Amount", key: "amount", width: 10 },
  { header: "Date", key: "date", width: 12 },
];
orders.forEach((o, index) => {
  const row = sheet.addRow({ ...o, date: new Date(`${o.date}T00:00:00Z`) });
  // Amount as a formula with its saved value, like a real spreadsheet.
  row.getCell("amount").value = { formula: `D${index + 2}*E${index + 2}`, result: o.amount };
});
sheet.getColumn("date").numFmt = "yyyy-mm-dd";
const notes = workbook.addWorksheet("Notes");
notes.addRow(["Note"]);
notes.addRow(["Invented example data for Nythra's automated tests."]);
out("example-orders.xlsx", Buffer.from(await workbook.xlsx.writeBuffer()));

/* ---------- Word ---------- */
function plan(budget, launch, owner) {
  return new Document({
    sections: [
      {
        children: [
          new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun("Garden café plan (example document)")] }),
          new Paragraph("This is an invented example document, made for Nythra's automated tests."),
          new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun("Budget")] }),
          new Paragraph(`The total budget is ${budget} euros, including furniture and the first month of rent.`),
          new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun("Timeline")] }),
          new Paragraph(`The café opens on ${launch}. Building work takes six weeks before that.`),
          new Paragraph(`The project owner is ${owner}.`),
          new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun("Menu")] }),
          new Paragraph("The menu starts with tea, coffee and cocoa, and three kinds of cake baked every morning."),
          new Table({
            rows: [
              ["Item", "Price"],
              ["Tea", "3.50"],
              ["Coffee", "4.25"],
              ["Cocoa", "5.10"],
            ].map((cells) => new TableRow({ children: cells.map((text) => new TableCell({ children: [new Paragraph(text)] })) })),
          }),
        ],
      },
    ],
  });
}
out("example-plan.docx", await Packer.toBuffer(plan("40,000", "1 May 2026", "Mira Holt")));
out("example-plan-v2.docx", await Packer.toBuffer(plan("45,000", "15 May 2026", "Mira Holt")));

/* ---------- PowerPoint ---------- */
const deck = new PptxGenJS();
deck.title = "Example deck";
const s1 = deck.addSlide();
s1.addText("Quarterly review (example deck)", { x: 0.5, y: 0.5, w: 9, h: 1, fontSize: 28 });
s1.addText("Invented example slides for Nythra's automated tests.", { x: 0.5, y: 1.6, w: 9, h: 0.6, fontSize: 16 });
const s2 = deck.addSlide();
s2.addText("Highlights", { x: 0.5, y: 0.4, w: 9, h: 0.8, fontSize: 24 });
s2.addText("Orders grew in the North region.\nThe cocoa line launched in March.", { x: 0.5, y: 1.3, w: 9, h: 1.2, fontSize: 16 });
const s3 = deck.addSlide();
s3.addText("Orders by region", { x: 0.5, y: 0.4, w: 9, h: 0.8, fontSize: 24 });
s3.addTable(
  [
    ["Region", "Orders"],
    ["North", "10"],
    ["South", "10"],
  ].map((row) => row.map((text) => ({ text }))),
  { x: 0.5, y: 1.4, w: 6 },
);
out("example-slides.pptx", Buffer.from(await deck.write({ outputType: "nodebuffer" })));

/* ---------- PDF with text, and a "scanned" PDF with no text layer ---------- */
const textPdf = await PDFDocument.create();
const font = await textPdf.embedFont(StandardFonts.Helvetica);
const pages = [
  ["Field notes (example document)", "Invented example text for Nythra's automated tests.", "The survey covered twelve gardens in the valley."],
  ["Page two", "The tallest sunflower measured 3.2 metres.", "Watering in the morning saved water in every garden."],
];
for (const lines of pages) {
  const page = textPdf.addPage([595, 842]);
  lines.forEach((line, index) => page.drawText(line, { x: 60, y: 760 - index * 28, size: index === 0 ? 20 : 12, font }));
}
out("example-notes.pdf", await textPdf.save());

const scan = await PDFDocument.create();
const scanPage = scan.addPage([595, 842]);
for (let i = 0; i < 20; i++) scanPage.drawRectangle({ x: 60, y: 760 - i * 30, width: 400 - (i % 5) * 40, height: 10, color: rgb(0.2, 0.2, 0.2) });
out("example-scan.pdf", await scan.save());

/* ---------- text ---------- */
out(
  "example-notes.txt",
  "Field notes, plain text (example file)\n\nInvented example text for Nythra's automated tests.\n\nThe pond in the east garden is 14 metres across.\n\nBees visited the lavender most in the afternoon.\n",
);

/* ---------- a fake: PDF content behind an .xlsx name ---------- */
out("fake-orders.xlsx", await textPdf.save());

console.log("written to", dir);
