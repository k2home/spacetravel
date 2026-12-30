import { useId } from "react";

type StarType = "red-dwarf" | "yellow" | "blue" | "giant" | "neutron";
type PlanetType = "rocky" | "gas-giant" | "ice" | "ocean";

const starColors: Record<StarType, string> = {
  "red-dwarf": "#e77b63",
  yellow: "#f3d37a",
  blue: "#83c9ff",
  giant: "#ffad72",
  neutron: "#b8a4ff",
};

const planetColors: Record<PlanetType, string> = {
  rocky: "#ad927a",
  "gas-giant": "#d3a779",
  ice: "#a9d8e9",
  ocean: "#4c9fbd",
};

export type SystemOrbitPlanet = {
  id: string;
  type: PlanetType;
  orbitalIndex: number;
};

export type SystemOrbitPoint = SystemOrbitPlanet & {
  radiusX: number;
  radiusY: number;
  x: number;
  y: number;
};

export function getSystemOrbitLayout(planets: readonly SystemOrbitPlanet[]): SystemOrbitPoint[] {
  const ordered = [...planets].sort(
    (left, right) => left.orbitalIndex - right.orbitalIndex || left.id.localeCompare(right.id),
  );
  const spacing = ordered.length > 1 ? Math.min(34, 250 / (ordered.length - 1)) : 34;
  return ordered.map((planet) => {
    const radiusX = 68 + planet.orbitalIndex * spacing;
    const radiusY = radiusX * 0.48;
    const angle = -Math.PI / 2 + planet.orbitalIndex * 1.71;
    return {
      ...planet,
      radiusX,
      radiusY,
      x: 380 + Math.cos(angle) * radiusX,
      y: 210 + Math.sin(angle) * radiusY,
    };
  });
}

export function SystemOrbitMap({
  starType,
  planets,
  label,
  starLabel,
  orbitLabel,
}: {
  starType: keyof typeof starColors;
  planets: readonly SystemOrbitPlanet[];
  label: string;
  starLabel: string;
  orbitLabel: string;
}) {
  const layout = getSystemOrbitLayout(planets);
  const starColor = starColors[starType];
  const instanceId = useId().replace(/:/g, "");

  return (
    <svg
      className="system-orbit-map"
      viewBox="0 0 760 420"
      role="img"
      aria-label={label}
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <radialGradient id={"system-star-glow-" + instanceId}>
          <stop offset="0%" stopColor={starColor} stopOpacity="0.5" />
          <stop offset="100%" stopColor={starColor} stopOpacity="0" />
        </radialGradient>
        <radialGradient id={"system-star-core-" + instanceId}>
          <stop offset="0%" stopColor="#fff8d8" />
          <stop offset="65%" stopColor={starColor} />
          <stop offset="100%" stopColor={starColor} stopOpacity="0.65" />
        </radialGradient>
      </defs>
      <rect width="760" height="420" rx="12" fill="#091421" />
      <g className="system-orbit-stars" aria-hidden="true">
        <circle cx="64" cy="58" r="1.5" />
        <circle cx="132" cy="326" r="1" />
        <circle cx="224" cy="88" r="1.2" />
        <circle cx="302" cy="374" r="1.4" />
        <circle cx="510" cy="48" r="1" />
        <circle cx="652" cy="334" r="1.5" />
        <circle cx="704" cy="120" r="1" />
        <circle cx="580" cy="250" r="1.1" />
      </g>
      {layout.map((planet) => (
        <ellipse
          key={"orbit-" + planet.id}
          className="system-orbit-path"
          cx="380"
          cy="210"
          rx={planet.radiusX}
          ry={planet.radiusY}
        />
      ))}
      <circle cx="380" cy="210" r="54" fill={"url(#system-star-glow-" + instanceId + ")"} />
      <circle
        cx="380"
        cy="210"
        r={starType === "giant" ? 16 : starType === "neutron" ? 7 : 11}
        fill={"url(#system-star-core-" + instanceId + ")"}
      />
      {starType === "neutron" ? (
        <circle cx="380" cy="210" r="17" className="system-star-neutron-ring" />
      ) : null}
      {layout.map((planet) => (
        <g key={planet.id} className="system-orbit-body">
          {planet.type === "gas-giant" ? (
            <ellipse
              cx={planet.x}
              cy={planet.y}
              rx="12"
              ry="5"
              transform={`rotate(-24 ${planet.x} ${planet.y})`}
              className="system-planet-ring"
            />
          ) : null}
          <circle
            cx={planet.x}
            cy={planet.y}
            r={planet.type === "gas-giant" ? 9 : planet.type === "rocky" ? 6 : 7}
            fill={planetColors[planet.type]}
          />
          <circle cx={planet.x - 2} cy={planet.y - 2} r="2" fill="#ffffff" opacity="0.35" />
          <text x={planet.x} y={planet.y + 22} textAnchor="middle">
            {orbitLabel} {planet.orbitalIndex + 1}
          </text>
        </g>
      ))}
      <text className="system-star-label" x="380" y="252" textAnchor="middle">
        {starLabel}
      </text>
    </svg>
  );
}
