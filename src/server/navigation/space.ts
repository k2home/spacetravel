import { createHash } from "node:crypto";
import { SECTOR_EDGE_UNITS, type SectorCoordinates, type StarSystem } from "../world/generator.js";

/** Provisional balancing values (roadmap section 23). All travel tuning belongs here. */
export const travelConfig = {
  /** Generator units per light unit, the distance unit shown to players. */
  unitsPerLightUnit: 1_000,
  /** Edge length of the cubic sectors in generator units. */
  sectorEdgeUnits: SECTOR_EDGE_UNITS,
  /** Light units per hour without a drive module. */
  baseSpeed: 720,
  fuelPerLightUnit: 0.2,
  maxSpeedFactor: 1.5,
  speedFactors: [1, 1.25, 1.5] as readonly [number, number, number],
  damagedEngine: 0.5,
  /** A full hold makes a ship this much slower. */
  loadPenalty: 0.2,
  /** Without a navigation computer risks are only known in these steps. */
  coarseRiskStep: 0.1,
  /** A safer route must lower the risk to this share and may be this much longer. */
  saferRiskShare: 0.8,
  saferDetour: 1.6,
  /** Price of one unit of fuel at every supply station, in minor units of the currency. */
  fuelPriceMinorUnits: 20,
  /** Credits for fuel delivered to a system without a supply station. */
  emergencyCall: { base: 100, perFuel: 3 },
  /** Helpers need longer to find a ship between the systems. */
  openSpaceCallFactor: 1.5,
  /** Share of the usual speed in the space around the destination, and how common it is. */
  space: {
    nebula: { speed: 0.8, share: 0.15 },
    current: { speed: 1.2, share: 0.1 },
  },
  /** Occupied slots raise the extra fuel that high speed costs. */
  strain: { weapon: 0.25, cargo: 0.25, utility: 0.1 } as Readonly<Record<string, number>>,
  /** From this share of a section on the ship is approaching and cannot turn any more. */
  approachFrom: 0.95,
  homeSector: { x: 0, y: 0, z: 0 },
  /** Uninhabited systems only provide this share of the tank, so no ship can be stranded. */
  emergencyFuelShare: 0.25,
  arrivalSweepMs: 5_000,
  tripLogSize: 20,
  /** Ships of other players listed per system. */
  nearbyLimit: 30,
  /** Destinations of one command, the final one included. */
  maxStops: 20,
  /** Part of the range that suggested refuelling stops use up, so rounding never matters. */
  suggestionReach: 0.98,
} as const;

export interface SystemLocation {
  readonly systemId: string;
  readonly name: string;
  readonly generatorVersion: number;
  readonly sector: SectorCoordinates;
  readonly localX: number;
  readonly localY: number;
  readonly localZ: number;
}

export type SpaceKind = "clear" | "nebula" | "current";

/** Kind of space in a sector. It never changes. The home sector is always clear. */
export function spaceOf({ x, y, z }: SectorCoordinates): SpaceKind {
  const { homeSector, space } = travelConfig;
  if (x === homeSector.x && y === homeSector.y && z === homeSector.z) return "clear";
  const digest = createHash("sha256").update(`spacetravel/space/v1/${x},${y},${z}`).digest();
  const share = digest.readUInt32BE(0) / 2 ** 32;
  if (share < space.nebula.share) return "nebula";
  return share < space.nebula.share + space.current.share ? "current" : "clear";
}

export const spaceSpeed = (kind: SpaceKind): number =>
  kind === "clear" ? 1 : travelConfig.space[kind].speed;

export function distanceBetween(from: SystemLocation, to: SystemLocation): number {
  const axis = (sector: number, local: number) => sector * travelConfig.sectorEdgeUnits + local;
  return (
    Math.hypot(
      axis(from.sector.x, from.localX) - axis(to.sector.x, to.localX),
      axis(from.sector.y, from.localY) - axis(to.sector.y, to.localY),
      axis(from.sector.z, from.localZ) - axis(to.sector.z, to.localZ),
    ) / travelConfig.unitsPerLightUnit
  );
}

/**
 * Point in open space that a travelling ship has reached.
 * Start of the journey after a course change. `id` names the trip, or the convoy of a fleet.
 */
export function positionOnRoute(
  id: string,
  origin: SystemLocation,
  destination: SystemLocation,
  progress: number,
): SystemLocation {
  const edge = travelConfig.sectorEdgeUnits;
  const between = (axis: "x" | "y" | "z", local: "localX" | "localY" | "localZ") => {
    const from = origin.sector[axis] * edge + origin[local];
    const to = destination.sector[axis] * edge + destination[local];
    const value = from + (to - from) * progress;
    const sector = Math.round(value / edge);
    return { sector, local: Math.round(value - sector * edge) };
  };
  const [x, y, z] = [between("x", "localX"), between("y", "localY"), between("z", "localZ")];
  return {
    systemId: "trip:" + id,
    name: "Freier Raum",
    generatorVersion: origin.generatorVersion,
    sector: { x: x.sector, y: y.sector, z: z.sector },
    localX: x.local,
    localY: y.local,
    localZ: z.local,
  };
}

export function toLocation(sector: SectorCoordinates, system: StarSystem): SystemLocation {
  return {
    systemId: system.id,
    name: system.name,
    generatorVersion: system.generatorVersion,
    sector: { x: sector.x, y: sector.y, z: sector.z },
    localX: system.localX,
    localY: system.localY,
    localZ: system.localZ,
  };
}
