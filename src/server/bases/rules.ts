import type { PlanetType } from "../world/surface.js";

export type BaseModuleKind =
  "core" | "storage" | "extractor" | "factory" | "lab" | "defense" | "trade";
export type BaseSiteKind = "surface" | "orbital";

export interface BuildCost {
  readonly credits: number;
  readonly materials: Readonly<Record<string, number>>;
  readonly seconds: number;
}

const plate = "component.metal-plate";
const alloy = "component.titanium-alloy";
const circuit = "component.circuit";

/** Provisional balancing values (roadmap section 23). All tuning of claims and bases belongs here. */
export const baseConfig = {
  /** Consumed when a claim starts. */
  beaconItemId: "consumable.claim-beacon",
  /** Until then the planet is only reserved and the ship has to stay in the system. */
  claimSeconds: 600,
  /** Fee and yield depend on how attractive a planet is. */
  planets: {
    rocky: { claimCredits: 1_500, resource: "resource.iron-ore", unitsPerHour: 12 },
    ice: { claimCredits: 1_200, resource: "resource.water-ice", unitsPerHour: 20 },
    ocean: { claimCredits: 3_000, resource: "resource.deuterium", unitsPerHour: 8 },
    "gas-giant": { claimCredits: 2_000, resource: "resource.helium-3", unitsPerHour: 3 },
  } satisfies Record<PlanetType, { claimCredits: number; resource: string; unitsPerHour: number }>,
  /** Fee and yield of a moon compared to a planet of the same type. */
  moonShare: 0.5,
  /** In addition to one site for each landing zone. */
  orbitalSites: 1,
  maxModules: 6,
  /** Cargo units. */
  coreStorageUnits: 30,
  storageModuleUnits: 60,
  /** Energy, staff and supplies of one extractor, in credits. Only charged while it produces. */
  extractorHourlyCredits: 6,
  /** The same for a factory, charged for the whole job when it starts. */
  factoryHourlyCredits: 6,
  sweepMs: 15_000,
} as const;

/** What a planet or moon costs and yields. */
export function termsOf(type: PlanetType, moonIndex: number | null) {
  const { claimCredits, resource, unitsPerHour } = baseConfig.planets[type];
  const share = moonIndex === null ? 1 : baseConfig.moonShare;
  return {
    claimCredits: Math.round(claimCredits * share),
    resource,
    unitsPerHour: unitsPerHour * share,
  };
}

export const baseCosts: Readonly<Record<BaseSiteKind, BuildCost>> = {
  surface: {
    credits: 400,
    materials: { [plate]: 10, [alloy]: 2, [circuit]: 4 },
    seconds: 1_800,
  },
  orbital: {
    credits: 700,
    materials: { [plate]: 14, [alloy]: 5, [circuit]: 6 },
    seconds: 3_600,
  },
};

export const moduleCosts: Readonly<Record<Exclude<BaseModuleKind, "core">, BuildCost>> = {
  storage: { credits: 200, materials: { [plate]: 12 }, seconds: 1_200 },
  extractor: {
    credits: 300,
    materials: { [plate]: 8, [alloy]: 2, [circuit]: 4 },
    seconds: 1_800,
  },
  factory: {
    credits: 500,
    materials: { [plate]: 10, [alloy]: 4, [circuit]: 6 },
    seconds: 2_400,
  },
  /** Only for crews, because research belongs to them. */
  lab: {
    credits: 800,
    materials: { [plate]: 8, [alloy]: 4, [circuit]: 12 },
    seconds: 3_600,
  },
  /** Gun turrets against raids. */
  defense: {
    credits: 400,
    materials: { [plate]: 10, [alloy]: 6, [circuit]: 6 },
    seconds: 2_400,
  },
  /** Opens a public market. Its operator keeps a share of sales between other players. */
  trade: {
    credits: 600,
    materials: { [plate]: 10, [alloy]: 4, [circuit]: 10 },
    seconds: 3_600,
  },
};

/** Share of a sale in hundredths of a percent. */
export const baseMarketConfig = { feeBasisPoints: 300, maxFeeBasisPoints: 1_000 } as const;

export interface ProductionInput {
  /** Start of the first hour that is not settled yet. */
  readonly fromMs: number;
  readonly toMs: number;
  /** When each extractor was completed. */
  readonly extractorsReadyMs: readonly number[];
  readonly unitsPerHour: number;
  readonly hourlyCost: bigint;
  readonly balance: bigint;
}

const hourMs = 3_600_000;

/**
 * Whole hours between two times. An extractor counts from the first full hour after its completion.
 * As soon as the money runs out the base rests, so a balance never becomes negative.
 */
export function produce(input: ProductionInput): {
  readonly units: number;
  readonly cost: bigint;
  readonly settledMs: number;
} {
  const hours = Math.max(0, Math.floor((input.toMs - input.fromMs) / hourMs));
  let units = 0;
  let cost = 0n;
  for (let hour = 0; hour < hours; hour += 1) {
    const start = input.fromMs + hour * hourMs;
    const running = input.extractorsReadyMs.filter((ready) => ready <= start).length;
    const price = BigInt(running) * input.hourlyCost;
    if (running === 0) continue;
    if (cost + price > input.balance) break;
    cost += price;
    // The absolute hour decides about fractions, so nothing is lost if every hour is booked alone.
    const index = Math.floor(start / hourMs);
    const rate = running * input.unitsPerHour;
    units += Math.floor(rate * (index + 1) + 1e-6) - Math.floor(rate * index + 1e-6);
  }
  return { units, cost, settledMs: input.fromMs + hours * hourMs };
}
