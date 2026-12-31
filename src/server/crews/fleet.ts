import { randomUUID } from "node:crypto";
import type { TransactionSql } from "postgres";
import { AppError } from "../errors.js";
import { tradeConfig } from "../market/trade.js";
import { leaveConvoy } from "../navigation/convoy.js";
import type { ManagedShip } from "../ships/service.js";
import { resaleValue } from "../ships/shipyard.js";
import { clearStock } from "./salvage.js";

/**
 * Moves ships between the crew and its pilots. A controlled ship lies in the state of its pilot,
 * so travel, mining, crafting and combat work as with an own ship. Without a pilot the crew id
 * takes the place of the player id, so a running journey still arrives.
 * Every function needs the crew row to be locked.
 */
export interface CrewShipRow {
  readonly ship_id: string;
  readonly pilot_id: string | null;
  readonly state: ManagedShip | null;
  /** The ship works on a route, and the crew takes the place of the pilot. */
  readonly autopilot: boolean;
  /** The ship is away with its fleet. */
  readonly operation_id: string | null;
}

export async function lockPlayerShips(tx: TransactionSql, playerId: string) {
  const [row] = await tx<Array<{ state: Record<string, unknown> & { ships: ManagedShip[] } }>>`
    SELECT state FROM player_states WHERE player_id = ${playerId}::uuid FOR UPDATE`;
  if (!row) throw new Error("The pilot has no state");
  return row.state;
}

export async function savePlayerShips(
  tx: TransactionSql,
  playerId: string,
  state: Record<string, unknown>,
  ships: readonly ManagedShip[],
): Promise<void> {
  await tx`UPDATE player_states
    SET state = ${JSON.stringify({ ...state, ships, personalShip: ships[0] })}::text::jsonb,
      version = version + 1, updated_at = now() WHERE player_id = ${playerId}::uuid`;
}

/** Lets the crew control an idle ship like a pilot, so that it can follow a route. */
export async function engageAutopilot(
  tx: TransactionSql,
  crewId: string,
  shipId: string,
): Promise<void> {
  const [row] = await tx<Array<{ state: ManagedShip | null }>>`SELECT state FROM crew_ships
    WHERE ship_id = ${shipId} AND crew_id = ${crewId}::uuid FOR UPDATE`;
  if (!row?.state) throw new Error("The ship is not idle");
  await tx`UPDATE crew_ships SET state = NULL, autopilot = true WHERE ship_id = ${shipId}`;
  await tx`INSERT INTO player_states (player_id, state, version)
    VALUES (${crewId}::uuid, '{"ships": [], "fleets": []}'::jsonb, 1) ON CONFLICT DO NOTHING`;
  const state = await lockPlayerShips(tx, crewId);
  await savePlayerShips(tx, crewId, state, [...state.ships, row.state]);
}

/** Hands journey, attack and running production of a ship to another controller. */
export async function handOverShip(
  tx: TransactionSql,
  shipId: string,
  controllerId: string,
): Promise<void> {
  await tx`UPDATE crafting_jobs SET player_id = ${controllerId}
    WHERE ship_id = ${shipId} AND status = 'running'`;
  await tx`UPDATE ship_trips SET player_id = ${controllerId}
    WHERE ship_id = ${shipId} AND status IN ('running', 'paused')`;
  await tx`UPDATE ship_encounters SET player_id = ${controllerId}
    WHERE ship_id = ${shipId} AND status IN ('pending', 'waiting')`;
  await tx`UPDATE ship_positions SET player_id = ${controllerId} WHERE ship_id = ${shipId}`;
}

/**
 * Takes ships away from their pilot, with everything aboard. A journey continues, mining ends and
 * finished goods wait for the next pilot. Returns the ships.
 */
export async function reclaimShips(
  tx: TransactionSql,
  crewId: string,
  pilotId: string,
  now: Date,
  onlyShipId?: string,
): Promise<ManagedShip[]> {
  const rows = await tx<Array<{ ship_id: string }>>`SELECT ship_id FROM crew_ships
    WHERE crew_id = ${crewId}::uuid
      AND (pilot_id = ${pilotId}::uuid OR (autopilot AND crew_id = ${pilotId}::uuid))
      ${onlyShipId === undefined ? tx`` : tx`AND ship_id = ${onlyShipId}`}
    ORDER BY ship_id FOR UPDATE`;
  if (rows.length === 0) return [];
  const state = await lockPlayerShips(tx, pilotId);
  const returned = state.ships.filter((ship) => rows.some((row) => row.ship_id === ship.id));
  if (returned.length !== rows.length) throw new Error("A ship of the crew is missing");
  for (const ship of returned) {
    await tx`UPDATE crew_ships SET pilot_id = NULL, autopilot = false,
        state = ${JSON.stringify(ship)}::text::jsonb
      WHERE ship_id = ${ship.id}`;
    await tx`UPDATE mining_operations SET status = 'finished', finish_reason = 'stopped',
      finished_at = ${now.toISOString()} WHERE ship_id = ${ship.id} AND status = 'running'`;
    // Without a pilot nobody can give commands, so the journey ends at the next stop.
    await leaveConvoy(tx, ship.id, now, false);
    await handOverShip(tx, ship.id, crewId);
    await tx`DELETE FROM ship_orders WHERE ship_id = ${ship.id}`;
    await tx`DELETE FROM inventory_access access USING inventory_containers container
      WHERE access.container_id = container.id AND container.owner_type = 'ship'
        AND container.owner_id = ${ship.id}`;
  }
  const remaining = state.ships.filter((ship) => !returned.includes(ship));
  await savePlayerShips(tx, pilotId, state, remaining);
  await clearAutopilot(tx, crewId);
  return returned;
}

/** The crew only has a player state while it controls ships. */
export async function clearAutopilot(tx: TransactionSql, crewId: string): Promise<void> {
  await tx`DELETE FROM player_states WHERE player_id = ${crewId}::uuid AND state->'ships' = '[]'`;
}

/** The ship must stand still at an operational station with this service. */
export async function assertAtStation(
  tx: TransactionSql,
  shipId: string,
  service: "trade" | "repair",
): Promise<void> {
  const [station] = await tx`SELECT 1 FROM ship_positions position
    JOIN stations station ON station.system_id = position.location->>'systemId'
    JOIN station_services service ON service.station_id = station.id
    WHERE position.ship_id = ${shipId} AND station.status = 'operational'
      AND station.operator_type = 'npc'
      AND service.service_type = ${service} AND service.enabled
      AND NOT EXISTS (SELECT 1 FROM ship_trips trip
        WHERE trip.ship_id = position.ship_id AND trip.status IN ('running', 'paused'))`;
  if (!station) throw new AppError("The ship must be docked at a station", 409, "NOT_DOCKED");
}

const minorUnits = (credits: number) =>
  BigInt(Math.round(credits)) * 10n ** BigInt(tradeConfig.currency.fractionDigits);

export const saleValue = (ship: ManagedShip): bigint => minorUnits(resaleValue(ship));

/** Sells all ships of a dissolving crew wherever they are, with the goods aboard. */
export async function sellShips(
  tx: TransactionSql,
  crewId: string,
  now: Date,
): Promise<{ readonly ships: bigint; readonly goods: bigint }> {
  const pilots = await tx<Array<{ pilot_id: string }>>`SELECT DISTINCT pilot_id FROM crew_ships
    WHERE crew_id = ${crewId}::uuid AND pilot_id IS NOT NULL ORDER BY pilot_id`;
  for (const { pilot_id: pilotId } of pilots) await reclaimShips(tx, crewId, pilotId, now);
  await reclaimShips(tx, crewId, crewId, now);
  const sold = await tx<Array<{ ship_id: string; state: ManagedShip }>>`DELETE FROM crew_ships
    WHERE crew_id = ${crewId}::uuid RETURNING ship_id, state`;
  const ids = sold.map((row) => row.ship_id);
  await tx`DELETE FROM crafting_jobs WHERE ship_id = ANY(${ids}::text[]) AND status = 'running'`;
  await tx`DELETE FROM ship_encounters
    WHERE ship_id = ANY(${ids}::text[]) AND status IN ('pending', 'waiting')`;
  await tx`UPDATE ship_trips SET status = 'cancelled', paused_at = NULL, halted = false,
    finished_at = GREATEST(started_at, ${now.toISOString()}::timestamptz)
    WHERE ship_id = ANY(${ids}::text[]) AND status IN ('running', 'paused')`;
  const holds = await tx<Array<{ id: string }>>`SELECT id FROM inventory_containers
    WHERE owner_type = 'ship' AND owner_id = ANY(${ids}::text[])`;
  return {
    ships: sold.reduce((sum, row) => sum + saleValue(row.state), 0n),
    goods: await clearStock(
      tx,
      holds.map((hold) => hold.id),
    ),
  };
}

export async function notifyPilot(
  tx: TransactionSql,
  pilotId: string,
  crewName: string,
  shipName: string,
  now: Date,
): Promise<void> {
  await tx`INSERT INTO world_events
    (aggregate_type, aggregate_id, event_type, payload, idempotency_key, occurred_at)
    VALUES ('player', ${pilotId}, 'crew.ship',
      ${JSON.stringify({ crewName, subject: shipName })}::text::jsonb,
      ${"crew.ship:" + randomUUID()}, ${now.toISOString()})`;
}
