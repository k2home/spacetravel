import { createHash } from "node:crypto";
import { territoryOf } from "../factions/factions.js";
import type { SystemLocation } from "../navigation/travel.js";
import { enemyMatchups, weaponsOf, type EnemyType, type PirateType } from "./enemies.js";
import { failureConfig, failuresOf, usableShield } from "../ships/failures.js";
import {
  classStat,
  moduleStat,
  shipConfig,
  type ManagedShip,
  type ShipDamageZone,
} from "../ships/service.js";

export type Danger = "secure" | "guarded" | "dangerous";
export type CombatAction = "attack" | "volley" | "boost" | "retreat";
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
  /** Condition after this round. Missing in older encounters. */
  readonly after?: {
    readonly shield: number;
    readonly hull: number;
    readonly enemyHull: number;
    readonly energy: number;
  };
}

export interface EncounterState {
  readonly enemy: {
    /** Missing in older encounters, which were all with pirates. */
    readonly kind?: "pirates" | "drones";
    /** Decides which weapon works well. Missing in older encounters. */
    readonly type?: EnemyType;
    readonly name: string;
    readonly hull: number;
    readonly maxHull: number;
    readonly attack: number;
    readonly weaponsDisabled: boolean;
    readonly driveDisabled: boolean;
  };
  /** Null until the first round, then the remaining shield of the own ship. */
  readonly shield: number | null;
  /** Energy that is left for boosts and volleys. Missing before the first round. */
  readonly energy?: number;
  /** Condition of the own ship before the first round. */
  readonly start?: { readonly shield: number; readonly hull: number };
  /** Older encounters allowed one boost and did not count energy. */
  readonly boostUsed?: boolean;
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
  /** How often each kind of pirate ship appears, and its hull and attack compared to the usual. */
  enemyTypes: {
    raider: { share: 0.4, hull: 1, attack: 1 },
    swarm: { share: 0.2, hull: 0.8, attack: 1.15 },
    armoured: { share: 0.2, hull: 1.4, attack: 0.9 },
    jammer: { share: 0.2, hull: 1, attack: 0.9 },
  },
  /** Hull and attack of each enemy differ from the usual by up to this share. */
  strengthSpread: 0.25,
  /** Attack with a weapon that suits the enemy, or that the enemy withstands. */
  weaknessFactor: 1.5,
  resistanceFactor: 0.75,
  /** Interference makes aimed shots fail more often. */
  jammedAim: 0.5,
  /** Units of energy. A share of the ship's maximum returns every round. */
  energy: { boost: 60, volley: 40, volleyFactor: 1.5, regenerationShare: 0.05 },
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
  baseAttack: { scout: 8, courier: 10, explorer: 8, miner: 10, freighter: 10, frigate: 18 },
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

/** The certain fight of a dangerous mission. Its enemy is fixed from the beginning. */
export function missionFight(
  mission: { readonly type: string; readonly offerKey: string },
  target: SystemLocation,
  inhabited: boolean,
): { readonly danger: Danger; readonly type: PirateType } {
  const danger = dangerOf(target, inhabited);
  const digest = createHash("sha256").update(`spacetravel/enemy/v1/${mission.offerKey}`).digest();
  return {
    danger: mission.type === "hunt" ? "dangerous" : danger === "secure" ? "guarded" : danger,
    // Missions are about pirates, never about drones.
    type: pirateType(digest.readUInt32BE(0) / 2 ** 32),
  };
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

/** Picks a kind of pirate ship by its share. Zero is always the usual raider. */
export function pirateType(random: number): PirateType {
  const types = Object.entries(combatConfig.enemyTypes) as Array<[PirateType, { share: number }]>;
  let rest = random * types.reduce((sum, [, { share }]) => sum + share, 0);
  for (const [type, { share }] of types) {
    if (rest < share) return type;
    rest -= share;
  }
  return "raider";
}

export function createEncounter(danger: Danger, random = 0, strength = 0.5): EncounterState {
  const droneShare = danger === "dangerous" ? combatConfig.drones.share : 0;
  if (random > 1 - droneShare) return encounterWith(danger, "drones", strength);
  return encounterWith(
    danger,
    pirateType(random / Math.max(Number.EPSILON, 1 - droneShare)),
    strength,
  );
}

/** `strength` between 0 and 1 decides whether this enemy is weaker or stronger than usual. */
export function encounterWith(danger: Danger, type: EnemyType, strength = 0.5): EncounterState {
  const luck = 1 + (strength * 2 - 1) * combatConfig.strengthSpread;
  const drones = type === "drones";
  const basic = drones ? combatConfig.drones : combatConfig.pirates[danger];
  const factor = drones ? { hull: 1, attack: 1 } : combatConfig.enemyTypes[type];
  const hull = Math.round(basic.hull * factor.hull * luck);
  const attack = Math.round(basic.attack * factor.attack * luck);
  const name = enemyMatchups[type].name ?? basic.name;
  return {
    enemy: {
      kind: drones ? "drones" : "pirates",
      type,
      name,
      hull,
      maxHull: hull,
      attack,
      weaponsDisabled: false,
      driveDisabled: false,
    },
    shield: null,
    rounds: [],
    loot: [],
    recoveryCredits: 0,
  };
}

export function attackValue(ship: ManagedShip): number {
  const attack = combatConfig.baseAttack[ship.class] + moduleStat(ship, "attack");
  return ship.damageZones.includes("bow") ? attack * combatConfig.damagedBowFactor : attack;
}

/** How well the weapon of the ship suits this enemy. */
export function weaponFactor(ship: ManagedShip, type: EnemyType | undefined): number {
  const weapons = weaponsOf(ship);
  if (!type || weapons.length === 0) return 1;
  const { weakness, resistance } = enemyMatchups[type];
  // With two weapons the average counts.
  const factors = weapons.map((weapon) =>
    weapon === weakness
      ? combatConfig.weaknessFactor
      : weapon === resistance
        ? combatConfig.resistanceFactor
        : 1,
  );
  return factors.reduce((sum, factor) => sum + factor, 0) / factors.length;
}

export const energyLeft = (ship: ManagedShip, state: EncounterState): number =>
  state.energy ?? Math.max(0, ship.maxEnergy - (state.boostUsed ? combatConfig.energy.boost : 0));

/** Energy that an action needs. Attacks and retreats are always possible. */
export const energyCost = (action: CombatAction): number =>
  action === "boost"
    ? combatConfig.energy.boost
    : action === "volley"
      ? combatConfig.energy.volley
      : 0;

/** Reactors speed up everything that runs on energy. */
export const energyFactor = (ship: Pick<ManagedShip, "class" | "maxEnergy">): number =>
  ship.maxEnergy / shipConfig.classes[ship.class].energy;

export function retreatChance(ship: ManagedShip, state: EncounterState): number {
  if (state.enemy.driveDisabled) return 1;
  const chance =
    combatConfig.retreatChance + (moduleStat(ship, "speed") + classStat(ship, "speed")) / 100;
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
  const energy = Math.min(
    ship.maxEnergy,
    energyLeft(ship, state) -
      energyCost(action) +
      Math.round(ship.maxEnergy * combatConfig.energy.regenerationShare),
  );
  let shield = state.shield ?? usableShield(ship);
  let dealt = 0;
  let disabled: CombatRound["disabled"] = null;
  let escaped = false;

  if (action === "boost") {
    shield += Math.round(usableShield(ship) * combatConfig.boostShare);
  } else if (action === "retreat") {
    escaped = random() < retreatChance(ship, state);
  } else {
    // A volley always covers the whole enemy.
    const aimed = action === "attack" && target !== "hull";
    const strength =
      attackValue(ship) *
      weaponFactor(ship, enemy.type) *
      (action === "volley" ? combatConfig.energy.volleyFactor : 1);
    dealt = Math.min(
      enemy.hull,
      Math.max(1, hit(strength * (aimed ? combatConfig.aimedDamage : 1))),
    );
    enemy.hull -= dealt;
    const jammed = enemy.type === "jammer" && !weaponsOf(ship).includes("ion-cannon");
    const aim =
      (failuresOf(ship).includes("sensors") ? failureConfig.sensors : 1) *
      (jammed ? combatConfig.jammedAim : 1);
    const chance = (combatConfig.disableChance + moduleStat(ship, "disable") / 100) * aim;
    if (aimed && target === "weapons" && !enemy.weaponsDisabled && random() < chance) {
      enemy.weaponsDisabled = true;
      disabled = "weapons";
    }
    if (aimed && target === "drive" && !enemy.driveDisabled && random() < chance) {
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
      energy,
      start: state.start ?? { shield: usableShield(ship), hull: ship.hull },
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
          after: { shield, hull, enemyHull: enemy.hull, energy },
        },
      ],
    },
    outcome: escaped ? "escaped" : enemy.hull <= 0 ? "won" : hull <= 0 ? "defeated" : "waiting",
  };
}

/** Choice of the ship's computer when the player leaves the combat to it. */
export function automaticAction(ship: ManagedShip, state: EncounterState): CombatAction {
  if (ship.hull < ship.maxHull * combatConfig.autoRetreatBelow) return "retreat";
  return energyLeft(ship, state) >= energyCost("volley") ? "volley" : "attack";
}

export function shipStatus(ship: Pick<ManagedShip, "hull" | "maxHull" | "damageZones">) {
  if (ship.hull < ship.maxHull * combatConfig.criticalHull) return "critical" as const;
  return ship.hull < ship.maxHull || ship.damageZones.length > 0
    ? ("damaged" as const)
    : ("operational" as const);
}
