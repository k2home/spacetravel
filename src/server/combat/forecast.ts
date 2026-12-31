import { createHash } from "node:crypto";
import { setImmediate as breathe } from "node:timers/promises";
import {
  fitModule,
  shipModules,
  slotFor,
  type ManagedShip,
  type ShipModule,
} from "../ships/service.js";
import { enemyTypes, type EnemyType } from "./enemies.js";
import {
  automaticAction,
  combatConfig,
  encounterWith,
  patrolArrives,
  resolveRound,
  type Danger,
  type EncounterState,
} from "./rules.js";

/** Fights that are tried out for one estimate. */
export const forecastConfig = { fights: 100, tipFrom: 0.05 } as const;

export interface FightForecast {
  readonly danger: Danger;
  readonly enemy: Pick<EncounterState["enemy"], "name" | "hull" | "attack"> & {
    readonly type: EnemyType;
  };
  /** Share of the fights that the ship's computer wins, with help of security forces. */
  readonly winChance: number;
  /** What would help most, or null if nothing makes a real difference. */
  readonly tip:
    | { readonly kind: "repair"; readonly winChance: number }
    | {
        readonly kind: "module";
        readonly moduleId: string;
        readonly moduleName: string;
        readonly winChance: number;
      }
    | null;
}

/** Repeatable numbers, so the same ship always sees the same estimate. */
function sequence(seed: string): () => number {
  let state = createHash("sha256").update(seed).digest().readUInt32BE(0);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

export function winChance(ship: ManagedShip, danger: Danger, type: EnemyType): number {
  const random = sequence(`spacetravel/forecast/v1/${danger}/${type}`);
  let won = 0;
  for (let fight = 0; fight < forecastConfig.fights; fight += 1) {
    let current = { ship, state: encounterWith(danger, type, random()) };
    for (;;) {
      const round = resolveRound(
        current.ship,
        current.state,
        automaticAction(current.ship, current.state),
        "hull",
        random,
      );
      current = round;
      if (round.outcome === "won") won += 1;
      if (round.outcome !== "waiting") break;
      if (patrolArrives(danger, round.state.rounds.length, random)) {
        won += 1;
        break;
      }
    }
  }
  return won / forecastConfig.fights;
}

/** The ship as it leaves a station: repaired and with full shields. */
const repaired = (ship: ManagedShip): ManagedShip => ({
  ...ship,
  hull: ship.maxHull,
  damageZones: [],
});

const helps = (module: ShipModule, ship: ManagedShip) =>
  module.quality === "standard" &&
  module.compatibleClasses.includes(ship.class) &&
  ["attack", "shield", "energy"].some((stat) => (module.stats[stat] ?? 0) > 0) &&
  // A better version of the same module is no reason to go back to the standard one.
  ship.modules[slotFor(ship, module)]?.split(".")[0] !== module.id;

export function forecastFight(ship: ManagedShip, danger: Danger, type: EnemyType): FightForecast {
  const { name, hull, attack } = encounterWith(danger, type).enemy;
  const chance = winChance(ship, danger, type);
  const enough = chance + forecastConfig.tipFrom;
  const enemy = { type, name, hull, attack };
  const healthy = repaired(ship);
  if (ship.hull < ship.maxHull || ship.damageZones.length > 0) {
    const repair = winChance(healthy, danger, type);
    if (repair >= enough) {
      return { danger, enemy, winChance: chance, tip: { kind: "repair", winChance: repair } };
    }
  }
  const [best] = shipModules
    .filter((module) => helps(module, ship))
    .map((module) => ({
      module,
      winChance: winChance(fitModule(ship, slotFor(ship, module), module.id), danger, type),
    }))
    .sort(
      (left, right) => right.winChance - left.winChance || left.module.cost - right.module.cost,
    );
  return {
    danger,
    enemy,
    winChance: chance,
    tip:
      best && best.winChance >= enough
        ? {
            kind: "module",
            moduleId: best.module.id,
            moduleName: best.module.name,
            winChance: best.winChance,
          }
        : null,
  };
}

const known = new Map<string, FightForecast[]>();
const maxKnown = 500;

/** Every fight this ship could get into. Remembered until the ship or the rules change. */
export async function forecastAll(ship: ManagedShip): Promise<readonly FightForecast[]> {
  const { class: shipClass, hull, maxHull, maxShield, maxEnergy, damageZones, modules } = ship;
  const key = JSON.stringify([
    [shipClass, hull, maxHull, maxShield, maxEnergy, damageZones, modules],
    [combatConfig, forecastConfig, shipModules.map((module) => module.stats)],
  ]);
  const found = known.get(key);
  if (found) return found;
  const result: FightForecast[] = [];
  for (const danger of ["guarded", "dangerous"] as const) {
    for (const type of enemyTypes) {
      if (type === "drones" && danger !== "dangerous") continue;
      result.push(forecastFight(ship, danger, type));
      // Other requests go on in between.
      await breathe();
    }
  }
  if (known.size >= maxKnown) known.delete(known.keys().next().value!);
  known.set(key, result);
  return result;
}
