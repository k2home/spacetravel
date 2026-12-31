import { territoryOf } from "../factions/factions.js";
import type { SystemLocation } from "../navigation/travel.js";
import { failureConfig, failuresOf, usableShield } from "../ships/failures.js";
import { moduleStat, type ManagedShip, type ShipDamageZone } from "../ships/service.js";

export type Danger = "secure" | "guarded" | "dangerous";
export type CombatAction = "attack" | "boost" | "retreat";
export type CombatTarget = "hull" | "weapons" | "drive";

export interface CombatRound {
  readonly action: CombatAction;
  readonly target: CombatTarget | null;
  /** Damage dealt to the pirates and taken from them. */
  readonly dealt: number;
  readonly taken: number;
  /** System of the pirates that failed in this round. */
  readonly disabled: "weapons" | "drive" | null;
  /** Part of the own ship that was damaged in this round. */
  readonly damagedZone: ShipDamageZone | null;
  readonly escaped: boolean;
}

export interface EncounterState {
  readonly enemy: {
    /** Missing in older encounters, which were all with pirates. */
    readonly kind?: "pirates" | "drones";
    readonly name: string;
    readonly hull: number;
    readonly maxHull: number;
    readonly attack: number;
    readonly weaponsDisabled: boolean;
    readonly driveDisabled: boolean;
  };
  /** Null until the first round, then the remaining shield of the own ship. */
  readonly shield: number | null;
  readonly boostUsed: boolean;
  readonly rounds: readonly CombatRound[];
  readonly loot: ReadonlyArray<{ readonly itemId: string; readonly quantity: number }>;
  readonly recoveryCredits: number;
  /** Set if the defeat destroyed the ship. */
  readonly lostShipName?: string;
  /** The mission that led into this fight. */
  readonly missionId?: string;
}

/** Provisional balancing values (roadmap section 23). All combat tuning belongs here. */
export const combatConfig = {
  /** Distance to the centre of a territory, as a share of a sector's edge length. */
  secureWithin: 0.35,
  guardedWithin: 0.6,
  /** Chance of an attack per 100 light units with a full hold. */
  attackChance: { secure: 0, guarded: 0.08, dangerous: 0.25 },
  /** An empty hold lowers the chance to this share. */
  emptyHoldFactor: 0.4,
  /** Attacks happen in this part of a journey. */
  attackFrom: 0.2,
  attackTo: 0.8,
  pirates: {
    secure: { name: "Piratenspäher", hull: 40, attack: 10 },
    guarded: { name: "Piratenspäher", hull: 60, attack: 14 },
    dangerous: { name: "Piratenkorsar", hull: 120, attack: 22 },
  },
  /** Old war machines far from any settlement. They want no cargo. */
  drones: { name: "Kampfdrohne", hull: 90, attack: 26, share: 0.25 },
  /** Ships with more firepower than this are attacked less often, down to the lowest share. */
  deterrenceFrom: 12,
  lowestDeterrence: 0.4,
  /** Security forces join a fight in a guarded territory from this round on. */
  patrolFrom: 2,
  patrolChance: 0.3,
  /** After an attack they chase the pirates of the sector for this time. */
  huntHours: 6,
  /** Attacks in a sector are likelier while pirates raid it or factions are at war there. */
  raidFactor: 1.5,
  warFactor: 1.25,
  huntedFactor: 0.5,
  /** Attack of the built-in weapons, before weapon modules. */
  baseAttack: { scout: 8, courier: 10, frigate: 18 },
  /** Hits vary by up to this share. */
  spread: 0.2,
  /** Aiming at a system deals this share of the damage and may disable it. */
  aimedDamage: 0.5,
  disableChance: 0.4,
  disabledWeaponsFactor: 0.5,
  boostShare: 0.5,
  retreatChance: 0.4,
  zoneDamageChance: 0.3,
  damagedBowFactor: 0.5,
  /** Automatic combat retreats when the hull falls below this share. */
  autoRetreatBelow: 0.35,
  /** Below this share of the hull a ship counts as badly damaged. */
  criticalHull: 0.35,
  loot: {
    secure: [{ itemId: "component.metal-plate", quantity: 2 }],
    guarded: [{ itemId: "component.metal-plate", quantity: 5 }],
    dangerous: [
      { itemId: "component.titanium-alloy", quantity: 4 },
      { itemId: "component.circuit", quantity: 2 },
    ],
    drones: [{ itemId: "component.circuit", quantity: 4 }],
  },
  /** Fee for recovering a defeated ship. Players who cannot pay are recovered for free. */
  recoveryCredits: 150,
  recoveredHullShare: 0.5,
  historySize: 10,
} as const;

/** Security forces protect the centres of the territories. Uninhabited systems have none. */
export function dangerOf(location: SystemLocation, inhabited: boolean): Danger {
  if (!inhabited) return "dangerous";
  const { distanceShare } = territoryOf(location);
  if (distanceShare <= combatConfig.secureWithin) return "secure";
  return distanceShare <= combatConfig.guardedWithin ? "guarded" : "dangerous";
}

/** Pirates avoid well-armed ships and fleets. */
export function deterrence(ships: readonly ManagedShip[]): number {
  const strength = ships.reduce((sum, ship) => sum + attackValue(ship), 0);
  return Math.max(
    combatConfig.lowestDeterrence,
    Math.min(1, combatConfig.deterrenceFrom / Math.max(1, strength)),
  );
}

export function patrolArrives(danger: Danger, rounds: number, random: () => number): boolean {
  if (danger === "dangerous" || rounds < combatConfig.patrolFrom) return false;
  return random() < combatConfig.patrolChance;
}

/** `cargoShare` is the used part of the hold between 0 and 1. */
export function attackChance(
  danger: Danger,
  distance: number,
  cargoShare: number,
  strengthFactor = 1,
): number {
  const { emptyHoldFactor } = combatConfig;
  const interest = emptyHoldFactor + (1 - emptyHoldFactor) * Math.min(1, Math.max(0, cargoShare));
  const perLeg = combatConfig.attackChance[danger] * interest * strengthFactor;
  return 1 - (1 - perLeg) ** (distance / 100);
}

export function createEncounter(danger: Danger, random = 0): EncounterState {
  const drones = danger === "dangerous" && random > 1 - combatConfig.drones.share;
  const { name, hull, attack } = drones ? combatConfig.drones : combatConfig.pirates[danger];
  return {
    enemy: {
      kind: drones ? "drones" : "pirates",
      name,
      hull,
      maxHull: hull,
      attack,
      weaponsDisabled: false,
      driveDisabled: false,
    },
    shield: null,
    boostUsed: false,
    rounds: [],
    loot: [],
    recoveryCredits: 0,
  };
}

export function attackValue(ship: ManagedShip): number {
  const attack = combatConfig.baseAttack[ship.class] + moduleStat(ship, "attack");
  return ship.damageZones.includes("bow") ? attack * combatConfig.damagedBowFactor : attack;
}

export function retreatChance(ship: ManagedShip, state: EncounterState): number {
  if (state.enemy.driveDisabled) return 1;
  const chance = combatConfig.retreatChance + moduleStat(ship, "speed") / 100;
  return ship.damageZones.includes("aft") ? chance / 2 : chance;
}

export type RoundOutcome = "waiting" | "won" | "escaped" | "defeated";

/** Resolves one round. The result depends only on the arguments, so tests can replay it. */
export function resolveRound(
  ship: ManagedShip,
  state: EncounterState,
  action: CombatAction,
  target: CombatTarget,
  random: () => number,
): { ship: ManagedShip; state: EncounterState; outcome: RoundOutcome } {
  const { spread } = combatConfig;
  const hit = (value: number) => Math.round(value * (1 - spread + random() * 2 * spread));
  const enemy = { ...state.enemy };
  let shield = state.shield ?? usableShield(ship);
  let dealt = 0;
  let disabled: CombatRound["disabled"] = null;
  let escaped = false;

  if (action === "boost") {
    shield += Math.round(usableShield(ship) * combatConfig.boostShare);
  } else if (action === "retreat") {
    escaped = random() < retreatChance(ship, state);
  } else {
    const aimed = target !== "hull";
    dealt = Math.min(
      enemy.hull,
      Math.max(1, hit(attackValue(ship) * (aimed ? combatConfig.aimedDamage : 1))),
    );
    enemy.hull -= dealt;
    const aim = failuresOf(ship).includes("sensors") ? failureConfig.sensors : 1;
    const chance = (combatConfig.disableChance + moduleStat(ship, "disable") / 100) * aim;
    if (target === "weapons" && !enemy.weaponsDisabled && random() < chance) {
      enemy.weaponsDisabled = true;
      disabled = "weapons";
    }
    if (target === "drive" && !enemy.driveDisabled && random() < chance) {
      enemy.driveDisabled = true;
      disabled = "drive";
    }
  }

  let taken = 0;
  let hull = ship.hull;
  let damagedZone: ShipDamageZone | null = null;
  if (!escaped && enemy.hull > 0) {
    taken = hit(enemy.attack * (enemy.weaponsDisabled ? combatConfig.disabledWeaponsFactor : 1));
    const absorbed = Math.min(shield, taken);
    shield -= absorbed;
    const through = taken - absorbed;
    hull = Math.max(0, hull - through);
    if (through > 0 && random() < combatConfig.zoneDamageChance) {
      const intact = (["bow", "port", "starboard", "aft"] as const).filter(
        (zone) => !ship.damageZones.includes(zone),
      );
      damagedZone = intact[Math.floor(random() * intact.length)] ?? null;
    }
  }
  return {
    ship: {
      ...ship,
      hull,
      damageZones: damagedZone ? [...ship.damageZones, damagedZone] : ship.damageZones,
    },
    state: {
      ...state,
      enemy,
      shield,
      boostUsed: state.boostUsed || action === "boost",
      rounds: [
        ...state.rounds,
        {
          action,
          target: action === "attack" ? target : null,
          dealt,
          taken,
          disabled,
          damagedZone,
          escaped,
        },
      ],
    },
    outcome: escaped ? "escaped" : enemy.hull <= 0 ? "won" : hull <= 0 ? "defeated" : "waiting",
  };
}

/** Choice of the ship's computer when the player leaves the combat to it. */
export function automaticAction(ship: ManagedShip): CombatAction {
  return ship.hull < ship.maxHull * combatConfig.autoRetreatBelow ? "retreat" : "attack";
}

export function shipStatus(ship: Pick<ManagedShip, "hull" | "maxHull" | "damageZones">) {
  if (ship.hull < ship.maxHull * combatConfig.criticalHull) return "critical" as const;
  return ship.hull < ship.maxHull || ship.damageZones.length > 0
    ? ("damaged" as const)
    : ("operational" as const);
}
