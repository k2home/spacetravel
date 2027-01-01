import type { PlanetTrait } from "./traitWords.js";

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
  /** Share of the usual running costs of the factories. */
  jobCostFactor: number;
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
  trait: PlanetTrait | null;
  maxModules: number;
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
  beaconItemId: string;
  /** The cheapest claim anywhere. */
  lowestFeeMinorUnits: string;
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
      trait: PlanetTrait | null;
      feeMinorUnits: string;
      sites: number;
      claim: { status: "reserved" | "owned"; ownerName: string | null } | null;
    }>;
  }>;
  containers: Container[];
};

/** The cost of several runs of a recipe. */
export const costOfRuns = (
  cost: Cost,
  runs: number,
  durationFactor = 1,
  creditsFactor = 1,
): Cost => ({
  creditsMinorUnits: String(Math.ceil(Number(cost.creditsMinorUnits) * runs * creditsFactor)),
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

export type FirstBaseStep =
  "credits" | "beacon" | "planet" | "claim" | "materials" | "build" | "extractor";

/** The way to the first base of an own that produces something. Null once it does. */
export function firstBaseSteps(
  data: Pick<
    Bases,
    | "planets"
    | "nearby"
    | "containers"
    | "costs"
    | "beaconItemId"
    | "balanceMinorUnits"
    | "lowestFeeMinorUnits"
  >,
): Array<{ id: FirstBaseStep; done: boolean }> | null {
  const planets = data.planets.filter((planet) => planet.owner.type === "player");
  const bases = planets.flatMap((planet) => planet.bases);
  const finished = (kind: ModuleKind) =>
    bases.some((base) => base.modules.some((module) => module.kind === kind && module.completed));
  if (finished("extractor")) return null;
  const claimed = planets.length > 0;
  const owned = planets.filter((planet) => planet.status === "owned");
  const fees = data.nearby.flatMap((system) =>
    system.planets.filter((planet) => !planet.claim).map((planet) => BigInt(planet.feeMinorUnits)),
  );
  const fee = fees.length
    ? fees.reduce((left, right) => (left < right ? left : right))
    : BigInt(data.lowestFeeMinorUnits);
  // A gas giant has no ground to build on.
  const kind: SiteKind =
    owned.length > 0 &&
    !owned.some((planet) => planet.freeSites.some((site) => site.kind === "surface"))
      ? "orbital"
      : "surface";
  const holds = data.containers.filter((container) => container.shipId !== null);
  const beacon = holds.some((hold) =>
    hold.stacks.some((stack) => stack.itemId === data.beaconItemId),
  );
  const supplied = holds.some((hold) => {
    const missing = missingFor(data.costs[kind], hold.stacks, data.balanceMinorUnits);
    return !missing.money && missing.materials.length === 0;
  });
  return [
    { id: "credits", done: claimed || BigInt(data.balanceMinorUnits) >= fee },
    { id: "beacon", done: claimed || beacon },
    { id: "planet", done: claimed || fees.length > 0 },
    { id: "claim", done: owned.length > 0 },
    { id: "materials", done: bases.length > 0 || supplied },
    { id: "build", done: finished("core") },
    { id: "extractor", done: false },
  ];
}
