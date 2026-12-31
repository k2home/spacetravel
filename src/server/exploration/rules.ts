import { createHash } from "node:crypto";
import { foundBlueprint, qualityConfig } from "../crafting/blueprints.js";
import type { StarSystem } from "../world/generator.js";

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
} as const;

/** Anomalies only show up in a deep scan. */
export const requiredLevel = (type: LocationType): SurveyLevel => (type === "anomaly" ? 2 : 1);

/** Finds follow from the location, so asking again cannot change them. */
export function findsAt(location: { readonly id: string; readonly type: LocationType }): Find[] {
  const digest = createHash("sha256")
    .update("spacetravel/finds/v1/" + location.id)
    .digest();
  const fraction = (index: number) => digest.readUInt32BE(index * 4) / 2 ** 32;
  const amount = (min: number, max: number) => min + Math.floor(fraction(0) * (max - min + 1));
  switch (location.type) {
    case "settlement":
      return [];
    case "orbital-site":
      return [{ itemId: "resource.titanium-ore", quantity: amount(3, 8) }];
    case "wreck":
      return [
        { itemId: "component.metal-plate", quantity: amount(2, 6) },
        { itemId: "component.circuit", quantity: 1 },
      ];
    case "anomaly":
      if (fraction(1) > 1 - qualityConfig.anomalyChance) {
        return [{ itemId: foundBlueprint(fraction(2)).blueprintId, quantity: 1 }];
      }
      return fraction(1) < explorationConfig.artifactChance
        ? [{ itemId: "discovery.artifact", quantity: 1 }]
        : [{ itemId: "resource.crystal", quantity: amount(1, 3) }];
  }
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
