import { createHash } from "node:crypto";
import type { StarSystem } from "./generator.js";
import {
  generatePlanetSurface,
  type LandingZone,
  type PlanetSurface,
  type PlanetType,
} from "./surface.js";

/**
 * Moons follow from the identity of their planet. They are not part of the generated sectors, so
 * worlds that already exist receive them without a new version of the sector generator. A published
 * version must never change.
 */
const MOON_GENERATOR_VERSION = 1;

/** Provisional: how many moons a planet has, each number is equally likely. */
const moonCounts: Readonly<Record<PlanetType, readonly number[]>> = {
  rocky: [0, 0, 1, 1, 2],
  ocean: [0, 1, 1, 2],
  ice: [0, 0, 1],
  "gas-giant": [1, 2, 3],
};

/** Moons are small, so they offer fewer places to land than a planet. */
const MOON_LANDING_ZONES = 2;

type Planet = Pick<StarSystem["planets"][number], "id" | "type" | "orbitalIndex">;

/** A planet or a moon: everything that can be claimed, mined and visited. */
export interface Body extends Planet {
  /** Position among the moons of the planet, null for the planet itself. */
  readonly moonIndex: number | null;
  /** The planet itself or the planet that a moon orbits. */
  readonly planetId: string;
}

export function moonsOf(planet: Planet): Array<Body & { readonly moonIndex: number }> {
  const digest = createHash("sha256")
    .update(`spacetravel/moons/v${MOON_GENERATOR_VERSION}/${planet.id}`)
    .digest();
  const counts = moonCounts[planet.type];
  const count = counts[digest.readUInt32BE(0) % counts.length]!;
  return Array.from({ length: count }, (_, moonIndex) => ({
    id:
      "pln_" +
      createHash("sha256")
        .update(`spacetravel/moon/v${MOON_GENERATOR_VERSION}/${planet.id}/${moonIndex}`)
        .digest("hex")
        .slice(0, 32),
    type: digest.readUInt8(4 + moonIndex) < 128 ? "rocky" : "ice",
    orbitalIndex: planet.orbitalIndex,
    moonIndex,
    planetId: planet.id,
  }));
}

/** All planets of a system, each followed by its moons. */
export const bodiesOf = (system: { readonly planets: readonly Planet[] }): Body[] =>
  system.planets.flatMap((planet) => [
    {
      id: planet.id,
      type: planet.type,
      orbitalIndex: planet.orbitalIndex,
      moonIndex: null,
      planetId: planet.id,
    },
    ...moonsOf(planet),
  ]);

export function surfaceOf(body: Pick<Body, "id" | "type" | "moonIndex">): PlanetSurface {
  const surface = generatePlanetSurface(body.id, body.type);
  if (body.moonIndex === null) return surface;
  const landingZones: readonly LandingZone[] = surface.landingZones.slice(0, MOON_LANDING_ZONES);
  return { ...surface, landingZones };
}
