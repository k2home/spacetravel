/** Symbols of the maps. Each kind differs in shape as well as in colour. */

/** Outline around a star. The star itself is drawn by the renderer below. */
export function StarSymbol({ type, x, y, r }: { type: string; x: number; y: number; r: number }) {
  const ray = (angle: number, from: number, to: number) =>
    `M${x + Math.cos(angle) * from} ${y + Math.sin(angle) * from}L${x + Math.cos(angle) * to} ${y + Math.sin(angle) * to}`;
  const rays = (count: number, from: number, to: number, turn = 0) =>
    Array.from({ length: count }, (_, index) =>
      ray((index / count) * 2 * Math.PI + turn, from, to),
    ).join("");
  const line = {
    fill: "none",
    strokeWidth: 1.2,
    pointerEvents: "none" as const,
    "aria-hidden": true,
  };
  if (type === "yellow") return <path d={rays(8, r + 2, r + 5)} stroke="#f3d37a" {...line} />;
  if (type === "blue") return <path d={rays(4, r + 2, r + 7)} stroke="#83c9ff" {...line} />;
  if (type === "giant") return <circle cx={x} cy={y} r={r + 3} stroke="#ffad72" {...line} />;
  if (type === "neutron") {
    return <path d={rays(2, r + 1, r + 10, Math.PI / 4)} stroke="#b8a4ff" {...line} />;
  }
  return null;
}

export type PlaceKind = "station" | "orbital-site" | "settlement" | "anomaly" | "wreck";

const placeColors: Record<PlaceKind, string> = {
  station: "#7fe0c3",
  "orbital-site": "#8fc7ff",
  settlement: "#f0cf7d",
  anomaly: "#d59bff",
  wreck: "#ff9b7a",
};

/** Square, ring, house, diamond or triangle. */
export function PlaceSymbol({
  kind,
  x,
  y,
  r = 6,
}: {
  kind: PlaceKind;
  x: number;
  y: number;
  r?: number;
}) {
  const shapes: Record<PlaceKind, string> = {
    station: `M${x - r} ${y - r}h${2 * r}v${2 * r}h${-2 * r}z`,
    "orbital-site": `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0M${x - r * 1.6} ${y}h${r * 3.2}`,
    settlement: `M${x - r} ${y + r}v${-r * 1.2}l${r} ${-r}l${r} ${r}v${r * 1.2}z`,
    anomaly: `M${x} ${y - r * 1.2}l${r} ${r * 1.2}l${-r} ${r * 1.2}l${-r} ${-r * 1.2}z`,
    wreck: `M${x - r} ${y + r * 0.8}l${r} ${-r * 1.8}l${r} ${r * 1.8}z`,
  };
  return (
    <path
      d={shapes[kind]}
      fill="#0b1725"
      stroke={placeColors[kind]}
      strokeWidth="1.6"
      pointerEvents="none"
      aria-hidden="true"
    />
  );
}

/** Running event: exclamation mark in a triangle. */
export function AlertSymbol({ x, y }: { x: number; y: number }) {
  return (
    <g pointerEvents="none" aria-hidden="true">
      <path d={`M${x - 6} ${y + 5}l6 -11l6 11z`} fill="#ff6b7d" stroke="#0b1725" />
      <path d={`M${x} ${y - 2}v3M${x} ${y + 2.6}v1`} stroke="#0b1725" strokeWidth="1.4" />
    </g>
  );
}
