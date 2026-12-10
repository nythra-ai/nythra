/** Outline of the Nythra drop (viewBox 0 0 160 200) and its hole. */
export const DROP_PATH = "M80 6 C84 18 102.6 49.3 125.6 68.6 A71 71 0 1 1 34.4 68.6 C57.4 49.3 76 18 80 6 Z";
export const HOLE_PATH = "M108 120 A28 28 0 1 0 52 120 A28 28 0 1 0 108 120 Z";

/**
 * The glass drop as flat vector art, for places without the 3D scene.
 * Clear glass: white fills and edges only, no colour.
 */
export function NythraMark({ id, className, title }: { id: string; className?: string; title?: string }) {
  const fill = `${id}-fill`;
  const edge = `${id}-edge`;
  return (
    <svg
      className={className}
      viewBox="0 0 160 200"
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      <defs>
        <linearGradient id={fill} x1="0.15" y1="0" x2="0.85" y2="1">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.34" />
          <stop offset="0.5" stopColor="#ede8f5" stopOpacity="0.07" />
          <stop offset="1" stopColor="#ede8f5" stopOpacity="0.2" />
        </linearGradient>
        <linearGradient id={edge} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.95" />
          <stop offset="0.55" stopColor="#ede8f5" stopOpacity="0.3" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0.75" />
        </linearGradient>
      </defs>
      <path
        fillRule="evenodd"
        fill={`url(#${fill})`}
        stroke={`url(#${edge})`}
        strokeWidth="2.2"
        d={`${DROP_PATH} ${HOLE_PATH}`}
      />
      {/* Thickness of the glass around the hole. */}
      <circle cx="80" cy="120" r="31.5" fill="none" stroke="#ffffff" strokeOpacity="0.16" strokeWidth="5" />
      {/* Highlights. */}
      <path
        d="M37 96 C32 110 33 127 40 140"
        fill="none"
        stroke="#ffffff"
        strokeOpacity="0.6"
        strokeWidth="4.5"
        strokeLinecap="round"
      />
      <ellipse cx="68" cy="58" rx="3.2" ry="10" transform="rotate(32 68 58)" fill="#ffffff" fillOpacity="0.55" />
    </svg>
  );
}
