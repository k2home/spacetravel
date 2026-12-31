import type { Sql, TransactionSql } from "postgres";
import { attackValue, type Danger } from "../combat/rules.js";
import { fleetStrength } from "../crews/operationRules.js";
import type { ManagedShip } from "../ships/service.js";

/** Provisional values (roadmap section 23). All tuning of raids on bases is here. */
export const defenseConfig = {
  /** Strength of one gun turret module and of one hired guard. */
  turretStrength: 15,
  guardStrength: 6,
  maxGuards: 5,
  /** Credits for each guard for the whole contract. */
  guardCredits: 150,
  guardDays: 7,
  /** Pirates look at every base once in this time, and first after a few days (migration 0042). */
  checkHours: 24,
  /** A faction protects bases of players it trusts. */
  protection: { credits: 500, days: 7, strength: 25, reputation: 100, raidFactor: 0.5 },
  raidChance: { secure: 0, guarded: 0.03, dangerous: 0.1 } satisfies Record<Danger, number>,
  /** Sensors detect the pirates this long before the attack. */
  warningHours: 6,
  strength: { secure: 0, guarded: 20, dangerous: 45 } satisfies Record<Danger, number>,
  /** Larger bases attract more pirates. */
  moduleStrength: 4,
  spread: 0.3,
  /** Both sides fight with at least this share of their strength. */
  lowestShare: 0.8,
  lossShare: 0.25,
  historySize: 5,
  sweepMs: 15_000,
} as const;

export function raidStrength(danger: Danger, modules: number, random: () => number): number {
  const { strength, moduleStrength, spread } = defenseConfig;
  const usual = strength[danger] + modules * moduleStrength;
  return Math.max(1, Math.round(usual * (1 - spread + random() * 2 * spread)));
}

export function withstands(defense: number, raid: number, random: () => number): boolean {
  const share = () => defenseConfig.lowestShare + random() * (1 - defenseConfig.lowestShare);
  return defense * share() >= raid * share();
}

export interface DefenseTarget {
  readonly baseId: string;
  readonly systemId: string;
  readonly ownerType: "player" | "crew";
  readonly ownerId: string;
}
export interface Defense {
  readonly turrets: number;
  readonly guards: number;
  readonly guardsUntil: string | null;
  /** Strength of ships in the system and of fleets that arrive in time. */
  readonly ships: number;
  readonly fleets: number;
  /** Strength of the patrols of a faction, and until when they stay. */
  readonly protection: number;
  readonly protectedUntil: string | null;
  readonly total: number;
}

/** Everything that protects a base at this moment. */
export async function defenseOf(
  sql: Sql | TransactionSql,
  target: DefenseTarget,
  now: Date,
): Promise<Defense> {
  const { baseId, systemId, ownerType, ownerId } = target;
  const [base] = await sql<
    Array<{
      guards: number;
      guards_until: Date | string | null;
      protected_until: Date | string | null;
      turrets: number;
    }>
  >`SELECT guards, guards_until, protected_until, (SELECT count(*)::int FROM base_modules module
      WHERE module.base_id = base.id AND module.completed AND module.kind = 'defense') AS turrets
    FROM bases base WHERE id = ${baseId}::uuid`;
  if (!base) throw new Error("The base is missing");
  const crewId = ownerType === "crew" ? ownerId : null;
  // Members help with their own ships, too. Ships on an operation are elsewhere.
  const ships = await sql<Array<{ ship: ManagedShip }>>`
    SELECT ship FROM player_states player, jsonb_array_elements(player.state->'ships') AS ship
      JOIN ship_positions position ON position.ship_id = ship->>'id'
    WHERE jsonb_typeof(player.state->'ships') = 'array'
      AND (player.player_id::text = ${ownerId} OR player.player_id IN
        (SELECT player_id FROM crew_members WHERE crew_id = ${crewId}::uuid))
      AND ${present(sql, systemId)}
    UNION ALL
    SELECT crew_ship.state AS ship FROM crew_ships crew_ship
      JOIN ship_positions position ON position.ship_id = crew_ship.ship_id
    WHERE crew_ship.crew_id = ${crewId}::uuid AND crew_ship.state IS NOT NULL
      AND crew_ship.operation_id IS NULL AND ${present(sql, systemId)}`;
  const fleets = await sql<Array<{ members: number; ships: ManagedShip[] }>>`
    SELECT (SELECT count(*)::int FROM crew_operation_members member
        WHERE member.operation_id = operation.id AND member.attending) AS members,
      (SELECT coalesce(jsonb_agg(ship.state), '[]') FROM crew_ships ship
        WHERE ship.operation_id = operation.id) AS ships
    FROM crew_operations operation JOIN base_raids raid ON raid.id = operation.raid_id
    WHERE raid.base_id = ${baseId}::uuid AND raid.status = 'announced'
      AND operation.status = 'running'`;
  const hired = base.guards_until !== null && new Date(base.guards_until) > now;
  const guards = hired ? base.guards : 0;
  const protectedNow = base.protected_until !== null && new Date(base.protected_until) > now;
  const result = {
    protection: protectedNow ? defenseConfig.protection.strength : 0,
    protectedUntil: protectedNow ? new Date(base.protected_until!).toISOString() : null,
    turrets: base.turrets,
    guards,
    guardsUntil: hired ? new Date(base.guards_until!).toISOString() : null,
    ships: ships.reduce((sum, { ship }) => sum + attackValue(ship) * (ship.hull / ship.maxHull), 0),
    fleets: fleets.reduce((sum, fleet) => sum + fleetStrength(fleet.ships, fleet.members), 0),
  };
  const { turretStrength, guardStrength } = defenseConfig;
  const fixed = result.turrets * turretStrength + guards * guardStrength + result.protection;
  return { ...result, total: fixed + result.ships + result.fleets };
}

const present = (sql: Sql | TransactionSql, systemId: string) =>
  sql`position.location->>'systemId' = ${systemId} AND NOT EXISTS (SELECT 1 FROM ship_trips trip
    WHERE trip.ship_id = position.ship_id AND trip.status IN ('running', 'paused'))`;

/** A new contract replaces the old one. */
export async function hireGuards(
  tx: TransactionSql,
  baseId: string,
  guards: number,
  now: Date,
): Promise<void> {
  const until = new Date(now.getTime() + defenseConfig.guardDays * 24 * 3_600_000);
  await tx`UPDATE bases SET guards = ${guards}, guards_until = ${until.toISOString()}
    WHERE id = ${baseId}::uuid`;
}
