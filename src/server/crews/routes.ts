import type { Sql, TransactionSql } from "postgres";
import { AppError } from "../errors.js";
import type { SystemLocation } from "../navigation/travel.js";
import type { OrderService, OrderStepInput } from "../ships/orders.js";
import type { ManagedShip } from "../ships/service.js";
import { engageAutopilot, reclaimShips } from "./fleet.js";
import type { CrewActor, CrewService } from "./service.js";
import { eachDue } from "../dueWork.js";

interface RouteShip {
  readonly location: SystemLocation;
  readonly ship: ManagedShip;
}

/**
 * Orders for ships of the crew that nobody controls. They belong to the crew, so they continue
 * when the member who planned them leaves. Purchases and costs are paid by the treasury.
 */
export class CrewRouteService {
  constructor(
    private readonly sql: Sql,
    private readonly crews: CrewService,
    private readonly orders: OrderService,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async overview(playerId: string) {
    const { crewId, mayRoute, ships } = await this.crews.act(playerId, async (tx, actor) => ({
      crewId: actor.crew.id,
      mayRoute: actor.rights.has("trade_routes"),
      ships: await tx<RouteShip[]>`SELECT position.location,
          COALESCE(crew_ship.state, (SELECT ship FROM player_states player,
            jsonb_array_elements(player.state->'ships') AS ship
            WHERE player.player_id = crew_ship.crew_id
              AND ship->>'id' = crew_ship.ship_id)) AS ship
        FROM crew_ships crew_ship JOIN ship_positions position USING (ship_id)
        WHERE crew_ship.crew_id = ${actor.crew.id}::uuid AND crew_ship.pilot_id IS NULL
        ORDER BY crew_ship.ship_id`,
    }));
    return {
      ...(await this.orders.describe(
        ships.map((row) => row.ship),
        ships.map((row) => row.location),
        [crewId, playerId],
      )),
      mayRoute,
    };
  }

  /** Starts or replaces the route of a ship without a pilot. */
  async save(
    playerId: string,
    input: {
      readonly shipId: string;
      readonly steps: readonly OrderStepInput[];
      readonly repeating: boolean;
    },
  ): Promise<void> {
    const steps = await this.orders.check(input.steps);
    await this.crews.act(playerId, async (tx, actor) => {
      const { autopilot } = await this.lockShip(tx, actor, input.shipId);
      const crewId = actor.crew.id;
      if (!autopilot) await engageAutopilot(tx, crewId, input.shipId);
      // Nobody could decide during an attack, so these ships always fight themselves.
      await this.orders.begin(tx, crewId, { ...input, steps, autoCombat: true });
      await this.log(tx, actor, "route.started", input.shipId);
    });
  }

  /** The ship returns to the pool when its route is cancelled. A journey continues. */
  async change(
    playerId: string,
    shipId: string,
    action: "pause" | "resume" | "cancel",
  ): Promise<void> {
    if (!["pause", "resume", "cancel"].includes(action)) {
      throw new AppError("Invalid action", 400, "VALIDATION_FAILED");
    }
    await this.crews.act(playerId, async (tx, actor) => {
      const { autopilot } = await this.lockShip(tx, actor, shipId);
      if (!autopilot) throw new AppError("Order not found", 404, "ORDER_NOT_FOUND");
      const crewId = actor.crew.id;
      if (action !== "cancel") {
        await this.orders.changeWithin(tx, crewId, shipId, action);
        const type = action === "pause" ? "route.paused" : "route.resumed";
        return this.log(tx, actor, type, shipId);
      }
      const [attack] = await tx`SELECT 1 FROM ship_trips
        WHERE ship_id = ${shipId} AND status = 'paused'`;
      if (attack) throw new AppError("The ship is stopped on its way", 409, "SHIP_UNDER_ATTACK");
      await this.log(tx, actor, "route.cancelled", shipId);
      await reclaimShips(tx, crewId, crewId, this.now(), shipId);
    });
  }

  /** Ships whose route has ended are free again. */
  async settle(): Promise<void> {
    const done = await this.sql<Array<{ ship_id: string; crew_id: string }>>`
      SELECT ship.ship_id, ship.crew_id FROM crew_ships ship
      WHERE ship.autopilot AND NOT EXISTS (SELECT 1 FROM ship_orders
        WHERE ship_orders.ship_id = ship.ship_id AND status IN ('running', 'paused'))`;
    await eachDue(
      this.sql,
      "crew-route",
      done,
      (row) => row.ship_id,
      async ({ ship_id: shipId, crew_id: crewId }) => {
        await this.sql.begin(async (tx) => {
          await tx`SELECT 1 FROM crews WHERE id = ${crewId}::uuid FOR UPDATE`;
          const [open] = await tx`SELECT 1 FROM ship_orders WHERE ship_id = ${shipId}
          AND status IN ('running', 'paused')`;
          if (!open) await reclaimShips(tx, crewId, crewId, this.now(), shipId);
        });
      },
    );
  }

  private async lockShip(tx: TransactionSql, actor: CrewActor, shipId: string) {
    if (!actor.rights.has("trade_routes")) {
      throw new AppError("Missing crew right", 403, "CREW_FORBIDDEN");
    }
    const [ship] = await tx<
      Array<{ pilot_id: string | null; autopilot: boolean; operation_id: string | null }>
    >`
      SELECT pilot_id, autopilot, operation_id FROM crew_ships
      WHERE ship_id = ${shipId} AND crew_id = ${actor.crew.id}::uuid FOR UPDATE`;
    if (!ship) throw new AppError("Ship not found", 404, "SHIP_NOT_FOUND");
    if (ship.operation_id) {
      throw new AppError("The fleet is on an operation", 409, "FLEET_AWAY");
    }
    if (ship.pilot_id) {
      throw new AppError("Another member controls the ship", 409, "SHIP_CONTROLLED");
    }
    return ship;
  }

  private async log(tx: TransactionSql, actor: CrewActor, type: string, shipId: string) {
    const [ship] = await tx<Array<{ name: string }>>`SELECT ship->>'name' AS name
      FROM player_states player, jsonb_array_elements(player.state->'ships') AS ship
      WHERE player.player_id = ${actor.crew.id}::uuid AND ship->>'id' = ${shipId}`;
    await this.crews.log(tx, actor.crew.id, "action", type, actor.name, ship?.name ?? "");
  }
}
