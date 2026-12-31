import type { CrisisKind } from "../economy/simulation.js";
import { createHash } from "node:crypto";
import type { SystemLocation } from "../navigation/travel.js";
import type { SectorCoordinates } from "../world/generator.js";
import { controllingFactions, factions, territoryOf } from "./factions.js";

/**
 * Development of the factions, hour by hour. Every function here is pure and depends only on its
 * input, so that wars, raids and the behaviour of NPC fleets can be repeated exactly.
 */

export type FleetState = "patrol" | "battle" | "hunt" | "repair" | "hiding" | "raiding";
export interface Fleet {
  /** Null for pirates. */
  readonly factionId: string | null;
  readonly state: FleetState;
  /** From 0 to 100. */
  readonly strength: number;
}
export interface SectorPolitics {
  readonly sector: SectorCoordinates;
  /** Owner of each territory, in the order of `controllingFactions`. */
  readonly owners: readonly string[];
  readonly fleets: readonly Fleet[];
}

export type IncidentKind = "war" | "raid" | "aid" | "anomaly";
export interface IncidentDetails {
  readonly attackerId?: string;
  readonly defenderId?: string;
  readonly territory?: number;
  /** Lasting advantage of the attacker, from -1 to 1. */
  readonly advantage?: number;
  /** Goods that help. */
  readonly itemId?: string;
  readonly crisis?: CrisisKind;
}
export interface Incident {
  readonly id: string;
  readonly kind: IncidentKind;
  readonly location: SystemLocation;
  readonly status: "active" | "succeeded" | "failed";
  readonly progress: number;
  readonly goal: number;
  readonly details: IncidentDetails;
  readonly startedTick: number;
  readonly endsTick: number | null;
  readonly finishedTick: number | null;
}
export interface Impulse {
  readonly sector: SectorCoordinates;
  readonly factionId: string;
  readonly points: number;
}
/** Opinion of each other from -100 to 100, one entry per pair. */
export type Relations = Readonly<Record<string, number>>;

export interface World {
  readonly relations: Relations;
  readonly sectors: readonly SectorPolitics[];
  readonly incidents: readonly Incident[];
}
/** Systems where something can happen. */
export type Places = (
  sector: SectorCoordinates,
) => ReadonlyArray<{ readonly location: SystemLocation; readonly inhabited: boolean }>;

/** Provisional values (roadmap section 23). All tuning of faction politics belongs here. */
export const politicsConfig = {
  tickMs: 3_600_000,
  sweepMs: 60_000,
  /** After a longer standstill only this many hours are caught up. */
  maxCatchUpTicks: 720,
  relations: {
    ally: 50,
    rival: -50,
    /** Share of the gap to the usual relation that closes per hour, and the random part. */
    drift: 0.01,
    noise: 3,
    /** Effect of one point of a mission on the relation to the rival and the ally. */
    perPoint: 0.1,
    afterWar: -20,
  },
  fleets: {
    patrol: 1,
    battle: -0.8,
    hunt: -0.3,
    repair: 3,
    hiding: 0.4,
    raiding: -0.2,
    /** What one point of a mission adds to the fleet of the client. */
    perPoint: 0.2,
    /** A weak fleet leaves the fight and comes back once it is strong enough. */
    retreatBelow: 30,
    readyFrom: 80,
  },
  /** Strength of the fleets in a sector that is seen for the first time. */
  start: { security: { min: 60, max: 100 }, pirates: { min: 20, max: 60 } },
  war: {
    threshold: -60,
    chance: 1 / 150,
    /** Chance that a faction without its former territory tries to regain it. */
    reconquest: 1 / 400,
    goal: 100,
    perStrength: 0.02,
    advantage: 1,
    noise: 2,
    /** The winning side gains further ground more easily. */
    momentum: 0.01,
    perPoint: 0.5,
    itemId: "component.metal-plate",
  },
  raid: {
    from: 70,
    chance: 1 / 20,
    goal: 100,
    perHunter: 0.35,
    perVictory: 25,
    ticks: 96,
    afterSuccess: 20,
    afterFailure: 40,
    /** Loss of the security fleets if nobody stops the raid. */
    damage: 20,
  },
  anomaly: { chance: 1 / 200, goal: 3, ticks: 72 },
} as const;

export const sectorKey = ({ x, y, z }: SectorCoordinates) => `${x},${y},${z}`;
export const relationKey = (a: string, b: string) => [a, b].sort().join("|");

function random(...parts: Array<string | number>): (index: number) => number {
  const digest = createHash("sha256")
    .update("politics/v1/" + parts.join("/"))
    .digest();
  return (index) => digest.readUInt32BE(index * 4) / 0x1_0000_0000;
}
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const startStrength = ({ min, max }: { min: number; max: number }, roll: number) =>
  Math.round(min + roll * (max - min));
const round = (value: number) => Math.round(value * 100) / 100;

export function usualRelation(a: string, b: string): number {
  const faction = factions.find((entry) => entry.id === a)!;
  if (faction.allyId === b) return politicsConfig.relations.ally;
  return faction.rivalId === b ? politicsConfig.relations.rival : 0;
}

export function initialRelations(): Relations {
  return Object.fromEntries(
    factions.flatMap((a) =>
      factions
        .filter((b) => a.id < b.id)
        .map((b) => [relationKey(a.id, b.id), usualRelation(a.id, b.id)]),
    ),
  );
}

/** A sector that nobody has needed before: the original owners, at peace. */
export function initialPolitics(seed: string, sector: SectorCoordinates): SectorPolitics {
  const roll = random(seed, sectorKey(sector), "start");
  const owners = controllingFactions(sector);
  const { x, y, z } = sector;
  return {
    sector: { x, y, z },
    owners,
    fleets: [
      ...owners.map((factionId, index) => ({
        factionId,
        state: "patrol" as const,
        strength: startStrength(politicsConfig.start.security, roll(index)),
      })),
      {
        factionId: null,
        state: "hiding" as const,
        strength: startStrength(politicsConfig.start.pirates, roll(3)),
      },
    ],
  };
}

/** The state machine of an NPC fleet. */
export function nextFleetState(
  fleet: Fleet,
  situation: { readonly war: boolean; readonly raid: boolean },
): FleetState {
  if (fleet.factionId === null) return situation.raid ? "raiding" : "hiding";
  const { retreatBelow, readyFrom } = politicsConfig.fleets;
  if (fleet.state === "repair" && fleet.strength < readyFrom) return "repair";
  if (!situation.war && !situation.raid) return "patrol";
  if (fleet.strength < retreatBelow) return "repair";
  return situation.war ? "battle" : "hunt";
}

const isOf =
  (kind: IncidentKind, { sector }: SectorPolitics) =>
  (incident: Incident) =>
    incident.kind === kind &&
    incident.status === "active" &&
    sectorKey(incident.location.sector) === sectorKey(sector);

const strengthOf = (politics: SectorPolitics, factionId: string | null | undefined) => {
  const fleet = politics.fleets.find((entry) => entry.factionId === factionId);
  // A fleet under repair does not fight.
  return fleet && fleet.state !== "repair" ? fleet.strength : 0;
};

/** One hour of all relations, sectors and incidents. */
function live(
  seed: string,
  world: World,
  impulses: readonly Impulse[],
  places: Places,
  tick: number,
): World {
  const config = politicsConfig;
  const relations: Record<string, number> = {};
  for (const [key, value] of Object.entries(world.relations)) {
    const [a, b] = key.split("|") as [string, string];
    const usual = usualRelation(a, b);
    const shift = (random(seed, "relation", key, tick)(0) * 2 - 1) * config.relations.noise;
    const deeds = impulses
      .filter((impulse) => impulse.factionId === a || impulse.factionId === b)
      .reduce((sum, impulse) => sum + impulse.points * config.relations.perPoint, 0);
    relations[key] = round(
      clamp(
        value + (usual - value) * config.relations.drift + shift + Math.sign(usual) * deeds,
        -100,
        100,
      ),
    );
  }

  const incidents = new Map(world.incidents.map((incident) => [incident.id, incident]));
  const finish = (incident: Incident, success: boolean, progress = incident.progress) =>
    incidents.set(incident.id, {
      ...incident,
      progress,
      status: success ? "succeeded" : "failed",
      finishedTick: tick,
    });

  const sectors = world.sectors.map((before) => {
    const key = sectorKey(before.sector);
    const roll = random(seed, key, tick);
    const all = [...incidents.values()];
    const war = all.find(isOf("war", before));
    const raid = all.find(isOf("raid", before));
    const anomaly = all.find(isOf("anomaly", before));
    const points = (factionId: string | null | undefined) =>
      impulses
        .filter((impulse) => impulse.factionId === factionId && sectorKey(impulse.sector) === key)
        .reduce((sum, impulse) => sum + impulse.points, 0);

    let owners = before.owners;
    let politics: SectorPolitics = {
      ...before,
      fleets: before.fleets.map((fleet) => {
        const involved =
          war !== undefined &&
          (war.details.attackerId === fleet.factionId ||
            war.details.defenderId === fleet.factionId);
        const state = nextFleetState(fleet, { war: involved, raid: raid !== undefined });
        const strength =
          fleet.strength + config.fleets[state] + points(fleet.factionId) * config.fleets.perPoint;
        return { ...fleet, state, strength: round(clamp(strength, 0, 100)) };
      }),
    };

    if (war) {
      const { attackerId, defenderId, territory, advantage = 0 } = war.details;
      const { goal, perStrength, momentum, noise, perPoint } = config.war;
      const front =
        war.progress * (1 + momentum) +
        (strengthOf(politics, attackerId) - strengthOf(politics, defenderId)) * perStrength +
        advantage * config.war.advantage +
        (roll(0) * 2 - 1) * noise +
        (points(attackerId) - points(defenderId)) * perPoint;
      // Deliveries may already have decided the war.
      const decided = Math.abs(war.progress) >= goal;
      const progress = decided ? war.progress : round(clamp(front, -goal, goal));
      if (Math.abs(progress) < goal) incidents.set(war.id, { ...war, progress });
      else {
        finish(war, progress > 0, progress);
        relations[relationKey(attackerId!, defenderId!)] = config.relations.afterWar;
        if (progress > 0) {
          owners = owners.map((owner, index) => (index === territory ? attackerId! : owner));
        }
      }
    } else {
      const started = newWar(seed, politics, relations, places, tick, roll);
      if (started) incidents.set(started.id, started);
    }

    const setPirates = (strength: number) => {
      politics = {
        ...politics,
        fleets: politics.fleets.map((fleet) =>
          fleet.factionId === null ? { ...fleet, state: "hiding", strength } : fleet,
        ),
      };
    };
    const pirates = politics.fleets.find((fleet) => fleet.factionId === null)!;
    if (raid) {
      const hunters = politics.fleets.filter((fleet) => fleet.state === "hunt").length;
      const progress = round(Math.min(raid.goal, raid.progress + hunters * config.raid.perHunter));
      if (progress >= raid.goal) {
        finish(raid, true, progress);
        setPirates(config.raid.afterSuccess);
      } else if (tick >= raid.endsTick!) {
        finish(raid, false, progress);
        setPirates(config.raid.afterFailure);
        politics = {
          ...politics,
          fleets: politics.fleets.map((fleet) =>
            fleet.factionId === null
              ? fleet
              : { ...fleet, strength: Math.max(0, fleet.strength - config.raid.damage) },
          ),
        };
      } else incidents.set(raid.id, { ...raid, progress });
    } else if (pirates.strength >= config.raid.from && roll(1) < config.raid.chance) {
      const location = pick(
        places(before.sector).filter((place) => place.inhabited),
        roll(2),
      )?.location;
      if (location) {
        const { goal, ticks } = config.raid;
        const raidOf = incident("raid", key, location, goal, {}, tick, tick + ticks);
        incidents.set(raidOf.id, raidOf);
      }
    }

    if (anomaly) {
      if (anomaly.progress >= anomaly.goal) finish(anomaly, true);
      else if (tick >= anomaly.endsTick!) finish(anomaly, false);
    } else if (roll(3) < config.anomaly.chance) {
      const location = pick(places(before.sector), roll(4))?.location;
      if (location) {
        const { goal, ticks } = config.anomaly;
        const found = incident("anomaly", key, location, goal, {}, tick, tick + ticks);
        incidents.set(found.id, found);
      }
    }
    return { ...politics, owners };
  });
  return { relations, sectors, incidents: [...incidents.values()] };
}

const pick = <T>(list: readonly T[], roll: number): T | undefined =>
  list[Math.floor(roll * list.length)];

export function incident(
  kind: IncidentKind,
  key: string,
  location: SystemLocation,
  goal: number,
  details: IncidentDetails,
  startedTick: number,
  endsTick: number | null,
): Incident {
  return {
    id: `${kind}:${key}:${startedTick}`,
    kind,
    location,
    status: "active",
    progress: 0,
    goal,
    details,
    startedTick,
    endsTick,
    finishedTick: null,
  };
}

/** Rivals fight for a territory, and expelled factions try to come back. */
function newWar(
  seed: string,
  politics: SectorPolitics,
  relations: Relations,
  places: Places,
  tick: number,
  roll: (index: number) => number,
): Incident | null {
  const { sector, owners } = politics;
  const original = controllingFactions(sector);
  const lost = owners.findIndex((owner, index) => owner !== original[index]);
  let plan: { attackerId: string; territory: number } | null = null;
  if (lost >= 0 && roll(5) < politicsConfig.war.reconquest) {
    plan = { attackerId: original[lost]!, territory: lost };
  } else if (roll(5) < politicsConfig.war.chance) {
    const pair = owners
      .flatMap((a, index) => owners.flatMap((b, other) => (a < b ? [{ a, b, index, other }] : [])))
      .find(({ a, b }) => relations[relationKey(a, b)]! < politicsConfig.war.threshold);
    if (pair) {
      const strongerA = strengthOf(politics, pair.a) >= strengthOf(politics, pair.b);
      plan = strongerA
        ? { attackerId: pair.a, territory: pair.other }
        : { attackerId: pair.b, territory: pair.index };
    }
  }
  return plan && warOver(seed, politics, places, tick, plan);
}

/** War between the two owners of the sector that get along worst. Null if one faction owns all. */
export function forcedWar(
  seed: string,
  politics: SectorPolitics,
  relations: Relations,
  places: Places,
  tick: number,
): Incident | null {
  const plans = politics.owners
    .flatMap((defender, territory) =>
      [...new Set(politics.owners)]
        .filter((attacker) => attacker !== defender)
        .map((attackerId) => ({
          attackerId,
          territory,
          relation: relations[relationKey(attackerId, defender)] ?? 0,
        })),
    )
    .sort((a, b) => a.relation - b.relation);
  for (const plan of plans) {
    const war = warOver(seed, politics, places, tick, plan);
    if (war) return war;
  }
  return null;
}

function warOver(
  seed: string,
  { sector, owners }: SectorPolitics,
  places: Places,
  tick: number,
  { attackerId, territory }: { readonly attackerId: string; readonly territory: number },
): Incident | null {
  const roll2 = random(seed, sectorKey(sector), "war", tick);
  const place = pick(
    places(sector).filter(
      (entry) => entry.inhabited && territoryOf(entry.location).territory === territory,
    ),
    roll2(0),
  );
  if (!place) return null;
  const { goal, itemId } = politicsConfig.war;
  const details = {
    attackerId,
    defenderId: owners[territory]!,
    territory,
    advantage: round(roll2(1) * 2 - 1),
    itemId,
  };
  return incident("war", sectorKey(sector), place.location, goal, details, tick, null);
}

/** Lives through the hours after `lastTick` up to `tick`. Deeds of players count in the first. */
export function advancePolitics(
  seed: string,
  start: World,
  impulses: readonly Impulse[],
  places: Places,
  lastTick: number,
  tick: number,
): World {
  let world = start;
  for (let now = lastTick + 1; now <= tick; now += 1) {
    world = live(seed, world, now === lastTick + 1 ? impulses : [], places, now);
  }
  return world;
}
