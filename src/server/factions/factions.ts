import { createHash } from "node:crypto";
import type { SystemLocation } from "../navigation/travel.js";
import { SECTOR_EDGE_UNITS, SECTOR_HEIGHT_UNITS } from "../world/generator.js";

export type ReputationLevel = "hostile" | "unfriendly" | "neutral" | "friendly" | "allied";

export interface Faction {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly allyId: string;
  readonly rivalId: string;
}

/** Provisional factions. Names, relations and values stay open in roadmap section 23. */
export const factions: readonly Faction[] = [
  {
    id: "trade-league",
    name: "Handelsliga",
    description: "Händler und Reedereien, die offene Handelswege sichern.",
    allyId: "science-union",
    rivalId: "miners-guild",
  },
  {
    id: "science-union",
    name: "Forschungsunion",
    description: "Wissenschaftler, die unbekannte Systeme erforschen.",
    allyId: "trade-league",
    rivalId: "frontier-alliance",
  },
  {
    id: "miners-guild",
    name: "Bergbaugilde",
    description: "Bergleute und Hüttenbetriebe mit eigenen Stationen.",
    allyId: "frontier-alliance",
    rivalId: "trade-league",
  },
  {
    id: "frontier-alliance",
    name: "Grenzallianz",
    description: "Siedler, die abgelegene Systeme gemeinsam verwalten.",
    allyId: "miners-guild",
    rivalId: "science-union",
  },
];

export const reputationConfig = {
  limit: 1_000,
  missionCompleted: 20,
  /** Share of a mission's effect on the ally and, reversed, on the rival of the client. */
  allyShare: 0.25,
  rivalShare: -0.5,
  missionCancelled: -10,
  /** Sales to a station bring one point per this amount in the smallest currency unit. */
  saleMinorUnitsPerPoint: 5_000,
  /** Lowest points of each level, and the factor for station prices and mission rewards. */
  levels: [
    { level: "allied", from: 500, payFactor: 1.1 },
    { level: "friendly", from: 100, payFactor: 1.05 },
    { level: "neutral", from: -99, payFactor: 1 },
    { level: "unfriendly", from: -499, payFactor: 0.9 },
    { level: "hostile", from: -1_000, payFactor: 0.8 },
  ] satisfies ReadonlyArray<{ level: ReputationLevel; from: number; payFactor: number }>,
  /** Lowest points for missions that a faction gives only to trusted players. */
  trustedFrom: 100,
  territoriesPerSector: 3,
} as const;

export function standing(points: number) {
  const levels = reputationConfig.levels;
  return levels.find((entry) => points >= entry.from) ?? levels[levels.length - 1]!;
}

/** Lowest points of a level. */
export const levelFrom = (level: ReputationLevel): number =>
  reputationConfig.levels.find((entry) => entry.level === level)!.from;

export function adjustedPay(minorUnits: string, points: number): string {
  return String(Math.max(1, Math.round(Number(minorUnits) * standing(points).payFactor)));
}

/** Changes that one action for a faction causes, including its ally and its rival. */
export function missionEffects(factionId: string): ReadonlyMap<string, number> {
  const faction = factionById(factionId);
  const points = reputationConfig.missionCompleted;
  return new Map([
    [faction.id, points],
    [faction.allyId, Math.round(points * reputationConfig.allyShare)],
    [faction.rivalId, Math.round(points * reputationConfig.rivalShare)],
  ]);
}

export function factionById(id: string): Faction {
  const faction = factions.find((entry) => entry.id === id);
  if (!faction) throw new Error("Unknown faction " + id);
  return faction;
}

/** Factions with a territory in the sector. */
export function controllingFactions({ x, y, z }: SystemLocation["sector"]): string[] {
  const first = territorySeed(x, y, z).readUInt32BE(0) % factions.length;
  return Array.from(
    { length: reputationConfig.territoriesPerSector },
    (_, index) => factions[(first + index) % factions.length]!.id,
  );
}

const territorySeed = (x: number, y: number, z: number) =>
  createHash("sha256").update(`spacetravel/factions/v1/${x},${y},${z}`).digest();

/**
 * Each sector is divided into connected territories around fixed centres. An inhabited system
 * belongs to the owner of the closest one. Without `owners` these are the original factions.
 */
export function territoryOf(
  location: Pick<SystemLocation, "sector" | "localX" | "localY" | "localZ">,
  owners?: readonly string[] | null,
): { readonly faction: Faction; readonly distanceShare: number; readonly territory: number } {
  const { x, y, z } = location.sector;
  const digest = territorySeed(x, y, z);
  const first = digest.readUInt32BE(0) % factions.length;
  const centres = Array.from({ length: reputationConfig.territoriesPerSector }, (_, index) => {
    const at = (axis: number, extent: number) =>
      (digest.readUInt16BE(4 + index * 6 + axis * 2) / 0xffff - 0.5) * extent;
    return {
      territory: index,
      faction: owners?.[index]
        ? factionById(owners[index])
        : factions[(first + index) % factions.length]!,
      distanceShare:
        Math.hypot(
          at(0, SECTOR_EDGE_UNITS) - location.localX,
          at(1, SECTOR_EDGE_UNITS) - location.localY,
          at(2, SECTOR_HEIGHT_UNITS) - location.localZ,
        ) / SECTOR_EDGE_UNITS,
    };
  });
  return centres.reduce((best, entry) => (entry.distanceShare < best.distanceShare ? entry : best));
}

/** Services ask `FactionService.controller` instead, which knows about conquests. */
export function controllingFaction(
  location: Parameters<typeof territoryOf>[0],
  owners?: readonly string[] | null,
): Faction {
  return territoryOf(location, owners).faction;
}

/** What the stations of a faction are specialised in. All other factors are 1. */
export interface StationKind {
  readonly name: string;
  readonly marketFeeFactor: number;
  readonly surveyFactor: number;
  readonly craftingTimeFactor: number;
  readonly repairFactor: number;
}

const usual = { marketFeeFactor: 1, surveyFactor: 1, craftingTimeFactor: 1, repairFactor: 1 };

/** Provisional kinds and values (roadmap section 23), by the faction that owns the system. */
export const stationKinds: Readonly<Record<string, StationKind>> = {
  "trade-league": {
    ...usual,
    name: "Handelsbörse",
    marketFeeFactor: 0.5,
  },
  "science-union": {
    ...usual,
    name: "Forschungsstation",
    surveyFactor: 1.25,
  },
  "miners-guild": {
    ...usual,
    name: "Hüttenstation",
    craftingTimeFactor: 0.8,
  },
  "frontier-alliance": {
    ...usual,
    name: "Grenzfeste",
    repairFactor: 0.8,
  },
};

const advantages = {
  marketFeeFactor: "{percent} % weniger Gebühr auf Verkäufe an andere Spieler",
  surveyFactor: "{percent} % mehr Geld für Erkundungsdaten",
  craftingTimeFactor: "Herstellung an der Station dauert {percent} % kürzer",
  repairFactor: "Reparaturen an eigenen Schiffen kosten {percent} % weniger",
} as const;

/** For the client, which translates the texts before it fills in the numbers. */
export function stationView(factionId: string) {
  const kind = stationKindOf(factionId);
  return {
    name: kind.name,
    advantages: (Object.keys(advantages) as Array<keyof typeof advantages>)
      .filter((factor) => kind[factor] !== 1)
      .map((factor) => ({
        text: advantages[factor] as string,
        percent: Number(Math.abs(kind[factor] * 100 - 100).toFixed(1)),
      })),
  };
}

export function stationKindOf(factionId: string): StationKind {
  return stationKinds[factionById(factionId).id]!;
}

/** Factor for repairs. Friends pay less by the share by which they earn more. */
export const serviceFactor = (points: number) =>
  Number((2 - standing(points).payFactor).toFixed(2));
