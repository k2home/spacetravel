import { randomUUID } from "node:crypto";
import postgres, { type Sql } from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApplication } from "../src/server/app.js";
import { hashPassword } from "../src/server/accounts/crypto.js";
import type { PlayerStorageService } from "../src/server/inventory/storage.js";
import type { TravelService } from "../src/server/navigation/travel.js";
import { runMigrations } from "../src/server/persistence/migrate.js";
import { orderConfig, type OrderService, type OrderStepInput } from "../src/server/ships/orders.js";
import { fitModule, type PersonalShipService } from "../src/server/ships/service.js";
import type { ShipyardService } from "../src/server/ships/shipyard.js";
import type { GalaxyWorldService } from "../src/server/world/service.js";

const databaseUrl = process.env.DATABASE_URL;
const ore = "resource.iron-ore";

describe.skipIf(!databaseUrl)("standing orders", () => {
  const admin = databaseUrl ? postgres(databaseUrl, { max: 1 }) : null;
  const databaseName = "orders_" + randomUUID().replaceAll("-", "");
  let app: ReturnType<typeof createApplication>;
  let sql: Sql;
  let galaxy: GalaxyWorldService;
  let ships: PersonalShipService;
  let storage: PlayerStorageService;
  let travel: TravelService;
  let orders: OrderService;
  let passwordHash = "";
  let baseUrl = "";

  const own = async (playerId: string) => (await ships.overview(playerId)).ships[0]!;
  const hold = async (playerId: string) =>
    (await storage.list(playerId, (await ships.overview(playerId)).ships))[1]!;
  const place = async (playerId: string) => (await travel.overview(playerId)).ships[0]!;
  const order = async (playerId: string) => (await orders.overview(playerId)).ships[0]!.order!;
  async function player({ computer = true, module = null as string | null } = {}) {
    const id = randomUUID();
    await sql`INSERT INTO accounts (id, email, player_name, password_hash, status, email_verified_at)
      VALUES (${id}::uuid, ${id + "@example.invalid"}, ${"P" + id.slice(0, 12)}, ${passwordHash},
        'active', now())`;
    await sql`INSERT INTO account_roles (account_id, role) VALUES (${id}::uuid, 'player')`;
    await app.modules.resolve<ShipyardService>("ships.shipyard").overview(id);
    let ship = await own(id);
    if (computer) ship = fitModule(ship, "computer", "navigation-computer");
    if (module) ship = fitModule(ship, "utility", module);
    await sql`UPDATE player_states SET version = version + 1,
      state = jsonb_set(state, '{ships,0}', ${JSON.stringify(ship)}::text::jsonb)
      WHERE player_id = ${id}::uuid`;
    return { id, shipId: ship.id };
  }
  /** Another inhabited system next to the ship. */
  async function neighbour(playerId: string) {
    const { location } = await place(playerId);
    const system = galaxy
      .previewSector(location.sector)
      .systems.find((entry) => entry.npcPresence && entry.id !== location.systemId)!;
    return { sector: location.sector, systemId: system.id };
  }
  const step = (
    target: Pick<OrderStepInput, "sector" | "systemId">,
    action: OrderStepInput["action"] = "none",
    more: Partial<OrderStepInput> = {},
  ): OrderStepInput => ({
    ...target,
    action,
    itemId: null,
    quantity: null,
    limitMinorUnits: null,
    ...more,
  });
  /** Lets the time of journeys and mining pass and carries out what is due. */
  async function pass(shipId: string, hours = 1_000) {
    const shift = `${hours} hours`;
    await sql`UPDATE ship_trips SET started_at = started_at - ${shift}::interval,
      arrives_at = arrives_at - ${shift}::interval WHERE ship_id = ${shipId} AND status = 'running'`;
    await sql`UPDATE mining_operations SET started_at = started_at - ${shift}::interval,
      settled_at = settled_at - ${shift}::interval
      WHERE ship_id = ${shipId} AND status = 'running'`;
    await tick(shipId);
  }
  async function tick(shipId: string) {
    await sql`UPDATE ship_orders SET next_at = now() - interval '1 second'
      WHERE ship_id = ${shipId}`;
    await Promise.all([orders.settle(), orders.settle()]);
  }
  async function load(shipId: string, itemId: string, quantity: number) {
    await sql`INSERT INTO inventory_stacks
      (id, container_id, item_id, definition_version, quantity, attributes)
      SELECT gen_random_uuid(), container.id, item.item_id, item.version, ${quantity}, '{}'
      FROM inventory_containers container, item_definitions item
      WHERE container.owner_type = 'ship' AND container.owner_id = ${shipId}
        AND item.item_id = ${itemId} AND item.active`;
  }
  const events = (playerId: string) =>
    sql<Array<{ event_type: string; payload: Record<string, unknown> }>>`
      SELECT event_type, payload FROM world_events
      WHERE aggregate_type = 'player' AND aggregate_id = ${playerId} ORDER BY id`;

  beforeAll(async () => {
    if (!databaseUrl || !admin) throw new Error("DATABASE_URL is required");
    passwordHash = await hashPassword("Ship-Orders-Password-1!");
    await admin.unsafe("CREATE DATABASE " + databaseName);
    const url = new URL(databaseUrl);
    url.pathname = "/" + databaseName;
    await runMigrations(url.href);
    app = createApplication({
      host: "127.0.0.1",
      port: 0,
      nodeEnv: "test",
      shutdownTimeoutMs: 2_000,
      jobConcurrency: 1,
      databaseUrl: url.href,
      // Neither attacks nor events happen on the way.
      random: () => 0.9999,
    });
    await app.listen();
    const address = app.server.address();
    if (!address || typeof address === "string") throw new Error("Server address missing");
    baseUrl = `http://127.0.0.1:${address.port}`;
    sql = app.modules.resolve<Sql>("persistence.client");
    galaxy = app.modules.resolve<GalaxyWorldService>("world.galaxy");
    ships = app.modules.resolve<PersonalShipService>("ships.personal");
    storage = app.modules.resolve<PlayerStorageService>("inventory.storage");
    travel = app.modules.resolve<TravelService>("navigation.travel");
    orders = app.modules.resolve<OrderService>("ships.orders");
  });
  afterAll(async () => {
    await app?.close();
    await admin?.unsafe("DROP DATABASE IF EXISTS " + databaseName + " WITH (FORCE)");
    await admin?.end({ timeout: 5 });
  });

  it("carry goods between stations and stop after the last step", async () => {
    const { id, shipId } = await player();
    const home = (await place(id)).location;
    const target = await neighbour(id);
    await orders.save(id, {
      shipId,
      steps: [step(home, "buy", { itemId: ore, quantity: 5 }), step(target, "sell")],
      repeating: false,
      autoCombat: false,
    });
    await tick(shipId);
    expect((await hold(id)).stacks).toMatchObject([{ itemId: ore, quantity: 5 }]);
    await tick(shipId);
    expect((await place(id)).trip).toMatchObject({ destination: { systemId: target.systemId } });
    await pass(shipId);
    await tick(shipId);
    expect((await place(id)).location.systemId).toBe(target.systemId);
    expect((await hold(id)).stacks).toEqual([]);
    expect(await order(id)).toMatchObject({ status: "finished", step: 0 });
    // Only the end is reported, not every arrival.
    expect((await events(id)).map((event) => event.event_type)).toEqual(["order.finished"]);
    const trades = await sql`SELECT 1 FROM market_operations WHERE actor_id = ${id}`;
    expect(trades).toHaveLength(2);

    await orders.change(id, shipId, "resume");
    await tick(shipId);
    expect((await place(id)).trip).toMatchObject({ destination: { systemId: home.systemId } });
  });

  it("mine until the hold is full, then deliver again and again", async () => {
    const { id, shipId } = await player({ module: "mining-laser" });
    const { location } = await place(id);
    await orders.save(id, {
      shipId,
      steps: [step(location, "mine"), step(location, "sell")],
      repeating: true,
      autoCombat: false,
    });
    await tick(shipId);
    const [running] = await sql`SELECT status FROM mining_operations WHERE ship_id = ${shipId}`;
    if (!running) {
      // The generated system has nothing to mine for this ship.
      expect(await order(id)).toMatchObject({ status: "paused" });
      return;
    }
    await tick(shipId);
    expect(await order(id)).toMatchObject({ status: "running", step: 0 });
    await sql`UPDATE resource_deposits SET available = 100000`;
    await pass(shipId, 10_000);
    await sql`UPDATE mining_operations SET status = 'finished', finish_reason = 'stopped',
      finished_at = now() WHERE ship_id = ${shipId} AND status = 'running'`;
    await tick(shipId);
    await tick(shipId);
    await tick(shipId);
    const operations = await sql`SELECT 1 FROM mining_operations WHERE ship_id = ${shipId}`;
    expect(operations.length).toBeGreaterThan(1);
    expect((await order(id)).status).toBe("running");
  });

  it("wait for a better price before they pause with a notice", async () => {
    const { id, shipId } = await player();
    const { location } = await place(id);
    await hold(id);
    await load(shipId, ore, 3);
    await orders.save(id, {
      shipId,
      steps: [step(location, "sell", { itemId: ore, limitMinorUnits: "999999999" })],
      repeating: true,
      autoCombat: false,
    });
    for (let index = 0; index < orderConfig.retryMinutes.length; index += 1) {
      await tick(shipId);
      expect(await order(id)).toMatchObject({ status: "running", problem: "PRICE_CHANGED" });
    }
    await tick(shipId);
    expect(await order(id)).toMatchObject({ status: "paused", problem: "PRICE_CHANGED" });
    expect(await events(id)).toMatchObject([
      { event_type: "order.paused", payload: { reason: "PRICE_CHANGED" } },
    ]);
    expect((await hold(id)).stacks).toMatchObject([{ quantity: 3 }]);
  });

  it("need a computer, valid steps and an own ship", async () => {
    const { id, shipId } = await player({ computer: false });
    const { location } = await place(id);
    const save = (steps: OrderStepInput[], ship = shipId) =>
      orders.save(id, { shipId: ship, steps, repeating: false, autoCombat: false });
    await expect(save([step(location)])).rejects.toMatchObject({ code: "NAVIGATION_REQUIRED" });
    const other = await player();
    await expect(save([step(location)], other.shipId)).rejects.toMatchObject({
      code: "SHIP_NOT_FOUND",
    });
    for (const invalid of [
      step(location, "buy", { itemId: ore }),
      step(location, "buy", { itemId: "unknown", quantity: 1 }),
      step(location, "sell", { quantity: -1 }),
      step(location, "sell", { limitMinorUnits: "1.5" }),
      step(location, "mine", { itemId: "component.circuit" }),
    ]) {
      await expect(save([invalid])).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    }
    await expect(save([])).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    await expect(orders.change(id, shipId, "pause")).rejects.toMatchObject({
      code: "ORDER_NOT_FOUND",
    });
    const response = await fetch(baseUrl + "/api/ships/orders");
    expect(response.status).toBe(401);
  });

  it("fight alone if the owner allows it and wait for a decision otherwise", async () => {
    for (const autoCombat of [false, true]) {
      const { id, shipId } = await player();
      const target = await neighbour(id);
      await orders.save(id, { shipId, steps: [step(target)], repeating: false, autoCombat });
      await tick(shipId);
      const state = {
        enemy: {
          name: "Test",
          hull: 1,
          maxHull: 100,
          attack: 1,
          weaponsDisabled: false,
          driveDisabled: false,
        },
        shield: null,
        boostUsed: false,
        rounds: [],
        loot: [],
        recoveryCredits: 0,
      };
      await sql`WITH trip AS (UPDATE ship_trips SET status = 'paused', paused_at = started_at
          WHERE ship_id = ${shipId} AND status = 'running' RETURNING *)
        INSERT INTO ship_encounters (id, trip_id, player_id, ship_id, danger, status, round, state,
          starts_at)
        SELECT gen_random_uuid(), id, player_id, ship_id, 'guarded', 'waiting', 0,
          ${JSON.stringify(state)}::text::jsonb, started_at FROM trip`;
      await tick(shipId);
      expect((await place(id)).trip!.status).toBe(autoCombat ? "running" : "paused");
      expect((await order(id)).status).toBe("running");
    }
  });

  it("pause, end and disappear with the ship", async () => {
    const { id, shipId } = await player();
    const target = await neighbour(id);
    const input = { shipId, steps: [step(target)], repeating: true, autoCombat: true };
    await orders.save(id, input);
    await orders.change(id, shipId, "pause");
    await tick(shipId);
    expect((await place(id)).trip).toBeNull();
    await orders.change(id, shipId, "cancel");
    expect((await orders.overview(id)).ships[0]!.order).toBeNull();
    await orders.save(id, input);
    await sql`UPDATE player_states SET state = jsonb_set(state, '{ships,0,id}', '"ship_other"')
      WHERE player_id = ${id}::uuid`;
    await tick(shipId);
    expect(await sql`SELECT 1 FROM ship_orders WHERE ship_id = ${shipId}`).toHaveLength(0);
  });
});
