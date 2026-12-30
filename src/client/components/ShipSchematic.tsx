import { useId } from "react";
import "./ShipSchematic.css";

export type ShipDesignId = "scout" | "courier" | "frigate";
export type ShipDamageZone = "bow" | "port" | "starboard" | "aft";

export const shipDesigns = {
  scout: {
    hull: "M120 24 L142 96 L151 174 L181 238 L166 275 L145 263 L139 355 L120 402 L101 355 L95 263 L74 275 L59 238 L89 174 L98 96 Z",
    wings: "M96 160 L28 224 L44 270 L98 246 M144 160 L212 224 L196 270 L142 246",
    cockpit: "M120 68 L132 144 L120 164 L108 144 Z",
    engines: [91, 149],
  },
  courier: {
    hull: "M120 18 L151 88 L160 169 L184 226 L174 285 L151 274 L147 354 L120 414 L93 354 L89 274 L66 285 L56 226 L80 169 L89 88 Z",
    wings: "M91 172 L18 242 L38 302 L94 264 M149 172 L222 242 L202 302 L146 264",
    cockpit: "M120 57 L139 151 L120 174 L101 151 Z",
    engines: [83, 157],
  },
  frigate: {
    hull: "M120 12 L157 82 L166 166 L194 224 L188 296 L158 280 L153 363 L120 426 L87 363 L82 280 L52 296 L46 224 L74 166 L83 82 Z",
    wings: "M80 160 L9 214 L25 287 L82 265 M160 160 L231 214 L215 287 L158 265",
    cockpit: "M120 48 L137 135 L120 158 L103 135 Z",
    engines: [72, 120, 168],
  },
} as const;

const damagePaths: Record<ShipDamageZone, string> = {
  bow: "M120 22 L143 97 L120 164 L97 97 Z",
  port: "M96 160 L28 224 L44 270 L98 246 Z",
  starboard: "M144 160 L212 224 L196 270 L142 246 Z",
  aft: "M95 263 L145 263 L139 355 L120 402 L101 355 Z",
};

export function ShipSchematic({
  variant,
  label,
  designLabel,
  damage = [],
}: {
  variant: ShipDesignId;
  label: string;
  designLabel: string;
  damage?: readonly ShipDamageZone[];
}) {
  const design = shipDesigns[variant];
  const instanceId = useId().replace(/:/g, "");
  const hullGradientId = `ship-hull-${instanceId}`;
  const engineGradientId = `ship-engine-${instanceId}`;

  return (
    <svg
      className="ship-schematic"
      viewBox="0 0 240 440"
      role="img"
      aria-label={label}
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <linearGradient id={hullGradientId} x1="0" x2="1" y1="0" y2="1">
          <stop offset="0%" stopColor="#d8e6f4" />
          <stop offset="48%" stopColor="#6685a4" />
          <stop offset="100%" stopColor="#243b55" />
        </linearGradient>
        <radialGradient id={engineGradientId}>
          <stop offset="0%" stopColor="#b9f4ff" />
          <stop offset="55%" stopColor="#4a9fc5" />
          <stop offset="100%" stopColor="#1c405e" />
        </radialGradient>
      </defs>
      <g className="ship-schematic-stars" aria-hidden="true">
        <circle cx="24" cy="72" r="1.5" />
        <circle cx="208" cy="82" r="1" />
        <circle cx="36" cy="348" r="1" />
        <circle cx="204" cy="366" r="1.5" />
        <circle cx="184" cy="24" r="1" />
      </g>
      <path className="ship-wing" d={design.wings} />
      <path className="ship-hull" d={design.hull} fill={`url(#${hullGradientId})`} />
      <path className="ship-cockpit" d={design.cockpit} />
      <path className="ship-keel" d="M120 165 L120 375 M103 212 L137 212 M99 292 L141 292" />
      {design.engines.map((x) => (
        <g key={x}>
          <ellipse className="ship-engine-ring" cx={x} cy="366" rx="8" ry="17" />
          <ellipse
            className="ship-engine-core"
            cx={x}
            cy="368"
            rx="4"
            ry="10"
            fill={`url(#${engineGradientId})`}
          />
        </g>
      ))}
      <path className="ship-detail" d="M88 180 L64 230 M152 180 L176 230 M96 250 L144 250" />
      {damage.map((zone) => (
        <path key={zone} className="ship-damage" d={damagePaths[zone]} />
      ))}
      <text className="ship-design-label" x="120" y="432" textAnchor="middle">
        {designLabel}
      </text>
    </svg>
  );
}
