import { createHash } from "node:crypto";
import { foundBlueprint, qualityConfig } from "../crafting/blueprints.js";
import type { StarSystem } from "../world/generator.js";
import { traitConfig, type PlanetTrait } from "../world/traits.js";
import type { LandingZone, SurfaceTerrain } from "../world/surface.js";

export type LocationType = StarSystem["locations"][number]["type"];
export type SurveyLevel = 1 | 2;

export interface Find {
  readonly itemId: string;
  readonly quantity: number;
}

/** Provisional balancing values (roadmap section 23). All exploration tuning belongs here. */
export const explorationConfig = {
  scannerModuleId: "survey-scanner",
  /** Credits for the data of a system by survey level. A better survey pays the difference. */
  dataCredits: { 1: 5, 2: 25 },
  uninhabitedFactor: 6,
  /** Old data loses value evenly over this time, down to the lowest share. */
  agingDays: 30,
  lowestDataShare: 0.5,
  firstDiscoveryCredits: 100,
  settlementReputation: 5,
  artifactChance: 0.2,
  logSize: 50,
  probe: { itemId: "consumable.probe", reach: 40 },
  /** Stations name the nearest uninhabited systems that nobody has discovered. */
  hints: { count: 3 },
  /** A few anomalies hide a relic. Whoever solves such a place first gets it. */
  relics: {
    items: [
      "relic.star-atlas",
      "relic.singing-crystal",
      "relic.frozen-flame",
      "relic.silent-clock",
      "relic.living-metal",
      "relic.last-message",
    ],
    chance: 0.01,
    keyItemId: "discovery.artifact",
    keys: 3,
    credits: 2_500,
  },
  /** Titanium ore, metal plates or crystals at special places. */
  finds: {
    "orbital-site": { min: 3, max: 8 },
    wreck: { min: 2, max: 6 },
    anomaly: { min: 1, max: 3 },
  },
  /** Resource with the smallest and largest amount around a landing zone. */
  zoneFinds: {
    rock: ["resource.iron-ore", 2, 6],
    crater: ["resource.titanium-ore", 1, 3],
    dust: ["resource.iron-ore", 1, 4],
    sand: ["resource.titanium-ore", 1, 3],
    ice: ["resource.water-ice", 3, 8],
    snow: ["resource.water-ice", 2, 6],
    vegetation: ["resource.deuterium", 1, 3],
    // Nobody can land there.
    water: ["resource.deuterium", 1, 3],
    cloud: ["resource.deuterium", 1, 3],
  } satisfies Record<SurfaceTerrain, readonly [string, number, number]>,
  zoneArtifactChance: 0.03,
} as const;

/** Anomalies only show up in a deep scan. */
export const requiredLevel = (type: LocationType): SurveyLevel => (type === "anomaly" ? 2 : 1);

/** Finds follow from the location, so asking again cannot change them. */
export function findsAt(location: { readonly id: string; readonly type: LocationType }): Find[] {
  const digest = createHash("sha256")
    .update("spacetravel/finds/v1/" + location.id)
    .digest();
  const fraction = (index: number) => digest.readUInt32BE(index * 4) / 2 ** 32;
  const amount = (type: keyof typeof explorationConfig.finds) => {
    const { min, max } = explorationConfig.finds[type];
    return min + Math.floor(fraction(0) * (max - min + 1));
  };
  switch (location.type) {
    case "settlement":
      return [];
    case "orbital-site":
      return [{ itemId: "resource.titanium-ore", quantity: amount("orbital-site") }];
    case "wreck":
      return [
        { itemId: "component.metal-plate", quantity: amount("wreck") },
        { itemId: "component.circuit", quantity: 1 },
      ];
    case "anomaly":
      if (fraction(1) > 1 - qualityConfig.anomalyChance) {
        return [{ itemId: foundBlueprint(fraction(2)).blueprintId, quantity: 1 }];
      }
      return fraction(1) < explorationConfig.artifactChance
        ? [{ itemId: "discovery.artifact", quantity: 1 }]
        : [{ itemId: "resource.crystal", quantity: amount("anomaly") }];
  }
}

/** The relic that an anomaly hides, or null for nearly all of them. */
export function relicAt(location: {
  readonly id: string;
  readonly type: LocationType;
}): string | null {
  if (location.type !== "anomaly") return null;
  const digest = createHash("sha256")
    .update("spacetravel/relics/v1/" + location.id)
    .digest();
  const { chance, items } = explorationConfig.relics;
  if (digest.readUInt32BE(0) / 2 ** 32 >= chance) return null;
  return items[digest.readUInt32BE(4) % items.length]!;
}

/** What lies around a landing zone. It follows from the place, like all other finds. */
export function findsAround(
  zone: Pick<LandingZone, "id" | "terrain">,
  trait: PlanetTrait | null = null,
): Find[] {
  const digest = createHash("sha256")
    .update("spacetravel/zone-finds/v1/" + zone.id)
    .digest();
  const fraction = (index: number) => digest.readUInt32BE(index * 4) / 2 ** 32;
  const luck = trait === "living" ? traitConfig.living.artifactFactor : 1;
  if (fraction(1) < explorationConfig.zoneArtifactChance * luck) {
    return [{ itemId: "discovery.artifact", quantity: 1 }];
  }
  const [itemId, min, max] = explorationConfig.zoneFinds[zone.terrain];
  return [{ itemId, quantity: min + Math.floor(fraction(0) * (max - min + 1)) }];
}

/** Credits a station pays for survey data that has not been sold at this level before. */
export function dataValue(
  survey: { readonly level: SurveyLevel; readonly soldLevel: 0 | SurveyLevel },
  inhabited: boolean,
  ageDays: number,
): number {
  const { dataCredits, agingDays, lowestDataShare, uninhabitedFactor } = explorationConfig;
  const paid = survey.soldLevel === 0 ? 0 : dataCredits[survey.soldLevel];
  const share = Math.max(
    lowestDataShare,
    1 - (Math.max(0, ageDays) / agingDays) * (1 - lowestDataShare),
  );
  const factor = inhabited ? 1 : uninhabitedFactor;
  return Math.max(0, Math.round((dataCredits[survey.level] - paid) * factor * share));
}
