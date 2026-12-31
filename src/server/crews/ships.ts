import type { Sql, TransactionSql } from "postgres";
import { AppError } from "../errors.js";
import { tradeConfig } from "../market/trade.js";
import type { SystemLocation } from "../navigation/travel.js";
import {
  buildShip,
  type ManagedShip,
  type PersonalShipService,
  type ShipClass,
} from "../ships/service.js";
import { repairCost, resaleValue, shipPrices, type ShipyardService } from "../ships/shipyard.js";
import {
  assertAtStation,
  handOverShip,
  lockPlayerShips,
  notifyPilot,
  reclaimShips,
  saleValue,
  savePlayerShips,
  type CrewShipRow,
} from "./fleet.js";
import { developmentConfig, facilityLevel, staffAt, staffFactor } from "./technology.js";
import type { CrewActor, CrewRight, CrewService } from "./service.js";
import { eachDue } from "../dueWork.js";

/** Provisional values (roadmap section 23). Ship prices are those of the shipyard. */
export const crewShipConfig = { maxShips: 20, maxControlled: 20, sweepMs: 15_000 } as const;

const minorUnits = (credits: number) =>
  (BigInt(Math.round(credits)) * 10n ** BigInt(tradeConfig.currency.fractionDigits)).toString();

/** Mechanics aboard save a part of the costs. */
const crewRepairCost = (ship: ManagedShip, mechanics = 0) =>
  Math.ceil(repairCost(ship) * staffFactor(mechanics));

const shipLimit = async (tx: TransactionSql, crewId: string) =>
  crewShipConfig.maxShips +
  developmentConfig.hangarShips * (await facilityLevel(tx, crewId, "hangar"));

/** Ships that belong to the crew. Members with the right take control of them and return them. */
export class CrewShipService {
  constructor(
    private readonly sql: Sql,
    private readonly crews: CrewService,
    private readonly ships: PersonalShipService,
    private readonly shipyard: ShipyardService,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async overview(playerId: string) {
    // Also creates the first ship of a new player.
    const { dockedShipIds } = await this.shipyard.overview(playerId);
    const own = (await this.ships.overview(playerId)).ships;
    return this.crews.act(playerId, async (tx, actor) => {
      const rows = await tx<
        Array<{
          ship_id: string;
          pilot_id: string | null;
          autopilot: boolean;
          operation_id: string | null;
          fleet_name: string | null;
          pilot_name: string | null;
          ship: ManagedShip;
          location: SystemLocation;
          destination: SystemLocation | null;
          arrives_at: Date | string | null;
          trip_status: "running" | "paused" | null;
          stock: number;
        }>
      >`SELECT crew_ship.ship_id, crew_ship.pilot_id, crew_ship.autopilot, crew_ship.operation_id,
          fleet.name AS fleet_name, account.player_name AS pilot_name,
          COALESCE(crew_ship.state, (SELECT ship FROM player_states player,
            jsonb_array_elements(player.state->'ships') AS ship
            WHERE player.player_id = COALESCE(crew_ship.pilot_id, crew_ship.crew_id)
              AND ship->>'id' = crew_ship.ship_id)) AS ship,
          position.location, trip.destination, trip.arrives_at, trip.status AS trip_status,
          (SELECT COALESCE(sum(stack.quantity), 0)::int FROM inventory_containers container
            JOIN inventory_stacks stack ON stack.container_id = container.id
            WHERE container.owner_type = 'ship'
              AND container.owner_id = crew_ship.ship_id) AS stock
        FROM crew_ships crew_ship
        JOIN ship_positions position ON position.ship_id = crew_ship.ship_id
        LEFT JOIN accounts account ON account.id = crew_ship.pilot_id
        LEFT JOIN crew_fleets fleet ON fleet.id = crew_ship.fleet_id
        LEFT JOIN ship_trips trip ON trip.ship_id = crew_ship.ship_id
          AND trip.status IN ('running', 'paused')
        WHERE crew_ship.crew_id = ${actor.crew.id}::uuid`;
      const mechanics = await staffAt(
        tx,
        "mechanic",
        "ship_id",
        rows.map((row) => row.ship_id),
      );
      const [treasury] = await tx<Array<{ balance: string }>>`
        SELECT balance_minor_units::text AS balance FROM currency_accounts
        WHERE owner_type = 'crew' AND owner_id = ${actor.crew.id}`;
      return {
        crewName: actor.crew.name,
        mayUse: actor.rights.has("ships_use"),
        mayTrade: actor.rights.has("ships_trade"),
        mayRoute: actor.rights.has("trade_routes"),
        treasuryMinorUnits: treasury!.balance,
        currency: tradeConfig.currency,
        shipPrices,
        maxShips: await shipLimit(tx, actor.crew.id),
        /** Own ships at a trading station. A bought ship appears next to one of them. */
        deliveryShips: own
          .filter((ship) => dockedShipIds.includes(ship.id))
          .map((ship) => ({ id: ship.id, name: ship.name })),
        ships: rows
          .map((row) => ({
            id: row.ship_id,
            name: row.ship.name,
            class: row.ship.class,
            hull: row.ship.hull,
            maxHull: row.ship.maxHull,
            pilot: row.pilot_id === null ? null : { id: row.pilot_id, name: row.pilot_name! },
            /** Follows a route of the crew. */
            onRoute: row.autopilot,
            onOperation: row.operation_id !== null,
            fleetName: row.fleet_name,
            systemName: row.location.name,
            destinationName: row.destination?.name ?? null,
            arrivesAt: row.arrives_at === null ? null : new Date(row.arrives_at).toISOString(),
            underAttack: row.trip_status === "paused",
            cargo: row.stock,
            repairCost: crewRepairCost(row.ship, mechanics.get(row.ship_id)),
            resaleValue: resaleValue(row.ship),
          }))
          .sort((left, right) => left.name.localeCompare(right.name)),
      };
    });
  }

  /** Paid by the treasury. The ship appears next to an own ship of the buyer, without a pilot. */
  async buy(
    playerId: string,
    input: {
      readonly deliveryShipId: string;
      readonly shipClass: ShipClass;
      readonly name: string;
      readonly idempotencyKey: string;
    },
  ): Promise<void> {
    const { shipClass, deliveryShipId } = input;
    if (!Object.hasOwn(shipPrices, shipClass)) {
      throw new AppError("Invalid ship class", 400, "INVALID_SHIP_CLASS");
    }
    // Opens the station of the system if this is the first visit.
    await this.shipyard.overview(playerId);
    await this.crews.act(playerId, async (tx, actor) => {
      assertRight(actor, "ships_trade");
      const crewId = actor.crew.id;
      const key = `${input.idempotencyKey}:crew-ship:${crewId}`;
      if (await this.completed(tx, key)) return;
      const existing = (await this.rows(tx, crewId)).length;
      if (existing >= (await shipLimit(tx, crewId))) {
        throw new AppError("The crew has too many ships", 409, "SHIP_LIMIT");
      }
      const state = await lockPlayerShips(tx, playerId);
      if (!state.ships.some((ship) => ship.id === deliveryShipId)) throw shipNotFound();
      await assertAtStation(tx, deliveryShipId, "trade");
      const ship = { ...buildShip(crewId, [], shipClass, input.name), crewId };
      await tx`INSERT INTO ship_positions (ship_id, player_id, location)
        SELECT ${ship.id}, ${crewId}, location FROM ship_positions
        WHERE ship_id = ${deliveryShipId}`;
      await tx`INSERT INTO crew_ships (ship_id, crew_id, state)
        VALUES (${ship.id}, ${crewId}::uuid, ${JSON.stringify(ship)}::text::jsonb)`;
      const price = minorUnits(shipPrices[shipClass]);
      await this.crews.pay(tx, crewId, playerId, price, key, "ship");
      await this.crews.log(tx, crewId, "action", "ship.bought", actor.name, ship.name);
    });
  }

  /** Only ships without a pilot, at a trading station and with an empty hold. */
  async sell(playerId: string, shipId: string, idempotencyKey: string): Promise<void> {
    await this.crews.act(playerId, async (tx, actor) => {
      assertRight(actor, "ships_trade");
      const crewId = actor.crew.id;
      const key = `${idempotencyKey}:crew-ship-sale:${shipId}`;
      if (await this.completed(tx, key)) return;
      const ship = await this.idle(tx, crewId, shipId);
      await assertAtStation(tx, shipId, "trade");
      const [job] = await tx`SELECT 1 FROM crafting_jobs
        WHERE ship_id = ${shipId} AND status = 'running'`;
      if (job) throw new AppError("The ship is still crafting", 409, "SHIP_BUSY");
      const [cargo] = await tx`SELECT 1 FROM inventory_containers container
        JOIN inventory_stacks stack ON stack.container_id = container.id
        WHERE container.owner_type = 'ship' AND container.owner_id = ${shipId} LIMIT 1`;
      if (cargo) throw new AppError("The ship's hold must be empty", 409, "HOLD_NOT_EMPTY");
      // Position and journeys stay as history, like after the sale of a personal ship.
      await tx`DELETE FROM crew_ships WHERE ship_id = ${shipId}`;
      await this.crews.pay(tx, crewId, playerId, `-${saleValue(ship)}`, key, "ship");
      await this.crews.log(tx, crewId, "action", "ship.sold", actor.name, ship.name);
    });
  }

  /** Paid by the treasury, for idle ships and for those the member controls. */
  async repair(playerId: string, shipId: string, idempotencyKey: string): Promise<void> {
    await this.crews.act(playerId, async (tx, actor) => {
      assertRight(actor, "ships_use");
      const crewId = actor.crew.id;
      const key = `${idempotencyKey}:crew-ship-repair:${shipId}`;
      if (await this.completed(tx, key)) return;
      const row = await this.row(tx, crewId, shipId);
      if (row.operation_id) throw away();
      if (row.autopilot || (row.pilot_id !== null && row.pilot_id !== playerId)) throw controlled();
      const state = row.pilot_id === null ? null : await lockPlayerShips(tx, playerId);
      const ship = row.state ?? state!.ships.find((entry) => entry.id === shipId)!;
      const mechanics = await staffAt(tx, "mechanic", "ship_id", [shipId]);
      const cost = crewRepairCost(ship, mechanics.get(shipId));
      if (cost === 0) return;
      await assertAtStation(tx, shipId, "repair");
      const repaired = {
        ...ship,
        hull: ship.maxHull,
        damageZones: [],
        wear: 0,
        status: "operational" as const,
      };
      if (state) {
        const ships = state.ships.map((entry) => (entry.id === shipId ? repaired : entry));
        await savePlayerShips(tx, playerId, state, ships);
      } else {
        await tx`UPDATE crew_ships SET state = ${JSON.stringify(repaired)}::text::jsonb
          WHERE ship_id = ${shipId}`;
      }
      await this.crews.pay(tx, crewId, playerId, minorUnits(cost), key, "ship");
      await this.crews.log(tx, crewId, "action", "ship.repaired", actor.name, ship.name);
    });
  }

  /** Works at any distance, like the remote control of own ships. */
  async takeControl(playerId: string, shipId: string): Promise<void> {
    await this.ships.get(playerId);
    await this.crews.act(playerId, async (tx, actor) => {
      assertRight(actor, "ships_use");
      const row = await this.row(tx, actor.crew.id, shipId);
      if (row.pilot_id === playerId) return;
      const ship = await this.idle(tx, actor.crew.id, shipId);
      const state = await lockPlayerShips(tx, playerId);
      const controlledShips = state.ships.filter((entry) => entry.crewId).length;
      if (controlledShips >= crewShipConfig.maxControlled) {
        throw new AppError("You control too many ships", 409, "SHIP_LIMIT");
      }
      await tx`UPDATE crew_ships SET pilot_id = ${playerId}::uuid, state = NULL
        WHERE ship_id = ${shipId}`;
      await handOverShip(tx, shipId, playerId);
      // At the end, because the personal inventory travels with the first ship.
      await savePlayerShips(tx, playerId, state, [...state.ships, ship]);
      await this.crews.log(tx, actor.crew.id, "action", "ship.taken", actor.name, ship.name);
    });
  }

  /** By the pilot, or by a member who may trade ships. Not in the middle of a task. */
  async release(playerId: string, shipId: string): Promise<void> {
    await this.crews.act(playerId, async (tx, actor) => {
      const crewId = actor.crew.id;
      const { pilot_id: pilotId } = await this.row(tx, crewId, shipId);
      if (pilotId === null) return;
      if (pilotId !== playerId) assertRight(actor, "ships_trade");
      // Same order as every command of the pilot, so nothing starts after these checks.
      await lockPlayerShips(tx, pilotId);
      const [task] = await tx`SELECT 1 FROM mining_operations
          WHERE ship_id = ${shipId} AND status = 'running'
        UNION ALL SELECT 1 FROM crafting_jobs WHERE ship_id = ${shipId} AND status = 'running'`;
      if (task) throw new AppError("Finish mining and crafting first", 409, "SHIP_BUSY");
      const [attack] = await tx`SELECT 1 FROM ship_trips
        WHERE ship_id = ${shipId} AND status = 'paused' AND NOT halted`;
      if (attack) throw new AppError("Pirates have stopped the ship", 409, "SHIP_UNDER_ATTACK");
      const [ship] = await reclaimShips(tx, crewId, pilotId, this.now(), shipId);
      await this.crews.log(tx, crewId, "action", "ship.returned", actor.name, ship!.name);
      if (pilotId !== playerId) {
        await notifyPilot(tx, pilotId, actor.crew.name, ship!.name, this.now());
      }
    });
  }

  /** Returns ships whose pilots have lost the right, for example after a change of rank. */
  async settle(): Promise<void> {
    const pilots = await this.sql<Array<{ pilot_id: string }>>`SELECT DISTINCT pilot_id
      FROM crew_ships WHERE pilot_id IS NOT NULL`;
    await eachDue(
      this.sql,
      "crew-ship",
      pilots,
      (row) => row.pilot_id,
      async ({ pilot_id: pilotId }) => {
        try {
          await this.crews.act(pilotId, async (tx, actor) => {
            if (actor.rights.has("ships_use")) return;
            const { id: crewId, name } = actor.crew;
            for (const ship of await reclaimShips(tx, crewId, pilotId, this.now())) {
              await this.crews.log(tx, crewId, "action", "ship.returned", actor.name, ship.name);
              await notifyPilot(tx, pilotId, name, ship.name, this.now());
            }
          });
        } catch (error) {
          // The pilot has just left, and the ship is back already.
          if (!(error instanceof AppError)) throw error;
        }
      },
    );
  }

  private async completed(tx: TransactionSql, key: string): Promise<boolean> {
    const [done] = await tx`SELECT 1 FROM money_operations WHERE idempotency_key = ${key}`;
    return Boolean(done);
  }

  private rows(tx: TransactionSql, crewId: string) {
    return tx<CrewShipRow[]>`SELECT ship_id, pilot_id, state, autopilot, operation_id
      FROM crew_ships
      WHERE crew_id = ${crewId}::uuid FOR UPDATE`;
  }

  private async row(tx: TransactionSql, crewId: string, shipId: string): Promise<CrewShipRow> {
    const row = (await this.rows(tx, crewId)).find((entry) => entry.ship_id === shipId);
    if (!row) throw shipNotFound();
    return row;
  }

  private async idle(tx: TransactionSql, crewId: string, shipId: string): Promise<ManagedShip> {
    const { state, operation_id: operationId } = await this.row(tx, crewId, shipId);
    if (operationId) throw away();
    if (!state) throw controlled();
    return state;
  }
}

function assertRight(actor: CrewActor, right: CrewRight): void {
  if (!actor.rights.has(right)) throw new AppError("Missing crew right", 403, "CREW_FORBIDDEN");
}

const shipNotFound = () => new AppError("Ship not found", 404, "SHIP_NOT_FOUND");
const away = () => new AppError("The fleet is on an operation", 409, "FLEET_AWAY");
const controlled = () => new AppError("Another member controls the ship", 409, "SHIP_CONTROLLED");
