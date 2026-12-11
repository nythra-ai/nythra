import type { Table } from "./types";

/**
 * Charts drawn by code from computed results (bar for categories, line for dates or ordered numbers),
 * as plain SVG so they can be saved as SVG or PNG. Pure.
 */

export type ChartSpec = { kind: "bar" | "line"; label: string; value: string; points: { x: string; y: number }[] };

/** A chart for a result table with a label column and a number column, or null. */
export function chartFor(table: Table): ChartSpec | null {
  if (table.rows.length < 2 || table.rows.length > 60) return null;
  const labelIndex = table.columns.findIndex((column) => column.type !== "number");
  const valueIndex = table.columns.findIndex((column, index) => column.type === "number" && index !== labelIndex);
  const label = labelIndex >= 0 ? labelIndex : table.columns.length > 1 ? 0 : -1;
  if (label < 0 || valueIndex < 0 || label === valueIndex) return null;
  const points = table.rows
    .map((row) => ({ x: row[label] === null ? "(empty)" : String(row[label]), y: row[valueIndex] }))
    .filter((point): point is { x: string; y: number } => typeof point.y === "number");
  if (points.length < 2) return null;
  const dates = table.columns[label]!.type === "date";
  return { kind: dates ? "line" : "bar", label: table.columns[label]!.name, value: table.columns[valueIndex]!.name, points: dates ? [...points].sort((a, b) => (a.x < b.x ? -1 : 1)) : points };
}

const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function niceMax(value: number): number {
  if (value <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  const scaled = value / power;
  return (scaled <= 1 ? 1 : scaled <= 2 ? 2 : scaled <= 5 ? 5 : 10) * power;
}

/** The chart as a standalone SVG document (light background, readable when saved). */
export function chartSvg(spec: ChartSpec, title: string): string {
  const width = 760;
  const height = 420;
  const left = 70;
  const right = 20;
  const top = 48;
  const bottom = 90;
  const plotW = width - left - right;
  const plotH = height - top - bottom;
  const max = niceMax(Math.max(...spec.points.map((point) => point.y), 0));
  const min = Math.min(0, ...spec.points.map((point) => point.y));
  const y = (value: number) => top + plotH - ((value - min) / (max - min || 1)) * plotH;
  const step = plotW / spec.points.length;
  const ticks = Array.from({ length: 5 }, (_, index) => min + ((max - min) * index) / 4);
  const format = (value: number) => new Intl.NumberFormat("en-US", { maximumFractionDigits: 2, notation: Math.abs(value) >= 1e6 ? "compact" : "standard" }).format(value);
  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escape(title)}">`,
    `<rect width="100%" height="100%" fill="#ffffff"/>`,
    `<text x="${left}" y="28" font-family="Arial, sans-serif" font-size="16" font-weight="bold" fill="#1b1424">${escape(title)}</text>`,
  ];
  for (const tick of ticks) {
    parts.push(`<line x1="${left}" x2="${width - right}" y1="${y(tick).toFixed(1)}" y2="${y(tick).toFixed(1)}" stroke="#e5e1ec"/>`);
    parts.push(`<text x="${left - 8}" y="${(y(tick) + 4).toFixed(1)}" text-anchor="end" font-family="Arial, sans-serif" font-size="11" fill="#6b6478">${escape(format(tick))}</text>`);
  }
  if (spec.kind === "bar") {
    spec.points.forEach((point, index) => {
      const x = left + index * step + step * 0.15;
      const barTop = y(Math.max(point.y, 0));
      const barHeight = Math.abs(y(point.y) - y(0));
      parts.push(`<rect data-value="${point.y}" x="${x.toFixed(1)}" y="${barTop.toFixed(1)}" width="${(step * 0.7).toFixed(1)}" height="${barHeight.toFixed(1)}" fill="#5b4a99"><title>${escape(`${point.x}: ${format(point.y)}`)}</title></rect>`);
    });
  } else {
    const path = spec.points.map((point, index) => `${index ? "L" : "M"}${(left + index * step + step / 2).toFixed(1)},${y(point.y).toFixed(1)}`).join(" ");
    parts.push(`<path d="${path}" fill="none" stroke="#5b4a99" stroke-width="2"/>`);
    spec.points.forEach((point, index) => {
      parts.push(`<circle data-value="${point.y}" cx="${(left + index * step + step / 2).toFixed(1)}" cy="${y(point.y).toFixed(1)}" r="3" fill="#5b4a99"><title>${escape(`${point.x}: ${format(point.y)}`)}</title></circle>`);
    });
  }
  const every = Math.ceil(spec.points.length / 16);
  spec.points.forEach((point, index) => {
    if (index % every) return;
    const x = left + index * step + step / 2;
    const text = point.x.length > 14 ? `${point.x.slice(0, 13)}…` : point.x;
    parts.push(`<text x="${x.toFixed(1)}" y="${height - bottom + 16}" text-anchor="end" transform="rotate(-35 ${x.toFixed(1)} ${height - bottom + 16})" font-family="Arial, sans-serif" font-size="11" fill="#3a3346">${escape(text)}</text>`);
  });
  parts.push(`<text x="${left}" y="${height - 12}" font-family="Arial, sans-serif" font-size="11" fill="#6b6478">${escape(`${spec.value} by ${spec.label}. Computed by Nythra File Lab from your file.`)}</text>`);
  parts.push("</svg>");
  return parts.join("");
}
