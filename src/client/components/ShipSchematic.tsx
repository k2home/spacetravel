import { useId } from "react";
import { defaultPaint, paintColours, type Paint } from "../../shared/paint.js";
import "./ShipSchematic.css";

export type ShipDesignId = "scout" | "courier" | "frigate" | "miner" | "freighter" | "explorer";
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
  miner: {
    hull: "M88 58 L104 40 L136 40 L152 58 L168 130 L178 210 L178 300 L158 352 L146 392 L94 392 L82 352 L62 300 L62 210 L72 130 Z",
    wings:
      "M74 78 L34 40 L26 62 L62 128 M166 78 L206 40 L214 62 L178 128 M62 210 L26 226 L26 306 L62 300 M178 210 L214 226 L214 306 L178 300",
    cockpit: "M104 62 L136 62 L142 96 L120 112 L98 96 Z",
    engines: [96, 144],
  },
  freighter: {
    hull: "M100 34 L140 34 L150 78 L176 96 L180 330 L160 356 L152 408 L88 408 L80 356 L60 330 L64 96 L90 78 Z",
    wings: "M64 116 L36 126 L36 316 L62 324 M176 116 L204 126 L204 316 L178 324",
    cockpit: "M106 44 L134 44 L138 72 L102 72 Z",
    engines: [92, 120, 148],
  },
  explorer: {
    hull: "M120 18 L138 62 L146 128 L150 214 L146 300 L136 372 L120 416 L104 372 L94 300 L90 214 L94 128 L102 62 Z",
    wings:
      "M92 142 L20 154 L14 176 L90 188 M148 142 L220 154 L226 176 L150 188 M94 292 L50 338 L58 356 L102 330 M146 292 L190 338 L182 356 L138 330",
    cockpit: "M120 48 L132 92 L120 116 L108 92 Z",
    engines: [106, 134],
  },
} as const;

/** Equipment that changes the look of a ship. Better qualities look the same. */
const fittings: Record<string, string> = {
  "pulse-laser": "M-3 -30 L3 -30 L4 12 L-4 12 Z",
  "ion-cannon": "M-6 -20 L6 -20 L3 -8 L6 12 L-6 12 L-3 -8 Z",
  railgun: "M-6 -44 L-2 -44 L-2 12 L-6 12 Z M2 -44 L6 -44 L6 12 L2 12 Z",
};

function Fittings({ modules }: { modules: readonly string[] }) {
  const kinds = modules.map((id) => id.split(".")[0]!);
  const weapons = kinds.filter((kind) => fittings[kind]);
  const has = (...names: string[]) => names.some((name) => kinds.includes(name));
  return (
    <g className="ship-fittings">
      {weapons.flatMap((kind, index) =>
        [-1, 1].map((side) => (
          <path
            key={`${index}:${side}`}
            className="ship-weapon"
            d={fittings[kind]}
            transform={`translate(${120 + side * (44 + index * 24)} ${196 + index * 26})`}
          />
        )),
      )}
      {has("cargo-expander", "secure-vault", "league-hold")
        ? [-1, 1].map((side) => (
            <rect
              key={side}
              className={has("secure-vault") ? "ship-vault" : "ship-pod"}
              x={120 + side * 46 - 11}
              y="284"
              width="22"
              height="46"
              rx="4"
            />
          ))
        : null}
      {has("compact-reactor", "guild-reactor") ? (
        <circle className="ship-reactor" cx="120" cy="268" r="11" />
      ) : null}
      {has("shield-booster", "aegis-shield", "frontier-shield") ? (
        <ellipse className="ship-shield-ring" cx="120" cy="220" rx="112" ry="206" />
      ) : null}
      {has("mining-laser") ? (
        <path className="ship-tool" d="M112 178 L128 178 L124 196 L120 208 L116 196 Z" />
      ) : null}
      {has("gas-collector") ? (
        <path className="ship-tool" d="M100 222 Q120 206 140 222 L132 236 L108 236 Z" />
      ) : null}
      {has("survey-scanner") ? (
        <path className="ship-tool" d="M104 196 A16 16 0 0 1 136 196 M120 196 L120 178" />
      ) : null}
      {has("salvage-arm") ? (
        <path
          className="ship-tool-line"
          d="M140 236 L172 222 L180 200 M180 200 L172 192 M180 200 L190 194"
        />
      ) : null}
      {has("rescue-beacon") ? <circle className="ship-beacon" cx="120" cy="138" r="5" /> : null}
      {has("fabricator") ? (
        <path
          className="ship-tool"
          d="M108 238 L132 238 L132 254 L108 254 Z M114 238 L114 232 L126 232 L126 238"
        />
      ) : null}
    </g>
  );
}

/** The second colour of a pattern, drawn inside the outline of the hull. */
function Pattern({ pattern }: { pattern: string }) {
  if (pattern === "stripe") return <rect x="110" y="0" width="20" height="440" />;
  if (pattern === "bands") {
    return (
      <>
        {[150, 200, 250, 300, 350].map((y) => (
          <rect key={y} x="0" y={y} width="240" height="18" />
        ))}
      </>
    );
  }
  if (pattern === "nose") return <rect x="0" y="0" width="240" height="118" />;
  if (pattern === "split") return <rect x="120" y="0" width="120" height="440" />;
  if (pattern === "diagonal") {
    return <path d="M0 250 L240 90 L240 150 L0 310 Z" />;
  }
  if (pattern === "rings") {
    return (
      <g fill="none" stroke="rgb(245 249 255 / 45%)" strokeWidth="10">
        {[24, 54, 84].map((radius) => (
          <circle key={radius} cx="120" cy="222" r={radius} />
        ))}
      </g>
    );
  }
  if (pattern === "hazard") {
    return (
      <>
        {[120, 160, 200, 240, 280, 320, 360].map((y) => (
          <path key={y} d={`M0 ${y} L240 ${y - 90} L240 ${y - 74} L0 ${y + 16} Z`} />
        ))}
      </>
    );
  }
  if (pattern === "chevrons") {
    return (
      <>
        {[130, 190, 250, 310].map((y) => (
          <path
            key={y}
            d={`M0 ${y + 80} L120 ${y} L240 ${y + 80} V${y + 104} L120 ${y + 24} L0 ${y + 104} Z`}
          />
        ))}
      </>
    );
  }
  return null;
}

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
  modules = [],
  paint,
}: {
  variant: ShipDesignId;
  label: string;
  designLabel: string;
  damage?: readonly ShipDamageZone[];
  /** Installed modules, as far as they can be seen from outside. */
  modules?: ReadonlyArray<string | null>;
  paint?: Paint | null | undefined;
}) {
  const design = shipDesigns[variant];
  const instanceId = useId().replace(/:/g, "");
  const hullGradientId = `ship-hull-${instanceId}`;
  const engineGradientId = `ship-engine-${instanceId}`;
  const clipId = `ship-clip-${instanceId}`;
  const { colour, pattern } = paint ?? defaultPaint;
  const { hex } = paintColours[colour] ?? paintColours[defaultPaint.colour]!;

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
          <stop offset="0%" stopColor={`color-mix(in srgb, ${hex} 35%, white)`} />
          <stop offset="48%" stopColor={hex} />
          <stop offset="100%" stopColor={`color-mix(in srgb, ${hex} 45%, #0a1626)`} />
        </linearGradient>
        <radialGradient id={engineGradientId}>
          <stop offset="0%" stopColor="#b9f4ff" />
          <stop offset="55%" stopColor="#4a9fc5" />
          <stop offset="100%" stopColor="#1c405e" />
        </radialGradient>
        <clipPath id={clipId}>
          <path d={design.hull} />
        </clipPath>
      </defs>
      <g className="ship-schematic-stars" aria-hidden="true">
        <circle cx="24" cy="72" r="1.5" />
        <circle cx="208" cy="82" r="1" />
        <circle cx="36" cy="348" r="1" />
        <circle cx="204" cy="366" r="1.5" />
        <circle cx="184" cy="24" r="1" />
      </g>
      <path
        className="ship-wing"
        d={design.wings}
        {...(pattern === "wings" ? { style: { fill: hex } } : {})}
      />
      <path className="ship-hull" d={design.hull} fill={`url(#${hullGradientId})`} />
      <g className="ship-pattern" clipPath={`url(#${clipId})`}>
        <Pattern pattern={pattern} />
      </g>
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
      <Fittings modules={modules.filter((id): id is string => id !== null)} />
      {damage.map((zone) => (
        <path key={zone} className="ship-damage" d={damagePaths[zone]} />
      ))}
      <text className="ship-design-label" x="120" y="432" textAnchor="middle">
        {designLabel}
      </text>
    </svg>
  );
}
