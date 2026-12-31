import type { GeneratedSector, StarSystem } from "./generator.js";
import { moonsOf } from "./moons.js";
import { planetTrait, starTrait } from "./traits.js";

/** Rough data only for systems that nobody has discovered yet. */
export function publicSystem(system: StarSystem, charted: boolean) {
  return {
    id: system.id,
    name: system.name,
    localX: system.localX,
    localY: system.localY,
    localZ: system.localZ,
    star: system.star,
    trait: starTrait(system),
    charted,
    inhabited: system.npcPresence,
    planets: charted
      ? system.planets.map((planet) => ({
          id: planet.id,
          type: planet.type,
          orbitalIndex: planet.orbitalIndex,
          trait: planetTrait(planet),
          moons: moonsOf(planet).map(({ id, type, moonIndex }) => ({ id, type, moonIndex })),
        }))
      : [],
    locations: charted ? system.locations.map(({ id, type }) => ({ id, type })) : [],
  };
}

export function publicSector(sector: GeneratedSector, charted: ReadonlySet<string>) {
  return {
    id: sector.id,
    coordinates: sector.coordinates,
    generatorVersion: sector.generatorVersion,
    galacticRegion: sector.galacticRegion,
    systems: sector.systems.map((system) => publicSystem(system, charted.has(system.id))),
  };
}

export type PublicSystem = ReturnType<typeof publicSystem>;
export type PublicSector = ReturnType<typeof publicSector>;
