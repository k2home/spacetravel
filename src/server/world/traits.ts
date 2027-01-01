import { createHash } from "node:crypto";
import type { StarSystem } from "./generator.js";

/**
 * Special stars and planets. Like moons they follow from the identity of the star or planet and are
 * not part of the generated sectors, so no published generator has to change.
 */
export type StarTrait = "pulsar" | "giant" | "dark-cloud";
export type PlanetTrait = "ringed" | "volcanic" | "crystalline" | "living";

/** Provisional balancing values. All effects of special places belong here. */
export const traitConfig = {
  /** Data about the system is worth more. */
  pulsar: { surveyFactor: 2 },
  /** Its wind carries gas, so collectors fill faster. */
  giant: { gasFactor: 1.5 },
  /** Pirates find fewer ships. */
  darkCloud: { share: 0.03, attackFactor: 0.5 },
  /** Larger deposits. Bases store part of their goods in the rings. */
  ringed: {
    share: { "gas-giant": 0.15, ice: 0.05, rocky: 0.03, ocean: 0.03 },
    capacityFactor: 2,
    baseStorageFactor: 1.5,
  },
  /** Ore lies open, so ships and extractors mine it faster. */
  volcanic: { share: 0.06, oreFactor: 1.5, baseYieldFactor: 1.5 },
  /** Always has resonance crystals. They time the factories, which need this share of the time. */
  crystalline: { share: 0.02, capacityFactor: 2, baseFactoryFactor: 0.75 },
  /** Old ruins: more artifacts around the landing zones. The air can be breathed, which makes bases cheaper. */
  living: { share: 0.1, artifactFactor: 5, baseCostFactor: 0.5 },
} as const;

const fraction = (id: string) =>
  createHash("sha256")
    .update("spacetravel/traits/v1/" + id)
    .digest()
    .readUInt32BE(0) /
  2 ** 32;

export function starTrait({ id, star }: Pick<StarSystem, "id" | "star">): StarTrait | null {
  if (star.type === "neutron") return "pulsar";
  if (star.type === "giant") return "giant";
  return fraction(id) < traitConfig.darkCloud.share ? "dark-cloud" : null;
}

/** Moons have no special properties. */
export function planetTrait(planet: {
  readonly id: string;
  readonly type: StarSystem["planets"][number]["type"];
  readonly moonIndex?: number | null;
}): PlanetTrait | null {
  if (typeof planet.moonIndex === "number") return null;
  const { ringed, volcanic, crystalline, living } = traitConfig;
  let rest = fraction(planet.id);
  const hits = (share: number) => (rest -= share) < 0;
  if (hits(ringed.share[planet.type])) return "ringed";
  if (planet.type === "rocky" && hits(volcanic.share)) return "volcanic";
  if ((planet.type === "rocky" || planet.type === "ice") && hits(crystalline.share)) {
    return "crystalline";
  }
  return planet.type === "ocean" && hits(living.share) ? "living" : null;
}

/** What a special planet changes for the bases on it. */
export const baseEffects = (trait: PlanetTrait | null) => ({
  /** Yield of the extractors. */
  yield: trait === "volcanic" ? traitConfig.volcanic.baseYieldFactor : 1,
  /** Room in the storage. */
  storage: trait === "ringed" ? traitConfig.ringed.baseStorageFactor : 1,
  /** Time that the factories need. */
  factoryTime: trait === "crystalline" ? traitConfig.crystalline.baseFactoryFactor : 1,
  /** Running costs of extractors and factories. */
  cost: trait === "living" ? traitConfig.living.baseCostFactor : 1,
});
