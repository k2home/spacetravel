export type Stack = { id: string; itemId: string; name: string; quantity: number };
export type Cost = {
  creditsMinorUnits: string;
  seconds: number;
  materials: Array<{ itemId: string; name: string; quantity: number }>;
};
export type SiteKind = "surface" | "orbital";
export type ModuleKind = "core" | "storage" | "extractor" | "factory" | "lab" | "defense" | "trade";
export type PlanetType = "rocky" | "gas-giant" | "ice" | "ocean";
export type Base = {
  id: string;
  name: string;
  kind: SiteKind;
  operating: boolean;
  capacityUnits: number;
  usedUnits: number;
  stacks: Stack[];
  modules: Array<{ id: string; kind: ModuleKind; completed: boolean; finishesAt: string }>;
  /** Running, or waiting for room in the storage. */
  jobs: Array<{
    id: string;
    itemName: string;
    quantity: number;
    delivered: number;
    finishesAt: string;
  }>;
  /** Share of the usual time that the factories need. */
  jobDurationFactor: number;
  defense: {
    turrets: number;
    guards: number;
    guardsUntil: string | null;
    ships: number;
    fleets: number;
    protection: number;
    protectedUntil: string | null;
    total: number;
  };
  market: { name: string; feeBasisPoints: number } | null;
  raid: {
    status: "announced" | "won" | "lost";
    strength: number;
    strikesAt: string;
    stolen: Array<{ itemName: string; quantity: number }>;
  } | null;
  production: { itemName: string; unitsPerHour: number; hourlyCostMinorUnits: string } | null;
};
export type OwnPlanet = {
  owner: { type: "player" | "crew"; name: string | null };
  rights: { build: boolean; operate: boolean; goods: boolean; defense: boolean };
  protection: {
    factionName: string;
    costMinorUnits: string;
    days: number;
    requiredReputation: number;
    trusted: boolean;
  } | null;
  /** The account that pays here: the own one or the treasury of the crew. */
  balanceMinorUnits: string;
  planetId: string;
  systemId: string;
  systemName: string;
  sector: { x: number; y: number; z: number };
  orbitalIndex: number;
  moonIndex: number | null;
  type: PlanetType;
  status: "reserved" | "owned";
  completesAt: string;
  freeSites: Array<{ id: string; kind: SiteKind }>;
  bases: Base[];
};
export type Container = {
  id: string;
  /** Set for the hold of a ship. */
  shipId: string | null;
  name: string | null;
  systemId: string | null;
  stacks: Stack[];
};
export type Bases = {
  serverTime: string;
  currency: { name: string; fractionDigits: number };
  balanceMinorUnits: string;
  claimSeconds: number;
  maxModules: number;
  costs: Record<SiteKind | "storage" | "extractor" | "factory" | "lab" | "defense" | "trade", Cost>;
  maxMarketFeeBasisPoints: number;
  /** Costs apply to one guard. */
  guards: { max: number; days: number; costMinorUnits: string };
  maxRuns: number;
  /** Costs apply to one run. */
  recipes: Array<{ id: string; itemName: string; output: number; cost: Cost }>;
  crew: { name: string; balanceMinorUnits: string; mayClaim: boolean } | null;
  planets: OwnPlanet[];
  nearby: Array<{
    systemName: string;
    charted: boolean;
    ships: Array<{ id: string; name: string; beacons: number }>;
    planets: Array<{
      planetId: string;
      orbitalIndex: number;
      moonIndex: number | null;
      type: PlanetType;
      feeMinorUnits: string;
      sites: number;
      claim: { status: "reserved" | "owned"; ownerName: string | null } | null;
    }>;
  }>;
  containers: Container[];
};

/** The cost of several runs of a recipe. */
export const costOfRuns = (cost: Cost, runs: number, durationFactor = 1): Cost => ({
  creditsMinorUnits: String(Number(cost.creditsMinorUnits) * runs),
  seconds: Math.ceil(cost.seconds * runs * durationFactor),
  materials: cost.materials.map((entry) => ({ ...entry, quantity: entry.quantity * runs })),
});

/** What is missing to pay for a construction. Only a hint, because the server checks again. */
export function missingFor(
  cost: Cost,
  hold: readonly Stack[],
  balanceMinorUnits: string,
): { readonly materials: ReadonlyArray<{ name: string; quantity: number }>; money: boolean } {
  return {
    materials: cost.materials.flatMap(({ itemId, name, quantity }) => {
      const present = hold
        .filter((stack) => stack.itemId === itemId)
        .reduce((sum, stack) => sum + stack.quantity, 0);
      return present < quantity ? [{ name, quantity: quantity - present }] : [];
    }),
    money: BigInt(balanceMinorUnits) < BigInt(cost.creditsMinorUnits),
  };
}
