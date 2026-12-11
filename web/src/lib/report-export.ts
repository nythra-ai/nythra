import type { ResearchReport } from "@nythra/shared";

/**
 * Exports a research report as Markdown, PDF or Word, entirely in the browser.
 * The PDF and Word libraries load only when someone exports (pdf-lib + fontkit, docx; all MIT),
 * and the PDF embeds Manrope (SIL OFL) so non-English text prints correctly.
 */

const claimMark = (verified: boolean) => (verified ? "Verified" : "Couldn't confirm");
const day = (iso: string) => iso.slice(0, 10);

export function reportToMarkdown(report: ResearchReport): string {
  const lines = [`# ${report.title}`, "", `**Question:** ${report.question}`, ""];
  if (report.summary) lines.push(report.summary, "");
  lines.push(`_${report.verifiedCount} verified · ${report.unconfirmedCount} couldn't confirm. Checked by Nythra against the text of each cited page._`, "");
  for (const section of report.sections) {
    lines.push(`## ${section.heading}`, "");
    for (const claim of section.claims) {
      const cites = claim.sources.map((id) => `[${id}]`).join("");
      lines.push(`- ${claim.text}${cites ? ` ${cites}` : ""} — **${claimMark(claim.verified)}**`);
      if (claim.evidence) lines.push(`  > Source ${claim.evidence.source}: “${claim.evidence.excerpt}”`);
    }
    lines.push("");
  }
  lines.push("## Sources", "");
  for (const source of report.sources) {
    lines.push(`${source.id}. [${source.title.replace(/[[\]]/g, "")}](${source.url}) — accessed ${day(source.accessedAt)}${source.publishedAt ? `, published ${day(source.publishedAt)}` : ""}`);
  }
  lines.push("", "_Made with Nythra._");
  return lines.join("\n");
}

export function fileName(report: ResearchReport, extension: string): string {
  const base = report.title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `${base || "nythra-report"}.${extension}`;
}

export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export async function reportToPdf(report: ResearchReport): Promise<Blob> {
  const [{ PDFDocument, rgb }, fontkit, regularBytes, boldBytes] = await Promise.all([
    import("pdf-lib"),
    import("@pdf-lib/fontkit").then((module) => module.default),
    fetch("/fonts/Manrope-Regular.ttf").then((response) => response.arrayBuffer()),
    fetch("/fonts/Manrope-Bold.ttf").then((response) => response.arrayBuffer()),
  ]);
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  pdf.setTitle(report.title);
  pdf.setCreator("Nythra");
  const regular = await pdf.embedFont(regularBytes, { subset: true });
  const bold = await pdf.embedFont(boldBytes, { subset: true });

  const width = 595.28;
  const height = 841.89;
  const margin = 56;
  const maxWidth = width - margin * 2;
  let page = pdf.addPage([width, height]);
  let y = height - margin;
  const ink = rgb(0.08, 0.06, 0.12);
  const muted = rgb(0.4, 0.38, 0.45);
  const good = rgb(0.1, 0.45, 0.25);
  const bad = rgb(0.6, 0.2, 0.2);

  // Characters the font cannot draw are replaced, so one odd glyph never breaks the export.
  const safe = (font: typeof regular, text: string) =>
    [...text.replace(/\s+/g, " ")]
      .map((char) => {
        try {
          font.encodeText(char);
          return char;
        } catch {
          return "?";
        }
      })
      .join("");

  const wrap = (text: string, font: typeof regular, size: number, indent = 0) => {
    const words = safe(font, text).split(" ");
    const lines: string[] = [];
    let line = "";
    for (const word of words) {
      const next = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) > maxWidth - indent && line) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    if (line) lines.push(line);
    return lines;
  };

  const write = (text: string, options: { font?: typeof regular; size?: number; color?: ReturnType<typeof rgb>; gap?: number; indent?: number } = {}) => {
    const font = options.font ?? regular;
    const size = options.size ?? 10.5;
    const lineHeight = size * 1.45;
    for (const line of wrap(text, font, size, options.indent ?? 0)) {
      if (y - lineHeight < margin) {
        page = pdf.addPage([width, height]);
        y = height - margin;
      }
      page.drawText(line, { x: margin + (options.indent ?? 0), y: y - size, size, font, color: options.color ?? ink });
      y -= lineHeight;
    }
    y -= options.gap ?? 6;
  };

  write(report.title, { font: bold, size: 20, gap: 10 });
  write(`Question: ${report.question}`, { color: muted });
  if (report.summary) write(report.summary, { gap: 10 });
  write(`${report.verifiedCount} verified · ${report.unconfirmedCount} couldn't confirm. Checked by Nythra against the text of each cited page.`, {
    size: 9,
    color: muted,
    gap: 14,
  });
  for (const section of report.sections) {
    write(section.heading, { font: bold, size: 13, gap: 6 });
    for (const claim of section.claims) {
      const cites = claim.sources.map((id) => `[${id}]`).join("");
      write(`• ${claim.text}${cites ? ` ${cites}` : ""}`, { gap: 1 });
      write(claimMark(claim.verified), { font: bold, size: 8.5, color: claim.verified ? good : bad, indent: 10, gap: claim.evidence ? 1 : 6 });
      if (claim.evidence) write(`Source ${claim.evidence.source}: “${claim.evidence.excerpt}”`, { size: 8.5, color: muted, indent: 10, gap: 6 });
    }
    y -= 6;
  }
  write("Sources", { font: bold, size: 13, gap: 6 });
  for (const source of report.sources) {
    write(`${source.id}. ${source.title}`, { gap: 0 });
    write(`${source.url} — accessed ${day(source.accessedAt)}${source.publishedAt ? `, published ${day(source.publishedAt)}` : ""}`, {
      size: 8.5,
      color: muted,
      indent: 14,
      gap: 6,
    });
  }
  write("Made with Nythra.", { size: 8.5, color: muted });
  const bytes = await pdf.save();
  return new Blob([bytes as BlobPart], { type: "application/pdf" });
}

export async function reportToDocx(report: ResearchReport): Promise<Blob> {
  const { Document, ExternalHyperlink, HeadingLevel, Packer, Paragraph, TextRun } = await import("docx");
  const children = [
    new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun(report.title)] }),
    new Paragraph({ children: [new TextRun({ text: "Question: ", bold: true }), new TextRun(report.question)] }),
  ];
  if (report.summary) children.push(new Paragraph({ children: [new TextRun(report.summary)] }));
  children.push(
    new Paragraph({
      children: [
        new TextRun({
          text: `${report.verifiedCount} verified · ${report.unconfirmedCount} couldn't confirm. Checked by Nythra against the text of each cited page.`,
          italics: true,
          size: 18,
        }),
      ],
    }),
  );
  for (const section of report.sections) {
    children.push(new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun(section.heading)] }));
    for (const claim of section.claims) {
      const cites = claim.sources.map((id) => `[${id}]`).join("");
      children.push(
        new Paragraph({
          bullet: { level: 0 },
          children: [
            new TextRun(`${claim.text}${cites ? ` ${cites}` : ""} — `),
            new TextRun({ text: claimMark(claim.verified), bold: true, color: claim.verified ? "1A7340" : "993333" }),
          ],
        }),
      );
      if (claim.evidence) {
        children.push(
          new Paragraph({
            indent: { left: 720 },
            children: [new TextRun({ text: `Source ${claim.evidence.source}: “${claim.evidence.excerpt}”`, italics: true, size: 18, color: "666666" })],
          }),
        );
      }
    }
  }
  children.push(new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun("Sources")] }));
  for (const source of report.sources) {
    children.push(
      new Paragraph({
        children: [
          new TextRun(`${source.id}. `),
          new ExternalHyperlink({ link: source.url, children: [new TextRun({ text: source.title, style: "Hyperlink" })] }),
          new TextRun({
            text: ` — ${source.url} — accessed ${day(source.accessedAt)}${source.publishedAt ? `, published ${day(source.publishedAt)}` : ""}`,
            size: 18,
            color: "666666",
          }),
        ],
      }),
    );
  }
  children.push(new Paragraph({ children: [new TextRun({ text: "Made with Nythra.", size: 16, color: "666666" })] }));
  const document = new Document({ creator: "Nythra", title: report.title, sections: [{ children }] });
  return Packer.toBlob(document);
}
