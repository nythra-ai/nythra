import type { ReviewDimension } from "@nythra/shared";
import styles from "./studio.module.css";

/** A six-axis radar of the dimension scores (1–10). Plain SVG, with the numbers also in text. */
export function Radar({ dimensions }: { dimensions: ReviewDimension[] }) {
  const size = 300;
  const center = size / 2;
  const radius = 104;
  const angle = (index: number) => (Math.PI * 2 * index) / dimensions.length - Math.PI / 2;
  const point = (index: number, value: number) => {
    const r = (radius * value) / 10;
    return [center + r * Math.cos(angle(index)), center + r * Math.sin(angle(index))] as const;
  };
  const ring = (value: number) => dimensions.map((_, index) => point(index, value).join(",")).join(" ");
  const shape = dimensions.map((dimension, index) => point(index, dimension.score).join(",")).join(" ");
  return (
    <svg className={styles.radar} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`Scores: ${dimensions.map((d) => `${d.name} ${d.score} of 10`).join(", ")}`} data-testid="radar">
      {[2.5, 5, 7.5, 10].map((value) => (
        <polygon key={value} points={ring(value)} fill="none" stroke="rgba(237,232,245,0.12)" strokeWidth="1" />
      ))}
      {dimensions.map((dimension, index) => {
        const [x, y] = point(index, 10);
        return <line key={dimension.id} x1={center} y1={center} x2={x} y2={y} stroke="rgba(237,232,245,0.12)" strokeWidth="1" />;
      })}
      <polygon points={shape} fill="rgba(185,166,240,0.22)" stroke="#B9A6F0" strokeWidth="2" data-testid="radar-shape" />
      {dimensions.map((dimension, index) => {
        const [x, y] = point(index, dimension.score);
        const [lx, ly] = point(index, 12.4);
        const anchor = Math.abs(lx - center) < 8 ? "middle" : lx > center ? "start" : "end";
        return (
          <g key={dimension.id}>
            <circle cx={x} cy={y} r="3.5" fill="#EDE8F5" />
            <text x={lx} y={ly} textAnchor={anchor} dominantBaseline="middle" fill="#A79FB8" fontSize="11">
              {dimension.name} {dimension.score}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
