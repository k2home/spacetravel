import { useId, useRef, useState, type PointerEvent } from "react";
import { PlaceSymbol, type PlaceKind } from "../views/MapSymbols.js";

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
  moons?: ReadonlyArray<{ id: string; type: PlanetType; moonIndex: number }>;
};

export type SystemOrbitPoint = SystemOrbitPlanet & {
  radiusX: number;
  radiusY: number;
  x: number;
  y: number;
};

export type SystemPlace = { id: string; kind: PlaceKind; label: string };

const centre = { x: 380, y: 210 };
const tilt = 0.48;

/** `turn` rotates the view around the star, in radians. */
export function getSystemOrbitLayout(
  planets: readonly SystemOrbitPlanet[],
  turn = 0,
): SystemOrbitPoint[] {
  const ordered = [...planets].sort(
    (left, right) => left.orbitalIndex - right.orbitalIndex || left.id.localeCompare(right.id),
  );
  const spacing = ordered.length > 1 ? Math.min(34, 250 / (ordered.length - 1)) : 34;
  return ordered.map((planet) => {
    const radiusX = 68 + planet.orbitalIndex * spacing;
    const radiusY = radiusX * tilt;
    const angle = -Math.PI / 2 + planet.orbitalIndex * 1.71 + turn;
    return {
      ...planet,
      radiusX,
      radiusY,
      x: centre.x + Math.cos(angle) * radiusX,
      y: centre.y + Math.sin(angle) * radiusY,
    };
  });
}

/** Every moon has its own small orbit around the planet. Distances are schematic. */
export function getMoonLayout(planet: SystemOrbitPoint, turn = 0) {
  return (planet.moons ?? []).map((moon) => {
    const radiusX = 17 + moon.moonIndex * 6;
    const radiusY = radiusX * tilt;
    const angle = 0.6 + moon.moonIndex * 2.3 + planet.orbitalIndex + turn;
    return {
      ...moon,
      radiusX,
      radiusY,
      x: planet.x + Math.cos(angle) * radiusX,
      y: planet.y + Math.sin(angle) * radiusY,
    };
  });
}

/** Stations and other places lie on a ring outside all planets. */
export function getPlaceLayout(places: readonly SystemPlace[], turn = 0) {
  return places.map((place, index) => {
    const angle = Math.PI / 5 + (index / Math.max(1, places.length)) * 2 * Math.PI + turn;
    return {
      ...place,
      x: centre.x + Math.cos(angle) * 350,
      y: centre.y + Math.sin(angle) * 350 * tilt,
    };
  });
}

export function SystemOrbitMap({
  starType,
  planets,
  places,
  label,
  starLabel,
  orbitLabel,
  moonLabel,
  controls,
  selectedId,
  onSelect,
}: {
  starType: keyof typeof starColors;
  planets: readonly SystemOrbitPlanet[];
  places: readonly SystemPlace[];
  label: string;
  starLabel: string;
  orbitLabel: string;
  moonLabel: string;
  controls: { turn: string; zoomIn: string; zoomOut: string; reset: string };
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const [turn, setTurn] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const radians = (turn * Math.PI) / 180;
  const layout = getSystemOrbitLayout(planets, radians);
  const placeLayout = getPlaceLayout(places, radians);
  const starColor = starColors[starType];
  const instanceId = useId().replace(/:/g, "");
  const marker = (id: string, name: string, x: number, y: number, radius = 15) => (
    <circle
      cx={x}
      cy={y}
      r={radius}
      className={selectedId === id ? "system-orbit-target selected" : "system-orbit-target"}
      role="button"
      tabIndex={0}
      aria-pressed={selectedId === id}
      aria-label={name}
      onClick={() => onSelect(id)}
      onKeyDown={(event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        onSelect(id);
      }}
    />
  );

  function move(event: PointerEvent<SVGSVGElement>) {
    if (!drag.current) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const limit = 380 * zoom;
    const keep = (value: number) => Math.min(limit, Math.max(-limit, value));
    setPan({
      x: keep(drag.current.panX + ((event.clientX - drag.current.x) * 760) / bounds.width),
      y: keep(drag.current.panY + ((event.clientY - drag.current.y) * 420) / bounds.height),
    });
  }
  const release = () => {
    drag.current = null;
  };

  return (
    <div className="system-orbit-frame">
      <div className="system-orbit-controls">
        <label>
          {controls.turn}
          <input
            type="range"
            min={-180}
            max={180}
            step={5}
            value={turn}
            onChange={(event) => setTurn(Number(event.target.value))}
          />
        </label>
        <button
          type="button"
          className="map-control"
          aria-label={controls.zoomOut}
          onClick={() => setZoom((value) => Math.max(1, value - 0.5))}
        >
          −
        </button>
        <button
          type="button"
          className="map-control"
          aria-label={controls.zoomIn}
          onClick={() => setZoom((value) => Math.min(3, value + 0.5))}
        >
          +
        </button>
        <button
          type="button"
          className="map-control"
          onClick={() => {
            setTurn(0);
            setZoom(1);
            setPan({ x: 0, y: 0 });
          }}
        >
          {controls.reset}
        </button>
      </div>
      <svg
        className="system-orbit-map"
        viewBox="0 0 760 420"
        role="group"
        aria-label={label}
        xmlns="http://www.w3.org/2000/svg"
        onPointerDown={(event) => {
          drag.current = { x: event.clientX, y: event.clientY, panX: pan.x, panY: pan.y };
        }}
        onPointerMove={move}
        onPointerUp={release}
        onPointerLeave={release}
        onPointerCancel={release}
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
        <g
          transform={`translate(${pan.x} ${pan.y}) translate(380 210) scale(${zoom}) translate(-380 -210)`}
        >
          {layout.map((planet) => (
            <ellipse
              key={"orbit-" + planet.id}
              className="system-orbit-path"
              cx={centre.x}
              cy={centre.y}
              rx={planet.radiusX}
              ry={planet.radiusY}
            />
          ))}
          <circle
            cx={centre.x}
            cy={centre.y}
            r="54"
            fill={"url(#system-star-glow-" + instanceId + ")"}
          />
          <circle
            cx={centre.x}
            cy={centre.y}
            r={starType === "giant" ? 16 : starType === "neutron" ? 7 : 11}
            fill={"url(#system-star-core-" + instanceId + ")"}
          />
          {starType === "neutron" ? (
            <circle cx={centre.x} cy={centre.y} r="17" className="system-star-neutron-ring" />
          ) : null}
          {layout.map((planet) => (
            <g key={planet.id} className="system-orbit-body">
              {marker(planet.id, `${orbitLabel} ${planet.orbitalIndex + 1}`, planet.x, planet.y)}
              <g pointerEvents="none">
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
                <circle
                  cx={planet.x - 2}
                  cy={planet.y - 2}
                  r="2"
                  fill={planet.type === "rocky" ? "#5d4a3a" : "#ffffff"}
                  opacity="0.45"
                />
                {planet.type === "ocean" ? (
                  <path
                    d={`M${planet.x - 5} ${planet.y + 2}q2.5 -3 5 0t5 0`}
                    className="system-planet-detail"
                  />
                ) : null}
                {planet.type === "ice" ? (
                  <path
                    d={`M${planet.x - 4} ${planet.y}h8M${planet.x - 2} ${planet.y - 3.5}l4 7M${planet.x + 2} ${planet.y - 3.5}l-4 7`}
                    className="system-planet-detail"
                  />
                ) : null}
                <text x={planet.x} y={planet.y + 24} textAnchor="middle">
                  {orbitLabel} {planet.orbitalIndex + 1}
                </text>
              </g>
              {getMoonLayout(planet, radians).map((moon) => (
                <g key={moon.id}>
                  <ellipse
                    className="system-orbit-path"
                    cx={planet.x}
                    cy={planet.y}
                    rx={moon.radiusX}
                    ry={moon.radiusY}
                    pointerEvents="none"
                  />
                  <circle
                    cx={moon.x}
                    cy={moon.y}
                    r="2.8"
                    fill={planetColors[moon.type]}
                    pointerEvents="none"
                  />
                  {marker(
                    moon.id,
                    `${orbitLabel} ${planet.orbitalIndex + 1}, ${moonLabel} ${moon.moonIndex + 1}`,
                    moon.x,
                    moon.y,
                    6,
                  )}
                </g>
              ))}
            </g>
          ))}
          {placeLayout.map((place) => (
            <g key={place.id} className="system-orbit-body">
              {marker(place.id, place.label, place.x, place.y)}
              <PlaceSymbol kind={place.kind} x={place.x} y={place.y} />
              <text x={place.x} y={place.y + 22} textAnchor="middle" pointerEvents="none">
                {place.label}
              </text>
            </g>
          ))}
          <text className="system-star-label" x={centre.x} y="252" textAnchor="middle">
            {starLabel}
          </text>
        </g>
      </svg>
    </div>
  );
}
