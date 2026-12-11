/**
 * A plain text PDF (title, paragraphs, small notes) made in the browser with pdf-lib and the
 * embedded Manrope font. Loaded only when someone exports.
 */
export type PdfBlock = { text: string; bold?: boolean; size?: number; muted?: boolean; mono?: boolean };

export async function simplePdf(title: string, blocks: PdfBlock[]): Promise<Blob> {
  const [{ PDFDocument, rgb }, fontkit, regularBytes, boldBytes] = await Promise.all([
    import("pdf-lib"),
    import("@pdf-lib/fontkit").then((module) => module.default),
    fetch("/fonts/Manrope-Regular.ttf").then((response) => response.arrayBuffer()),
    fetch("/fonts/Manrope-Bold.ttf").then((response) => response.arrayBuffer()),
  ]);
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  pdf.setTitle(title);
  pdf.setCreator("Nythra");
  const regular = await pdf.embedFont(regularBytes, { subset: true });
  const bold = await pdf.embedFont(boldBytes, { subset: true });
  const width = 595.28;
  const height = 841.89;
  const margin = 56;
  let page = pdf.addPage([width, height]);
  let y = height - margin;
  const safe = (font: typeof regular, text: string) =>
    [...text]
      .map((char) => {
        try {
          font.encodeText(char);
          return char;
        } catch {
          return "?";
        }
      })
      .join("");
  for (const block of [{ text: title, bold: true, size: 18 }, ...blocks]) {
    const font = block.bold ? bold : regular;
    const size = block.size ?? 10.5;
    const lineHeight = size * 1.45;
    for (const paragraph of block.text.split("\n")) {
      const words = safe(font, paragraph.replace(/\t/g, "    ")).split(" ");
      let line = "";
      const lines: string[] = [];
      for (const word of words) {
        const next = line ? `${line} ${word}` : word;
        if (font.widthOfTextAtSize(next, size) > width - margin * 2 && line) {
          lines.push(line);
          line = word;
        } else line = next;
      }
      lines.push(line);
      for (const text of lines) {
        if (y - lineHeight < margin) {
          page = pdf.addPage([width, height]);
          y = height - margin;
        }
        page.drawText(text, { x: margin, y: y - size, size, font, color: block.muted ? rgb(0.4, 0.38, 0.45) : rgb(0.08, 0.06, 0.12) });
        y -= lineHeight;
      }
    }
    y -= 6;
  }
  const bytes = await pdf.save();
  return new Blob([bytes as BlobPart], { type: "application/pdf" });
}
