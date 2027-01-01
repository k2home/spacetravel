import { createHash } from "node:crypto";
import { recipes } from "../crafting/recipes.js";
import { scarcityFactor } from "../../shared/pricing.js";
import { controllingFactions } from "../factions/factions.js";
import type { SectorCoordinates } from "../world/generator.js";

/**
 * Simulation of the regional economy. A region is one sector. Every function here is pure and
 * depends only on its input, so that a test economy can be repeated exactly.
 */

export interface Good {
  /** Average price in the smallest unit of the currency. */
  readonly price: number;
  /** Shares of the usual stock per tick, before regional differences. */
  readonly production: number;
  readonly consumption: number;
  readonly group: "ore" | "water" | "energy" | "industry" | "curiosity";
}

/** Provisional values (roadmap section 23). All tuning of the regional economy belongs here. */
export const economyConfig = {
  tickMs: 3_600_000,
  sweepMs: 60_000,
  /** After a longer standstill only this many ticks are caught up. */
  maxCatchUpTicks: 720,
  /** A region that is seen for the first time has already lived through this many ticks. */
  warmUpTicks: 96,
  /** The usual stock of each good is worth this much. */
  targetValue: 2_000_000,
  minimumTarget: 40,
  minimumStock: 0.02,
  maximumStock: 4,
  /** Share of the gap to the usual stock that distant suppliers close per tick. */
  drift: 0.02,
  /** Stocks are noted this often for the course of prices, and forgotten after some days. */
  history: { ticks: 4, days: 7 },
  /** Production and consumption of a region differ by up to this share. */
  regionalSpread: 0.6,
  /** Extra production of goods that a faction of the region specialises in. */
  specialityBonus: 0.4,
  cycle: { minimumTicks: 96, maximumTicks: 288, amplitude: 0.3 },
  transport: {
    /** NPC haulers move goods if the neighbour pays this many times as much. */
    minimumGap: 1.25,
    share: 0.04,
    ticks: 6,
  },
  crisis: {
    /** Chance per tick of a calm region with sufficient supply. */
    chance: 1 / 600,
    maximum: 3,
    minimumTicks: 24,
    maximumTicks: 96,
    /** Goods below this share of the usual stock make a crisis more likely. */
    shortage: 0.45,
    shortageFactor: 0.5,
    runningFactor: 2,
    neighbourFactor: 1.5,
  },
} as const;

export const goods: Readonly<Record<string, Good>> = {
  "resource.iron-ore": { price: 200, production: 0.036, consumption: 0.02, group: "ore" },
  "resource.titanium-ore": { price: 700, production: 0.027, consumption: 0.02, group: "ore" },
  "resource.water-ice": { price: 120, production: 0.025, consumption: 0.025, group: "water" },
  "resource.crystal": { price: 4_500, production: 0.03, consumption: 0.02, group: "ore" },
  "resource.deuterium": { price: 300, production: 0.025, consumption: 0.025, group: "energy" },
  "resource.helium-3": { price: 900, production: 0.025, consumption: 0.025, group: "energy" },
  "component.metal-plate": { price: 1_200, production: 0.02, consumption: 0.02, group: "industry" },
  "component.titanium-alloy": {
    price: 3_000,
    production: 0.02,
    consumption: 0.02,
    group: "industry",
  },
  "component.circuit": { price: 2_900, production: 0.02, consumption: 0.02, group: "industry" },
  "discovery.artifact": { price: 25_000, production: 0, consumption: 0.002, group: "curiosity" },
};

/** Stations buy curiosities, but do not sell them. */
export const isSoldByStations = (itemId: string) =>
  goods[itemId] !== undefined && goods[itemId].group !== "curiosity";

const specialities: Readonly<Record<string, readonly string[]>> = {
  "miners-guild": ["resource.iron-ore", "resource.titanium-ore"],
  "science-union": ["resource.crystal", "component.circuit"],
  "trade-league": ["component.metal-plate", "component.titanium-alloy"],
  "frontier-alliance": ["resource.water-ice", "resource.deuterium", "resource.helium-3"],
};

export type CrisisKind = "strike" | "energy" | "water" | "blockade" | "epidemic";
export interface Crisis {
  readonly kind: CrisisKind;
  readonly startedTick: number;
  readonly endsTick: number;
}
interface Shipment {
  readonly itemId: string;
  readonly quantity: number;
  readonly arrivesTick: number;
}
export interface Region {
  readonly sector: SectorCoordinates;
  readonly stocks: Readonly<Record<string, number>>;
  readonly crises: readonly Crisis[];
  /** Goods that NPC haulers are bringing. */
  readonly shipments: readonly Shipment[];
}

type Effects = {
  readonly [group in Good["group"] | "transport"]?: { production?: number; consumption?: number };
};
/** Several crises multiply their effects. */
export const crisisEffects: Readonly<Record<CrisisKind, Effects>> = {
  strike: { ore: { production: 0.3 } },
  energy: {
    energy: { production: 0.5, consumption: 1.6 },
    industry: { production: 0.5 },
    ore: { production: 0.8 },
  },
  water: { water: { production: 0.5, consumption: 1.8 } },
  blockade: { transport: { production: 0.15 } },
  epidemic: {
    ore: { production: 0.7 },
    industry: { production: 0.6 },
    water: { consumption: 1.4 },
  },
};

/** Usual stock of a good. It depends on the price alone and gives prices their meaning. */
export function targetStock(itemId: string): number {
  const { targetValue, minimumTarget } = economyConfig;
  return Math.max(minimumTarget, Math.round(targetValue / goods[itemId]!.price));
}

export const regionKey = ({ x, y, z }: SectorCoordinates) => `${x},${y},${z}`;

/** Reproducible numbers from zero to one. */
function random(...parts: Array<string | number>): (index: number) => number {
  const digest = createHash("sha256")
    .update("economy/v1/" + parts.join("/"))
    .digest();
  return (index) => digest.readUInt32BE(index * 4) / 0x1_0000_0000;
}

/** Lasting traits of a region: who lives there, what it is good at and its business cycle. */
export function regionTraits(seed: string, sector: SectorCoordinates) {
  const key = regionKey(sector);
  const cycle = random(seed, key, "cycle");
  const { minimumTicks, maximumTicks } = economyConfig.cycle;
  const special = new Set(controllingFactions(sector).flatMap((id) => specialities[id] ?? []));
  const traits = Object.fromEntries(
    Object.keys(goods).map((itemId) => {
      const roll = random(seed, key, itemId);
      const spread = (index: number) => 1 + (roll(index) * 2 - 1) * economyConfig.regionalSpread;
      const bonus = special.has(itemId) ? 1 + economyConfig.specialityBonus : 1;
      return [itemId, { production: spread(0) * bonus, consumption: spread(1) }];
    }),
  );
  return {
    goods: traits as Readonly<Record<string, { production: number; consumption: number }>>,
    period: minimumTicks + cycle(0) * (maximumTicks - minimumTicks),
    phase: cycle(1),
  };
}
type Traits = ReturnType<typeof regionTraits>;

/** Demand compared to the average, and whether it is growing. */
export function businessCycle({ period, phase }: Pick<Traits, "period" | "phase">, tick: number) {
  const angle = 2 * Math.PI * (tick / period + phase);
  return {
    demand: 1 + economyConfig.cycle.amplitude * Math.sin(angle),
    rising: Math.cos(angle) > 0,
  };
}

function effectOf(
  crises: readonly Crisis[],
  group: keyof Effects,
  side: "production" | "consumption",
): number {
  return crises.reduce((sum, { kind }) => sum * (crisisEffects[kind][group]?.[side] ?? 1), 1);
}

const supply = (region: Region, itemId: string) =>
  (region.stocks[itemId] ?? targetStock(itemId)) / targetStock(itemId);

/** One hour of production, consumption, arrivals and crises within a region. */
function live(
  seed: string,
  region: Region,
  traits: Traits,
  tick: number,
  neighbourCrises: number,
): Region {
  const crises = region.crises.filter((crisis) => crisis.endsTick > tick);
  const demand = businessCycle(traits, tick).demand;
  const stocks: Record<string, number> = {};
  for (const itemId of Object.keys(goods)) {
    stocks[itemId] = region.stocks[itemId] ?? targetStock(itemId);
  }
  for (const { itemId, quantity, arrivesTick } of region.shipments) {
    if (arrivesTick <= tick) stocks[itemId]! += quantity;
  }
  const drift = economyConfig.drift * effectOf(crises, "transport", "production");
  for (const [itemId, good] of Object.entries(goods)) {
    const target = targetStock(itemId);
    const trait = traits.goods[itemId]!;
    const before = stocks[itemId]!;
    let produced = good.production * target * trait.production;
    produced *= effectOf(crises, good.group, "production");
    // Factories need materials from the same region.
    const recipe = good.group === "industry" && recipes.find((entry) => entry.itemId === itemId);
    if (recipe) {
      const materials = Object.entries(recipe.materials);
      const available = materials.map(([id]) => Math.min(1, (stocks[id]! / targetStock(id)) * 2));
      produced *= Math.min(...available);
      for (const [id, count] of materials) {
        stocks[id] = Math.max(0, stocks[id]! - (produced / recipe.output) * count);
      }
    }
    // High prices reduce demand.
    const consumed =
      (good.consumption * target * trait.consumption * demand) / scarcityFactor(before, target);
    const imported = (target - before) * drift;
    stocks[itemId] =
      stocks[itemId]! +
      produced -
      Math.min(before, consumed * effectOf(crises, good.group, "consumption")) +
      imported;
  }
  for (const itemId of Object.keys(goods)) {
    const target = targetStock(itemId);
    const { minimumStock, maximumStock } = economyConfig;
    stocks[itemId] =
      Math.round(
        Math.min(maximumStock * target, Math.max(minimumStock * target, stocks[itemId]!)) * 100,
      ) / 100;
  }
  const next: Region = {
    sector: region.sector,
    stocks,
    crises,
    shipments: region.shipments.filter((shipment) => shipment.arrivesTick > tick),
  };
  const started = newCrisis(seed, next, tick, neighbourCrises);
  return started ? { ...next, crises: [...crises, started] } : next;
}

/** Shortages, running crises and troubled neighbours all make the next crisis more likely. */
function newCrisis(
  seed: string,
  region: Region,
  tick: number,
  neighbourCrises: number,
): Crisis | null {
  const config = economyConfig.crisis;
  if (region.crises.length >= config.maximum) return null;
  const roll = random(seed, regionKey(region.sector), "crisis", tick);
  const short = Object.keys(goods).filter(
    (itemId) => isSoldByStations(itemId) && supply(region, itemId) < config.shortage,
  );
  const chance =
    config.chance *
    (1 + short.length * config.shortageFactor) *
    config.runningFactor ** region.crises.length *
    (neighbourCrises > 0 ? config.neighbourFactor : 1);
  if (roll(0) >= chance) return null;
  const free = (Object.keys(crisisEffects) as CrisisKind[]).filter(
    (kind) => !region.crises.some((crisis) => crisis.kind === kind),
  );
  // A lack of water or energy leads to the crisis of the same name.
  const cause = (["water", "energy"] as const).find(
    (kind) => free.includes(kind) && short.some((itemId) => goods[itemId]!.group === kind),
  );
  const kind = cause ?? free[Math.floor(roll(1) * free.length)]!;
  const length = config.minimumTicks + roll(2) * (config.maximumTicks - config.minimumTicks);
  return { kind, startedTick: tick, endsTick: tick + Math.round(length) };
}

/** NPC haulers buy where goods are cheap and sell to the neighbour that pays more. */
function transport(regions: Map<string, Region>, tick: number): void {
  const { minimumGap, share, ticks } = economyConfig.transport;
  const blocked = (region: Region) => region.crises.some((crisis) => crisis.kind === "blockade");
  for (const [key, from] of [...regions].sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (blocked(from)) continue;
    const { x, y, z } = from.sector;
    const neighbours = neighbourSectors({ x, y, z })
      .map((sector) => regions.get(regionKey(sector)))
      .filter((region): region is Region => region !== undefined && !blocked(region));
    for (const itemId of Object.keys(goods).filter(isSoldByStations)) {
      const target = targetStock(itemId);
      const price = (region: Region) => scarcityFactor(region.stocks[itemId]!, target);
      const best = neighbours
        .map((region) => regions.get(regionKey(region.sector))!)
        .reduce<Region | null>((a, b) => (a && price(a) >= price(b) ? a : b), null);
      const source = regions.get(key)!;
      if (!best || price(best) < price(source) * minimumGap) continue;
      const quantity = Math.floor(Math.min(share * target, source.stocks[itemId]! / 2));
      if (quantity < 1) continue;
      const stocks = { ...source.stocks, [itemId]: source.stocks[itemId]! - quantity };
      regions.set(key, { ...source, stocks });
      const shipment = { itemId, quantity, arrivesTick: tick + ticks };
      regions.set(regionKey(best.sector), { ...best, shipments: [...best.shipments, shipment] });
    }
  }
}

export function neighbourSectors({ x, y, z }: SectorCoordinates): SectorCoordinates[] {
  return [
    { x: x - 1, y, z },
    { x: x + 1, y, z },
    { x, y: y - 1, z },
    { x, y: y + 1, z },
    { x, y, z: z - 1 },
    { x, y, z: z + 1 },
  ];
}

/** Lives through the ticks after `lastTick` up to `tick` in all regions together. */
export function advanceEconomy(
  seed: string,
  regions: readonly Region[],
  lastTick: number,
  tick: number,
): Region[] {
  const traits = new Map(
    regions.map(({ sector }) => [regionKey(sector), regionTraits(seed, sector)]),
  );
  let current = new Map(regions.map((region) => [regionKey(region.sector), region]));
  const first = Math.max(lastTick, tick - economyConfig.maxCatchUpTicks) + 1;
  for (let now = first; now <= tick; now += 1) {
    const before = current;
    current = new Map(
      [...before].map(([key, region]) => {
        const crises = neighbourSectors(region.sector).reduce(
          (sum, sector) => sum + (before.get(regionKey(sector))?.crises.length ?? 0),
          0,
        );
        return [key, live(seed, region, traits.get(key)!, now, crises)];
      }),
    );
    transport(current, now);
  }
  return [...current.values()];
}

/** State of a region that nobody has visited yet. */
export function initialRegion(seed: string, sector: SectorCoordinates, tick: number): Region {
  const { x, y, z } = sector;
  const start: Region = { sector: { x, y, z }, stocks: {}, crises: [], shipments: [] };
  return advanceEconomy(seed, [start], tick - economyConfig.warmUpTicks, tick)[0]!;
}
