import { attackValue, combatConfig, shipStatus, type Danger } from "../combat/rules.js";
import { explorationConfig } from "../exploration/rules.js";
import { shipProfile } from "../navigation/travel.js";
import { travelConfig } from "../navigation/space.js";
import { hourlyCost, upkeepConfig } from "../ships/costs.js";
import type { ManagedShip, ShipClass } from "../ships/service.js";
import { staffFactor } from "./technology.js";

export type OperationKind = "expedition" | "strike" | "defense";
/** Defences follow from raids and are not planned. */
export const operationKinds: readonly OperationKind[] = ["expedition", "strike"];

/** Provisional values (roadmap section 23). All tuning of joint operations is here. */
export const operationConfig = {
  maxFleets: 10,
  maxFleetShips: 10,
  /** Time at the destination, in hours. */
  siteHours: { expedition: 4, strike: 2, defense: 0 } satisfies Record<OperationKind, number>,
  maxTravelHours: 48,
  /** Credits per unit of fuel and for supplies of each ship. */
  fuelCredits: 1,
  supplyCredits: 10,
  /** Each participant strengthens the fleet by this share. */
  memberBonus: 0.05,
  maxMemberBonus: 0.5,
  /** Members count as available if they were active within this time. */
  activeHours: 24,
  /** Strength for the full chance of success. */
  requiredStrength: { secure: 0, guarded: 20, dangerous: 45 } satisfies Record<Danger, number>,
  chance: { lowest: 0.1, base: 0.25, highest: 0.95 },
  /** A failed operation still brings this share. */
  failureShare: 0.25,
  /** Larger ships bring more. */
  classShare: { scout: 1, courier: 2, frigate: 3 } satisfies Record<ShipClass, number>,
  scannerBonus: 0.25,
  /** Highest loss of hull, as a share of the maximum. No ship is lost. */
  damage: { secure: 0, guarded: 0.2, dangerous: 0.4 } satisfies Record<Danger, number>,
  /** Fights are more dangerous than expeditions. */
  fightDamage: 1.5,
  successDamage: 0.5,
  lowestHull: 0.1,
  artifactChance: 0.3,
  /** Finds for each share of a ship. */
  finds: {
    expedition: {
      secure: { "resource.iron-ore": 12, "resource.titanium-ore": 8, "resource.crystal": 1 },
      guarded: { "resource.titanium-ore": 10, "resource.helium-3": 6, "resource.crystal": 3 },
      dangerous: { "resource.titanium-ore": 15, "resource.crystal": 7 },
    },
    strike: {
      secure: {},
      guarded: { "component.metal-plate": 8, "component.circuit": 2 },
      dangerous: { "component.titanium-alloy": 6, "component.circuit": 4 },
    },
    defense: { secure: {}, guarded: {}, dangerous: {} },
  } as Record<OperationKind, Record<Danger, Readonly<Record<string, number>>>>,
  bountyCredits: { secure: 0, guarded: 100, dangerous: 200 } satisfies Record<Danger, number>,
  historySize: 10,
  sweepMs: 15_000,
} as const;

/** What the treasury pays, in credits, and how long the fleet is away. */
export function planOperation(
  kind: OperationKind,
  ships: readonly ManagedShip[],
  distance: number,
  siteHours: number = operationConfig.siteHours[kind],
): { readonly credits: number; readonly seconds: number; readonly travelHours: number } {
  const profiles = ships.map((ship) => shipProfile(ship));
  // The slowest ship sets the pace.
  const speed = Math.min(
    ...profiles.map(({ baseSpeed, engineDamage = 0 }) => baseSpeed * (1 - engineDamage)),
  );
  const travelHours = (2 * distance) / speed;
  const hours = travelHours + siteHours;
  const credits = ships.reduce((sum, ship, index) => {
    const fuel = (2 * distance * travelConfig.fuelPerLightUnit) / profiles[index]!.fuelEfficiency;
    return (
      sum +
      fuel * operationConfig.fuelCredits +
      operationConfig.supplyCredits +
      hourlyCost(ship) * hours
    );
  }, 0);
  return { credits: Math.ceil(credits), seconds: Math.ceil(hours * 3_600), travelHours };
}

export function fleetStrength(ships: readonly ManagedShip[], members: number): number {
  const { memberBonus, maxMemberBonus } = operationConfig;
  const force = ships.reduce(
    (sum, ship) => sum + attackValue(ship) * (ship.hull / ship.maxHull),
    0,
  );
  return force * (1 + Math.min(maxMemberBonus, members * memberBonus));
}

export function successChance(danger: Danger, strength: number): number {
  const { lowest, base, highest } = operationConfig.chance;
  const required = operationConfig.requiredStrength[danger];
  if (required === 0) return highest;
  const chance = base + (highest - base) * (strength / required);
  return Math.min(highest, Math.max(lowest, chance));
}

export interface OperationResult {
  readonly success: boolean;
  readonly items: ReadonlyArray<{ readonly itemId: string; readonly quantity: number }>;
  readonly bountyCredits: number;
  readonly ships: readonly ManagedShip[];
}

/** The result depends only on the arguments, so tests can replay it. */
export function resolveOperation(
  input: {
    readonly kind: OperationKind;
    readonly danger: Danger;
    readonly ships: readonly ManagedShip[];
    readonly distance: number;
    readonly members: number;
    /** Mechanics aboard limit the damage. */
    readonly mechanics: ReadonlyMap<string, number>;
    /** Already decided, for example by the fight for a base. */
    readonly success?: boolean;
  },
  random: () => number,
): OperationResult {
  const { kind, danger, ships, distance } = input;
  const config = operationConfig;
  const success =
    input.success ?? random() < successChance(danger, fleetStrength(ships, input.members));
  const share = success ? 1 : config.failureShare;
  const size = ships.reduce((sum, ship) => {
    const scanner = Object.values(ship.modules).includes(explorationConfig.scannerModuleId);
    const bonus = kind === "expedition" && scanner ? 1 + config.scannerBonus : 1;
    return sum + config.classShare[ship.class] * bonus;
  }, 0);
  const items = Object.entries(config.finds[kind][danger])
    .map(([itemId, count]) => ({ itemId, quantity: Math.floor(count * size * share) }))
    .filter((item) => item.quantity > 0);
  const rare = kind === "expedition" && danger === "dangerous" && success;
  if (rare && random() < config.artifactChance) {
    items.push({ itemId: "discovery.artifact", quantity: 1 });
  }
  const highest =
    config.damage[danger] *
    (kind === "expedition" ? 1 : config.fightDamage) *
    (success ? config.successDamage : 1);
  return {
    success,
    items,
    bountyCredits: kind === "strike" ? Math.floor(config.bountyCredits[danger] * size * share) : 0,
    ships: ships.map((ship) => {
      const factor = staffFactor(input.mechanics.get(ship.id) ?? 0);
      const loss = Math.round(ship.maxHull * highest * factor * random());
      // A badly damaged ship does not gain anything here.
      const lowest = Math.min(ship.hull, Math.ceil(ship.maxHull * config.lowestHull));
      const hull = Math.max(lowest, ship.hull - loss);
      const zones = (["bow", "port", "starboard", "aft"] as const).filter(
        (zone) => !ship.damageZones.includes(zone),
      );
      const hit = loss > 0 && random() < combatConfig.zoneDamageChance;
      const zone = hit ? zones[Math.floor(random() * zones.length)] : undefined;
      const damaged = {
        ...ship,
        hull,
        damageZones: zone ? [...ship.damageZones, zone] : ship.damageZones,
        wear: Math.min(100, (ship.wear ?? 0) + 2 * distance * upkeepConfig.wearPerLightUnit),
      };
      return { ...damaged, status: shipStatus(damaged) };
    }),
  };
}
