import { shipModules, type ManagedShip, type ShipClass } from "./service.js";

/** Provisional balancing values (roadmap section 23). All tuning of running costs is here. */
export const upkeepConfig = {
  /** Credits per hour of travel, by size of the ship. */
  hourlyCredits: {
    scout: 3,
    courier: 8,
    explorer: 10,
    miner: 12,
    freighter: 16,
    frigate: 20,
  } satisfies Record<ShipClass, number>,
  /** Better equipment needs more care: this share of its price per hour. */
  hourlyModuleShare: 0.004,
  /** Wear in percent per light unit, and as a penalty if nobody pays. */
  wearPerLightUnit: 0.02,
  unpaidWear: 5,
  /** From this wear on a ship gets slower, down to the lowest share at 100 percent. */
  slowFrom: 50,
  slowest: 0.75,
  /** Credits for removing one percent of wear. */
  maintenanceCredits: {
    scout: 2,
    courier: 4,
    explorer: 5,
    miner: 5,
    freighter: 7,
    frigate: 8,
  } satisfies Record<ShipClass, number>,
  sweepMs: 15_000,
  /** Period of the summary for the player. */
  reportDays: 7,
} as const;

/** Credits per hour while a ship travels. */
export function hourlyCost(ship: Pick<ManagedShip, "class" | "modules">): number {
  const modules = Object.values(ship.modules).reduce(
    (sum, id) => sum + (shipModules.find((module) => module.id === id)?.cost ?? 0),
    0,
  );
  return upkeepConfig.hourlyCredits[ship.class] + modules * upkeepConfig.hourlyModuleShare;
}

/** In the smallest unit of the currency. */
export const travelCost = (ship: Pick<ManagedShip, "class" | "modules">, seconds: number): number =>
  Math.round((hourlyCost(ship) * 100 * seconds) / 3_600);

/** Share of the usual speed that a worn ship still reaches. */
export function wearFactor(wear = 0): number {
  const { slowFrom, slowest } = upkeepConfig;
  return 1 - (Math.max(0, wear - slowFrom) / (100 - slowFrom)) * (1 - slowest);
}

export const maintenanceCost = (ship: Pick<ManagedShip, "class" | "wear">): number =>
  Math.floor(ship.wear ?? 0) * upkeepConfig.maintenanceCredits[ship.class];
