import { useEffect, useId, useMemo, useRef, useState, type PointerEvent } from "react";
import { createRandom } from "./starMapVisuals.js";
import { globeUrl } from "./planetPictures.js";
import { atmosphereOf, planetSeed, type PlanetLook, type PlanetType } from "./planetVisuals.js";
import { PlaceSymbol, type PlaceKind } from "../views/MapSymbols.js";

type StarType = "red-dwarf" | "yellow" | "blue" | "giant" | "neutron";

const starColors: Record<StarType, string> = {
  "red-dwarf": "#e77b63",
  yellow: "#f3d37a",
  blue: "#83c9ff",
  giant: "#ffad72",
  neutron: "#b8a4ff",
};

const planetRadius: Record<PlanetType, number> = { rocky: 10, "gas-giant": 16, ice: 11, ocean: 11 };
const moonRadius = 4.5;

export type SystemOrbitPlanet = {
  id: string;
  type: PlanetType;
  trait?: PlanetLook["trait"];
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

/** Seconds for one orbit. Planets far outside are slower, as in reality. */
const orbitSeconds = (orbitalIndex: number) => 100 * (1 + orbitalIndex * 0.6) ** 1.5;
const moonSeconds = (moonIndex: number) => 26 * (1 + moonIndex * 0.5);
const frameMs = 33;

/** `turn` rotates the view around the star, in radians. `seconds` lets the planets move. */
export function getSystemOrbitLayout(
  planets: readonly SystemOrbitPlanet[],
  turn = 0,
  seconds = 0,
): SystemOrbitPoint[] {
  const ordered = [...planets].sort(
    (left, right) => left.orbitalIndex - right.orbitalIndex || left.id.localeCompare(right.id),
  );
  const spacing = ordered.length > 1 ? Math.min(56, 245 / (ordered.length - 1)) : 56;
  return ordered.map((planet) => {
    const radiusX = 78 + planet.orbitalIndex * spacing;
    const radiusY = radiusX * tilt;
    const moved = (seconds / orbitSeconds(planet.orbitalIndex)) * 2 * Math.PI;
    const angle = -Math.PI / 2 + planet.orbitalIndex * 1.71 + turn + moved;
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
export function getMoonLayout(planet: SystemOrbitPoint, turn = 0, seconds = 0) {
  return (planet.moons ?? []).map((moon) => {
    const radiusX = 25 + moon.moonIndex * 8;
    const radiusY = radiusX * tilt;
    const moved = (seconds / moonSeconds(moon.moonIndex)) * 2 * Math.PI;
    const angle = 0.6 + moon.moonIndex * 2.3 + planet.orbitalIndex + turn + moved;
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

/** The pictures are lit from the upper left. Turning them lets the star be the light. */
const pictureLight = Math.atan2(-0.44, -0.56);

function Globe({ body, x, y, radius }: { body: PlanetLook; x: number; y: number; radius: number }) {
  const url = globeUrl(body, radius > 5 ? 96 : 32);
  const ringed = body.trait === "ringed";
  if (!url) {
    return <circle cx={x} cy={y} r={radius} fill={`rgb(${atmosphereOf(body).join(" ")})`} />;
  }
  const size = radius / (ringed ? 0.23 : 0.4);
  const light = Math.atan2(centre.y - y, (centre.x - x) * tilt) - pictureLight;
  return (
    <image
      href={url}
      x={x - size / 2}
      y={y - size / 2}
      width={size}
      height={size}
      {...(ringed ? {} : { transform: `rotate(${(light * 180) / Math.PI} ${x} ${y})` })}
    />
  );
}

/** Time that passes while the planets move. It stops with them and in hidden tabs. */
function useSeconds(running: boolean): number {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!running) return;
    let last = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      if (now - last >= frameMs) {
        const passed = Math.min(now - last, 200) / 1_000;
        last = now;
        setSeconds((value) => value + passed);
      }
      frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [running]);
  return seconds;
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
  motion,
  onMotion,
}: {
  starType: keyof typeof starColors;
  planets: readonly SystemOrbitPlanet[];
  places: readonly SystemPlace[];
  label: string;
  starLabel: string;
  orbitLabel: string;
  moonLabel: string;
  controls: { turn: string; zoomIn: string; zoomOut: string; reset: string; motion: string };
  selectedId: string | null;
  onSelect: (id: string) => void;
  motion: boolean;
  onMotion: (motion: boolean) => void;
}) {
  const [turn, setTurn] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const radians = (turn * Math.PI) / 180;
  const seconds = useSeconds(motion);
  const layout = getSystemOrbitLayout(planets, radians, seconds);
  const placeLayout = getPlaceLayout(places, radians);
  const starColor = starColors[starType];
  const instanceId = useId().replace(/:/g, "");
  const firstId = planets[0]?.id ?? starType;
  const stars = useMemo(() => {
    const random = createRandom(planetSeed(firstId));
    return Array.from({ length: 90 }, (_, index) => (
      <circle
        key={index}
        cx={random() * 760}
        cy={random() * 420}
        r={0.5 + random() ** 4 * 1.5}
        opacity={0.3 + random() * 0.6}
      />
    ));
  }, [firstId]);
  const marker = (id: string, name: string, x: number, y: number, radius = 19) => (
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
        <label>
          <input
            type="checkbox"
            checked={motion}
            onChange={(event) => onMotion(event.target.checked)}
          />
          {controls.motion}
        </label>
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
            <stop offset="0%" stopColor={starColor} stopOpacity="0.75" />
            <stop offset="18%" stopColor={starColor} stopOpacity="0.3" />
            <stop offset="50%" stopColor={starColor} stopOpacity="0.07" />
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
          {stars}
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
            r={starType === "giant" ? 150 : 110}
            fill={"url(#system-star-glow-" + instanceId + ")"}
          />
          <circle
            cx={centre.x}
            cy={centre.y}
            r={starType === "giant" ? 24 : starType === "neutron" ? 8 : 17}
            fill={"url(#system-star-core-" + instanceId + ")"}
          />
          {starType === "neutron" ? (
            <circle cx={centre.x} cy={centre.y} r="17" className="system-star-neutron-ring" />
          ) : null}
          {layout.map((planet) => (
            <g key={planet.id} className="system-orbit-body">
              {marker(planet.id, `${orbitLabel} ${planet.orbitalIndex + 1}`, planet.x, planet.y)}
              <g pointerEvents="none">
                <Globe body={planet} x={planet.x} y={planet.y} radius={planetRadius[planet.type]} />
                <text x={planet.x} y={planet.y + 30} textAnchor="middle">
                  {orbitLabel} {planet.orbitalIndex + 1}
                </text>
              </g>
              {getMoonLayout(planet, radians, seconds).map((moon) => (
                <g key={moon.id}>
                  <ellipse
                    className="system-orbit-path"
                    cx={planet.x}
                    cy={planet.y}
                    rx={moon.radiusX}
                    ry={moon.radiusY}
                    pointerEvents="none"
                  />
                  <g pointerEvents="none">
                    <Globe body={moon} x={moon.x} y={moon.y} radius={moonRadius} />
                  </g>
                  {marker(
                    moon.id,
                    `${orbitLabel} ${planet.orbitalIndex + 1}, ${moonLabel} ${moon.moonIndex + 1}`,
                    moon.x,
                    moon.y,
                    8,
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
          <text className="system-star-label" x={centre.x} y="250" textAnchor="middle">
            {starLabel}
          </text>
        </g>
      </svg>
    </div>
  );
}
