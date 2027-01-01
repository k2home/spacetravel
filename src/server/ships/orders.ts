import { createHash, randomUUID } from "node:crypto";
import type { Sql, TransactionSql } from "postgres";
import type { CombatService } from "../combat/service.js";
import { notifyCrew } from "../crews/notices.js";
import { AppError } from "../errors.js";
import { choicesOf, type TripEventKind } from "../navigation/events.js";
import type { InventoryService } from "../inventory/service.js";
import { tradeConfig, type TradeService } from "../market/trade.js";
import {
  toLocation,
  type SystemLocation,
  type SystemReference,
  type TravelService,
} from "../navigation/travel.js";
import { mineableResources } from "../resources/deposits.js";
import type { MiningService } from "../resources/mining.js";
import type { GalaxyWorldService } from "../world/service.js";
import { moduleStat, type ManagedShip, type PersonalShipService } from "./service.js";

export type OrderAction = "none" | "sell" | "buy" | "mine";

export interface OrderStepInput extends SystemReference {
  readonly action: OrderAction;
  /** Without it a ship sells all goods or mines the most plentiful resource. */
  readonly itemId: string | null;
  readonly quantity: number | null;
  /** Lowest price for a sale, highest one for a purchase. */
  readonly limitMinorUnits: string | null;
}

export interface OrderStep extends OrderStepInput {
  readonly name: string;
}

/** Provisional values (roadmap section 23). */
export const orderConfig = {
  /** Ships need a computer that can navigate alone. */
  navigationLevel: 1,
  maxSteps: 10,
  maxQuantity: 10_000,
  sweepMs: 15_000,
  /** Waiting times after a problem that may pass. Then the order pauses. */
  retryMinutes: [1, 5, 15, 30, 60],
  /** Problems that may pass by themselves. */
  passing: [
    "OUT_OF_STOCK",
    "PRICE_CHANGED",
    "ROUTE_STALE",
    "SHIP_BUSY",
    "SHIP_IN_TRANSIT",
    "SHIP_UNDER_ATTACK",
    "PERSISTENCE_CONFLICT",
  ],
  /** What a ship sells when the order names no item. Equipment and supplies stay aboard. */
  soldCategories: ["resource", "material", "component", "commodity"],
  knownPlaces: 60,
} as const;

interface OrderRow {
  ship_id: string;
  id: string;
  player_id: string;
  steps: OrderStep[];
  repeating: boolean;
  auto_combat: boolean;
  status: "running" | "paused" | "finished";
  step: number;
  run: number;
  attempts: number;
  problem: string | null;
}

export class OrderService {
  constructor(
    private readonly sql: Sql,
    private readonly galaxy: GalaxyWorldService,
    private readonly ships: PersonalShipService,
    private readonly travel: TravelService,
    private readonly trade: TradeService,
    private readonly mining: MiningService,
    private readonly combat: CombatService,
    private readonly inventory: InventoryService,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async overview(playerId: string) {
    const { ships } = await this.ships.overview(playerId);
    const located = await this.travel.overview(playerId);
    return this.describe(
      ships,
      located.ships.map((ship) => ship.location),
      [playerId],
    );
  }

  /** What is needed to plan orders for these ships. */
  async describe(
    ships: readonly ManagedShip[],
    positions: readonly SystemLocation[],
    /** Their earlier destinations are offered, too. */
    travellers: readonly string[],
  ) {
    const rows = await this.sql<OrderRow[]>`SELECT * FROM ship_orders
      WHERE ship_id = ANY(${ships.map((ship) => ship.id)}::text[])`;
    const items = await this.sql<Array<{ id: string; name: string }>>`
      SELECT DISTINCT ON (item_id) item_id AS id, display_name AS name FROM item_definitions
      WHERE item_id = ANY(${Object.keys(tradeConfig.stationPrices)}::text[]) AND active
      ORDER BY item_id, version DESC`;
    return {
      currency: tradeConfig.currency,
      maxSteps: orderConfig.maxSteps,
      ships: ships.map((ship) => {
        const row = rows.find((entry) => entry.ship_id === ship.id);
        return {
          shipId: ship.id,
          capable: capable(ship),
          order: row
            ? {
                steps: row.steps,
                repeating: row.repeating,
                autoCombat: row.auto_combat,
                status: row.status,
                step: row.step,
                problem: row.problem,
              }
            : null,
        };
      }),
      items: [...items],
      resources: mineableResources.map(({ id, name }) => ({ id, name })),
      places: await this.places(travellers, positions),
    };
  }

  /** Replaces the order of a ship. It starts at once. */
  async save(
    playerId: string,
    input: {
      readonly shipId: string;
      readonly steps: readonly OrderStepInput[];
      readonly repeating: boolean;
      readonly autoCombat: boolean;
    },
  ): Promise<void> {
    const steps = await this.check(input.steps);
    // Creates the positions of new ships.
    await this.travel.overview(playerId);
    await this.sql.begin((tx) => this.begin(tx, playerId, { ...input, steps }));
  }

  /** Names and rules of the places, before a transaction begins. */
  async check(inputs: readonly OrderStepInput[]): Promise<OrderStep[]> {
    if (inputs.length < 1 || inputs.length > orderConfig.maxSteps) {
      throw new AppError("Invalid number of steps", 400, "VALIDATION_FAILED");
    }
    const steps: OrderStep[] = [];
    for (const step of inputs) steps.push(await this.checked(step));
    return steps;
  }

  /** Starts an order for a ship that the owner controls. */
  async begin(
    tx: TransactionSql,
    playerId: string,
    input: {
      readonly shipId: string;
      readonly steps: readonly OrderStep[];
      readonly repeating: boolean;
      readonly autoCombat: boolean;
    },
  ): Promise<void> {
    const { shipId, steps } = input;
    const now = this.now().toISOString();
    assertCapable(await this.lockShip(tx, playerId, shipId));
    await tx`INSERT INTO ship_orders
        (ship_id, id, player_id, steps, repeating, auto_combat, status, next_at, updated_at)
        VALUES (${shipId}, ${randomUUID()}::uuid, ${playerId}::uuid,
          ${JSON.stringify(steps)}::text::jsonb, ${input.repeating}, ${input.autoCombat},
          'running', ${now}, ${now})
        ON CONFLICT (ship_id) DO UPDATE SET id = excluded.id, player_id = excluded.player_id,
          steps = excluded.steps, repeating = excluded.repeating,
          auto_combat = excluded.auto_combat, status = 'running', step = 0, run = 0, attempts = 0,
          problem = NULL, next_at = excluded.next_at, updated_at = excluded.updated_at`;
  }

  /** A journey or mining that has already begun continues in every case. */
  async change(
    playerId: string,
    shipId: string,
    action: "pause" | "resume" | "cancel",
  ): Promise<void> {
    if (!["pause", "resume", "cancel"].includes(action)) {
      throw new AppError("Invalid action", 400, "VALIDATION_FAILED");
    }
    await this.sql.begin((tx) => this.changeWithin(tx, playerId, shipId, action));
  }

  async changeWithin(
    tx: TransactionSql,
    playerId: string,
    shipId: string,
    action: "pause" | "resume" | "cancel",
  ): Promise<void> {
    const now = this.now().toISOString();
    const ship = await this.lockShip(tx, playerId, shipId);
    if (action === "cancel") {
      await tx`DELETE FROM ship_orders
          WHERE ship_id = ${shipId} AND player_id = ${playerId}::uuid`;
      return;
    }
    if (action === "resume") assertCapable(ship);
    const changed = await tx`UPDATE ship_orders SET problem = NULL, attempts = 0,
          status = ${action === "pause" ? "paused" : "running"}, next_at = ${now},
          -- A finished order starts again from the beginning.
          step = CASE WHEN status = 'finished' THEN 0 ELSE step END,
          run = CASE WHEN status = 'finished' THEN run + 1 ELSE run END,
          updated_at = ${now}
        WHERE ship_id = ${shipId} AND player_id = ${playerId}::uuid RETURNING ship_id`;
    if (changed.length === 0) throw new AppError("Order not found", 404, "ORDER_NOT_FOUND");
  }

  /** Carries out what is due. Every step uses the same commands as a player, with fixed keys. */
  async settle(): Promise<void> {
    const now = this.now();
    // The new date keeps other processes away while this one works.
    const due = await this.sql<OrderRow[]>`UPDATE ship_orders SET next_at = ${this.later(1)}
      WHERE ship_id IN (SELECT ship_id FROM ship_orders
        WHERE status = 'running' AND next_at <= ${now.toISOString()}
        ORDER BY next_at, ship_id LIMIT 200 FOR UPDATE SKIP LOCKED)
      RETURNING *`;
    const failures: unknown[] = [];
    for (const order of due) {
      try {
        const done = await this.work(order);
        await this.proceed(order, done);
      } catch (error) {
        if (error instanceof AppError) await this.fail(order, error.code);
        // One order must not keep the others waiting. It is tried again in a minute.
        else failures.push(error);
      }
    }
    if (failures.length > 0) throw failures[0];
  }

  /** Returns true when the current step is complete. */
  private async work(order: OrderRow): Promise<boolean> {
    const { player_id: playerId, ship_id: shipId } = order;
    const { ships } = await this.ships.overview(playerId);
    const ship = ships.find((entry) => entry.id === shipId);
    if (!ship) {
      // Sold, lost or returned to the crew.
      await this.sql`DELETE FROM ship_orders WHERE id = ${order.id}::uuid`;
      return false;
    }
    assertCapable(ship);
    const view = (await this.travel.overview(playerId)).ships.find(
      (entry) => entry.shipId === shipId,
    )!;
    if (view.trip) {
      if (order.auto_combat && view.trip.pausedAt && !view.trip.halted) {
        await this.fight(playerId, shipId);
      } else if (view.trip.halted && (await this.crewOf(playerId))) {
        // Nobody waits for a decision on a route of the crew.
        await this.moveOn(playerId, shipId);
      }
      return false;
    }
    const step = order.steps[order.step]!;
    const key = `order:${order.id}:${order.run}`;
    if (view.location.systemId !== step.systemId) {
      await this.mining.stop(playerId, shipId);
      await this.depart(playerId, shipId, step, key);
      return false;
    }
    if (step.action === "sell") return this.sell(playerId, shipId, step, key);
    if (step.action === "buy") return this.buy(playerId, shipId, step, key);
    if (step.action === "mine") return this.mine(playerId, shipId, step, key);
    return true;
  }

  /** Fills the tank where possible and adds stops for refuelling if they are necessary. */
  private async depart(
    playerId: string,
    shipId: string,
    { sector, systemId }: OrderStep,
    key: string,
  ): Promise<void> {
    await this.travel.refuel(playerId, shipId);
    let stops: SystemReference[] = [];
    let preview = await this.travel.preview(playerId, shipId, sector, systemId, { refuel: true });
    if (!preview.options[0]!.affordable && preview.suggestion) {
      stops = preview.suggestion
        .slice(0, -1)
        .map((stop) => ({ sector: stop.sector, systemId: stop.systemId }));
      preview = await this.travel.preview(playerId, shipId, sector, systemId, {
        refuel: true,
        stops,
      });
    }
    if (!preview.options[0]!.affordable) {
      throw new AppError("Insufficient fuel", 409, "INSUFFICIENT_FUEL");
    }
    await this.travel.start({
      playerId,
      shipId,
      sector,
      systemId,
      stops,
      refuel: true,
      speedFactor: preview.options[0]!.speedFactor,
      graphRevision: preview.graphRevision,
      // A journey that ends elsewhere is followed by a new one from there.
      idempotencyKey: operationKey(key, randomUUID()),
    });
  }

  /** Avoids dangers and ignores finds. */
  private async moveOn(playerId: string, shipId: string): Promise<void> {
    const [event] = await this.sql<Array<{ id: string; kind: TripEventKind }>>`
      SELECT event.id, event.kind FROM trip_events event
      JOIN ship_trips trip ON trip.id = event.trip_id
      WHERE trip.ship_id = ${shipId} AND trip.status = 'paused' AND event.status = 'waiting'`;
    if (!event) return this.travel.resume(playerId, shipId);
    // The last choice is the careful one.
    await this.travel.decide(playerId, event.id, choicesOf(event.kind).at(-1)!);
  }

  private async crewOf(ownerId: string): Promise<boolean> {
    const [crew] = await this.sql`SELECT 1 FROM crews WHERE id = ${ownerId}::uuid`;
    return Boolean(crew);
  }

  private async fight(playerId: string, shipId: string): Promise<void> {
    const { encounters } = await this.combat.overview(playerId);
    const waiting = encounters.find(
      (entry) => entry.shipId === shipId && entry.status === "waiting",
    );
    if (!waiting) return;
    await this.combat.act({
      playerId,
      encounterId: waiting.id,
      round: waiting.round,
      action: "auto",
      target: "hull",
    });
  }

  private async market(playerId: string, shipId: string) {
    const { stations, containers } = await this.trade.overview(playerId);
    const hold = containers.find((entry) => entry.ownerType === "ship" && entry.ownerId === shipId);
    const station = stations.find(
      (entry) => entry.region !== null && hold && entry.containerIds.includes(hold.id),
    );
    if (!hold || !station) {
      throw new AppError("There is no trading station here", 409, "STATION_NOT_FOUND");
    }
    return { hold, station };
  }

  private async sell(playerId: string, shipId: string, step: OrderStep, key: string) {
    const { hold, station } = await this.market(playerId, shipId);
    const sellable = await this.sql<Array<{ item_id: string }>>`
      SELECT DISTINCT item_id FROM item_definitions
      WHERE category = ANY(${[...orderConfig.soldCategories]}::text[])`;
    const stacks = hold.stacks.filter(
      (stack) =>
        station.purchasePrices[stack.itemId] !== undefined &&
        (step.itemId === null
          ? sellable.some((item) => item.item_id === stack.itemId)
          : stack.itemId === step.itemId),
    );
    let rest = step.quantity ?? Infinity;
    for (const stack of stacks) {
      const quantity = Math.min(rest, stack.quantity);
      if (quantity === 0) break;
      await this.once(() =>
        this.trade.sellToStation({
          playerId,
          stationId: station.id,
          containerId: hold.id,
          stackId: stack.id,
          quantity,
          expectedUnitPrice: step.limitMinorUnits ?? undefined,
          idempotencyKey: operationKey(key, stack.id),
        }),
      );
      rest -= quantity;
    }
    return true;
  }

  private async buy(playerId: string, shipId: string, step: OrderStep, key: string) {
    const { hold, station } = await this.market(playerId, shipId);
    const quantity = Math.min(step.quantity!, await this.inventory.room(hold.id, step.itemId!));
    if (quantity > 0) {
      await this.once(() =>
        this.trade.buyFromStation({
          playerId,
          stationId: station.id,
          containerId: hold.id,
          itemId: step.itemId!,
          quantity,
          expectedUnitPrice: step.limitMinorUnits ?? undefined,
          idempotencyKey: operationKey(key, "purchase"),
        }),
      );
    }
    return true;
  }

  /** Mines until the hold is full. */
  private async mine(playerId: string, shipId: string, step: OrderStep, key: string) {
    const idempotencyKey = operationKey(key, "mining");
    const view = (await this.mining.overview(playerId)).find((entry) => entry.shipId === shipId)!;
    const [own] = await this.sql<Array<{ status: string }>>`SELECT status FROM mining_operations
      WHERE idempotency_key = ${idempotencyKey}`;
    if (own) return own.status === "finished";
    const suitable = view.deposits
      .filter(
        (entry) =>
          (entry.moduleInstalled || entry.bareShare > 0) &&
          (step.itemId === null || entry.resourceId === step.itemId),
      )
      .sort(
        (left, right) =>
          Number(right.moduleInstalled) - Number(left.moduleInstalled) ||
          right.available - left.available,
      )[0];
    if (!suitable) {
      const present = view.deposits.some(
        (entry) => step.itemId === null || entry.resourceId === step.itemId,
      );
      throw present
        ? new AppError("A suitable mining module is required", 409, "MODULE_REQUIRED")
        : new AppError("The ship is not at this deposit", 409, "DEPOSIT_NOT_IN_REACH");
    }
    await this.mining.start({
      playerId,
      shipId,
      planetId: suitable.planetId,
      resourceId: suitable.resourceId,
      idempotencyKey,
    });
    return false;
  }

  /** The keys belong to this order alone, so a different content only follows a completed trade. */
  private async once(command: () => Promise<void>): Promise<void> {
    try {
      await command();
    } catch (error) {
      if (!(error instanceof AppError) || error.code !== "IDEMPOTENCY_CONFLICT") throw error;
    }
  }

  private async proceed(order: OrderRow, done: boolean): Promise<void> {
    const last = order.step + 1 >= order.steps.length;
    const finished = done && last && !order.repeating;
    const now = this.now().toISOString();
    await this.sql.begin(async (tx) => {
      // The owner may have changed the order in the meantime.
      const changed = await tx`UPDATE ship_orders SET attempts = 0, problem = NULL,
          next_at = ${now}, updated_at = ${now},
          status = ${finished ? "finished" : "running"},
          step = ${done ? (last ? 0 : order.step + 1) : order.step},
          run = ${done ? order.run + 1 : order.run}
        WHERE id = ${order.id}::uuid AND status = 'running' AND run = ${order.run}
        RETURNING ship_id`;
      if (changed.length > 0 && finished) await this.notify(tx, order, "order.finished", null);
    });
  }

  private async fail(order: OrderRow, problem: string): Promise<void> {
    const wait = (orderConfig.passing as readonly string[]).includes(problem)
      ? orderConfig.retryMinutes[order.attempts]
      : undefined;
    await this.sql.begin(async (tx) => {
      const changed = await tx`UPDATE ship_orders SET problem = ${problem},
          attempts = attempts + 1, next_at = ${this.later(wait ?? 0)},
          status = ${wait === undefined ? "paused" : "running"},
          updated_at = ${this.now().toISOString()}
        WHERE id = ${order.id}::uuid AND status = 'running' AND run = ${order.run}
        RETURNING ship_id`;
      if (changed.length > 0 && wait === undefined) {
        await this.notify(tx, order, "order.paused", problem);
      }
    });
  }

  private async notify(
    tx: TransactionSql,
    order: OrderRow,
    type: "order.finished" | "order.paused",
    problem: string | null,
  ): Promise<void> {
    // Members of a crew see one short notice; the page of its ships explains the rest.
    const [crewShip] = await tx<Array<{ name: string }>>`SELECT ship->>'name' AS name
      FROM crews crew JOIN player_states player ON player.player_id = crew.id,
        jsonb_array_elements(player.state->'ships') AS ship
      WHERE crew.id = ${order.player_id}::uuid AND ship->>'id' = ${order.ship_id}`;
    if (crewShip) {
      await notifyCrew(tx, order.player_id, "crew.route", crewShip.name, this.now());
      return;
    }
    await tx`INSERT INTO world_events
      (aggregate_type, aggregate_id, event_type, payload, idempotency_key, occurred_at)
      SELECT 'player', ${order.player_id}, ${type}, jsonb_build_object(
          'shipName', (SELECT ship->>'name' FROM player_states player,
            jsonb_array_elements(player.state->'ships') AS ship
            WHERE player.player_id = ${order.player_id}::uuid AND ship->>'id' = position.ship_id),
          'systemId', position.location->>'systemId', 'systemName', position.location->>'name',
          'sector', position.location->'sector', 'reason', ${problem}::text),
        ${`${type}:${randomUUID()}`}, ${this.now().toISOString()}
      FROM ship_positions position WHERE position.ship_id = ${order.ship_id}`;
  }

  private later(minutes: number): string {
    return new Date(this.now().getTime() + minutes * 60_000).toISOString();
  }

  private async lockShip(
    tx: TransactionSql,
    playerId: string,
    shipId: string,
  ): Promise<ManagedShip> {
    const [player] = await tx<Array<{ ships: ManagedShip[] }>>`SELECT state->'ships' AS ships
      FROM player_states WHERE player_id = ${playerId}::uuid FOR UPDATE`;
    const ship = player?.ships.find((entry) => entry.id === shipId);
    if (!ship) throw new AppError("Ship not found", 404, "SHIP_NOT_FOUND");
    return ship;
  }

  private async checked(step: OrderStepInput): Promise<OrderStep> {
    const { sector, systemId, action, itemId, quantity, limitMinorUnits } = step;
    const system = this.galaxy.getSystem(sector, systemId);
    if (!(await this.galaxy.isCharted(system))) {
      throw new AppError("System not found", 404, "SYSTEM_NOT_FOUND");
    }
    const { name } = toLocation(sector, system);
    const place = { sector, systemId, name };
    const none = { itemId: null, quantity: null, limitMinorUnits: null };
    const invalid = () => new AppError("Invalid order step", 400, "VALIDATION_FAILED");
    if (action === "none") return { ...place, action, ...none };
    if (action === "mine") {
      if (itemId !== null && !mineableResources.some((entry) => entry.id === itemId)) {
        throw invalid();
      }
      return { ...place, action, ...none, itemId };
    }
    const amount =
      quantity === null ||
      (Number.isInteger(quantity) && quantity >= 1 && quantity <= orderConfig.maxQuantity);
    const limit = limitMinorUnits === null || /^[1-9][0-9]{0,14}$/.test(limitMinorUnits);
    const known = itemId === null || Object.hasOwn(tradeConfig.stationPrices, itemId);
    const complete = action === "sell" || (itemId !== null && quantity !== null);
    if (!["sell", "buy"].includes(action) || !amount || !limit || !known || !complete) {
      throw invalid();
    }
    if (!system.npcPresence) {
      throw new AppError("There is no trading station in this system", 404, "STATION_NOT_FOUND");
    }
    return { ...place, action, itemId, quantity, limitMinorUnits };
  }

  /** Places of own ships, earlier destinations and inhabited systems around the ships. */
  private async places(travellers: readonly string[], positions: readonly SystemLocation[]) {
    const visited = await this.sql<Array<{ location: SystemLocation }>>`
      SELECT destination AS location FROM ship_trips
      WHERE player_id = ANY(${[...travellers]}::text[]) AND status = 'completed'
      GROUP BY destination ORDER BY max(finished_at) DESC LIMIT ${orderConfig.knownPlaces}`;
    const sectors = new Map(
      positions.map(({ sector }) => [`${sector.x}/${sector.y}/${sector.z}`, sector]),
    );
    const nearby = [...sectors.values()].flatMap((sector) =>
      this.galaxy
        .previewSector(sector)
        .systems.filter((system) => system.npcPresence)
        .map((system) => toLocation(sector, system)),
    );
    const all = [...positions, ...visited.map((row) => row.location), ...nearby];
    const places = new Map(
      all.map((location) => [
        location.systemId,
        {
          systemId: location.systemId,
          name: location.name,
          sector: location.sector,
          inhabited: this.galaxy.getSystem(location.sector, location.systemId).npcPresence,
        },
      ]),
    );
    return [...places.values()].sort((left, right) => left.name.localeCompare(right.name));
  }
}

/** Short, because the services append their own parts to it. */
const operationKey = (key: string, part: string) =>
  "order:" + createHash("sha256").update(`${key}:${part}`).digest("hex").slice(0, 32);

const capable = (ship: ManagedShip) =>
  moduleStat(ship, "navigation") >= orderConfig.navigationLevel;

function assertCapable(ship: ManagedShip): void {
  if (!capable(ship)) {
    throw new AppError("A navigation computer is required", 409, "NAVIGATION_REQUIRED");
  }
}
