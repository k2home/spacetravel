import { randomUUID } from "node:crypto";
import type { Sql, TransactionSql } from "postgres";
import { lockPlayerShips, savePlayerShips } from "../crews/fleet.js";
import type { CrewService } from "../crews/service.js";
import { AppError } from "../errors.js";
import { tradeConfig, type TradeService } from "../market/trade.js";
import { fuelPrice } from "../navigation/journey.js";
import type { FuelMarket } from "../navigation/travel.js";
import { travelConfig } from "../navigation/space.js";
import { travelCost, upkeepConfig } from "./costs.js";
import type { ManagedShip } from "./service.js";
import { eachDue } from "../dueWork.js";

interface EndedTrip {
  id: string;
  ship_id: string;
  player_id: string;
  crew_id: string | null;
  /** Without a pilot the crew stands in the place of the player. */
  piloted: boolean;
}

/** Bills journeys after they have ended. Private ships are paid by the pilot, others by the crew. */
export class UpkeepService implements FuelMarket {
  constructor(
    private readonly sql: Sql,
    private readonly trade: TradeService,
    private readonly crews: CrewService,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async overview(playerId: string) {
    const from = new Date(this.now().getTime() - upkeepConfig.reportDays * 86_400_000);
    const rows = await this.sql<Array<{ ship_id: string; amount: string; unpaid: string }>>`
      SELECT ship_id, sum(amount_minor_units)::text AS amount,
        COALESCE(sum(amount_minor_units) FILTER (WHERE NOT paid), 0)::text AS unpaid
      FROM ship_costs WHERE payer_type = 'player' AND payer_id = ${playerId}::uuid
        AND charged_at > ${from.toISOString()} GROUP BY ship_id`;
    return {
      days: upkeepConfig.reportDays,
      ships: Object.fromEntries(
        rows.map((row) => [
          row.ship_id,
          { amountMinorUnits: row.amount, unpaidMinorUnits: row.unpaid },
        ]),
      ),
    };
  }

  async settle(playerId?: string): Promise<void> {
    const ended = await this.sql<EndedTrip[]>`
      SELECT trip.id, trip.ship_id, trip.player_id, crew_ship.crew_id,
        EXISTS (SELECT 1 FROM player_states player
          WHERE player.player_id::text = trip.player_id) AS piloted
      FROM ship_trips trip
      LEFT JOIN crew_ships crew_ship ON crew_ship.ship_id = trip.ship_id
      WHERE trip.upkeep_due AND trip.status IN ('completed', 'cancelled')
        AND trip.finished_at <= ${this.now().toISOString()}
        ${playerId === undefined ? this.sql`` : this.sql`AND trip.player_id = ${playerId}`}
      ORDER BY trip.finished_at, trip.id LIMIT 500`;
    await eachDue(
      this.sql,
      playerId === undefined ? "ship-costs" : null,
      ended,
      (trip) => trip.id,
      (trip) => this.bill(trip),
    );
  }

  /** The wallet has to exist before fuel can be bought. */
  prepare(playerId: string): Promise<void> {
    return this.trade.openWallet(playerId);
  }

  /** Sells as much fuel as the payer can afford. The rows of crew and pilot are locked. */
  async buy(
    tx: TransactionSql,
    playerId: string,
    crewId: string | undefined,
    wanted: number,
  ): Promise<number> {
    const [account] = await tx<Array<{ balance: string }>>`
      SELECT balance_minor_units::text AS balance FROM currency_accounts
      WHERE currency_code = ${tradeConfig.currency.code}
        AND owner_type = ${crewId ? "crew" : "player"} AND owner_id = ${crewId ?? playerId}`;
    const affordable = Number(account?.balance ?? 0) / travelConfig.fuelPriceMinorUnits;
    const units = Math.min(wanted, Math.floor(affordable));
    const amount = String(fuelPrice(units));
    if (units <= 0) return 0;
    const key = `fuel:${randomUUID()}`;
    try {
      await tx.savepoint(async (inner) => {
        const member = playerId === crewId ? null : playerId;
        if (crewId) await this.crews.pay(inner, crewId, member, amount, key, "ship");
        else await this.trade.charge(inner, playerId, amount, key);
      });
      return units;
    } catch (error) {
      // The money was spent elsewhere in the same moment.
      if (error instanceof AppError && error.code === "INSUFFICIENT_FUNDS") return 0;
      throw error;
    }
  }

  private async bill(trip: EndedTrip): Promise<void> {
    if (!trip.crew_id && !trip.piloted) {
      // The crew has sold or lost its ship.
      await this.sql`UPDATE ship_trips SET upkeep_due = false WHERE id = ${trip.id}::uuid`;
      return;
    }
    if (!trip.crew_id) await this.trade.openWallet(trip.player_id);
    await this.sql.begin(async (tx) => {
      let pilotId: string | null = trip.player_id;
      let idle: ManagedShip | null = null;
      if (trip.crew_id) {
        await tx`SELECT 1 FROM crews WHERE id = ${trip.crew_id}::uuid FOR UPDATE`;
        const [row] = await tx<Array<{ controller: string | null; state: ManagedShip | null }>>`
          SELECT CASE WHEN autopilot THEN crew_id ELSE pilot_id END AS controller, state FROM crew_ships WHERE ship_id = ${trip.ship_id} FOR UPDATE`;
        // The ship has been sold or lost in the meantime.
        pilotId = row?.controller ?? null;
        idle = row?.state ?? null;
      }
      const state = pilotId === null ? null : await lockPlayerShips(tx, pilotId);
      const [ended] = await tx<Array<{ distance: number; seconds: number; planned: number }>>`
        UPDATE ship_trips SET upkeep_due = false WHERE id = ${trip.id}::uuid AND upkeep_due
        RETURNING (route->>'distance')::float8 AS distance,
          GREATEST(0, extract(epoch FROM LEAST(finished_at, arrives_at) - started_at))::float8
            AS seconds,
          GREATEST(1, extract(epoch FROM arrives_at - started_at))::float8 AS planned`;
      const ship = idle ?? state?.ships.find((entry) => entry.id === trip.ship_id);
      if (!ended || !ship) return;
      const amount = travelCost(ship, ended.seconds);
      const paid = amount === 0 || (await this.pay(tx, trip, pilotId, String(amount)));
      const wear =
        (ship.wear ?? 0) +
        ended.distance *
          Math.min(1, ended.seconds / ended.planned) *
          upkeepConfig.wearPerLightUnit +
        (paid ? 0 : upkeepConfig.unpaidWear);
      const worn = { ...ship, wear: Number(Math.min(100, wear).toFixed(2)) };
      if (state && pilotId !== null) {
        const ships = state.ships.map((entry) => (entry.id === ship.id ? worn : entry));
        await savePlayerShips(tx, pilotId, state, ships);
      } else {
        await tx`UPDATE crew_ships SET state = ${JSON.stringify(worn)}::text::jsonb
          WHERE ship_id = ${ship.id}`;
      }
      await tx`INSERT INTO ship_costs
        (trip_id, ship_id, payer_type, payer_id, amount_minor_units, paid, charged_at)
        VALUES (${trip.id}::uuid, ${ship.id}, ${trip.crew_id ? "crew" : "player"},
          ${trip.crew_id ?? trip.player_id}::uuid, ${amount}, ${paid},
          ${this.now().toISOString()})`;
    });
  }

  /** Nobody is stopped for lack of money. An unpaid ship wears out faster instead. */
  private async pay(
    tx: TransactionSql,
    trip: EndedTrip,
    pilotId: string | null,
    amount: string,
  ): Promise<boolean> {
    try {
      await tx.savepoint(async (inner) => {
        const key = "upkeep:" + trip.id;
        const member = pilotId === trip.crew_id ? null : pilotId;
        if (trip.crew_id) await this.crews.pay(inner, trip.crew_id, member, amount, key, "ship");
        else await this.trade.charge(inner, trip.player_id, amount, key);
      });
      return true;
    } catch (error) {
      if (error instanceof AppError && error.code === "INSUFFICIENT_FUNDS") return false;
      throw error;
    }
  }
}
