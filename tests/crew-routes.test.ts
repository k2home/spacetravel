import { randomUUID } from "node:crypto";
import postgres, { type Sql } from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApplication } from "../src/server/app.js";
import { hashPassword } from "../src/server/accounts/crypto.js";
import type { CrewRouteService } from "../src/server/crews/routes.js";
import type { CrewService } from "../src/server/crews/service.js";
import type { CrewShipService } from "../src/server/crews/ships.js";
import type { SystemLocation } from "../src/server/navigation/travel.js";
import { runMigrations } from "../src/server/persistence/migrate.js";
import type { OrderService, OrderStepInput } from "../src/server/ships/orders.js";
import {
  fitModule,
  type ManagedShip,
  type PersonalShipService,
} from "../src/server/ships/service.js";
import type { UpkeepService } from "../src/server/ships/upkeep.js";
import type { ShipyardService } from "../src/server/ships/shipyard.js";
import type { GalaxyWorldService } from "../src/server/world/service.js";

const databaseUrl = process.env.DATABASE_URL;
const ore = "resource.iron-ore";

describe.skipIf(!databaseUrl)("crew routes", () => {
  const admin = databaseUrl ? postgres(databaseUrl, { max: 1 }) : null;
  const databaseName = "crewroutes_" + randomUUID().replaceAll("-", "");
  let app: ReturnType<typeof createApplication>;
  let sql: Sql;
  let galaxy: GalaxyWorldService;
  let ships: PersonalShipService;
  let orders: OrderService;
  let shipyard: ShipyardService;
  let crews: CrewService;
  let fleet: CrewShipService;
  let routes: CrewRouteService;
  let upkeep: UpkeepService;
  let luck = 0.9999;
  let passwordHash = "";

  async function player() {
    const id = randomUUID();
    await sql`INSERT INTO accounts (id, email, player_name, password_hash, status, email_verified_at)
      VALUES (${id}::uuid, ${id + "@example.invalid"}, ${"P" + id.slice(0, 12)}, ${passwordHash},
        'active', now())`;
    await sql`INSERT INTO account_roles (account_id, role) VALUES (${id}::uuid, 'player')`;
    await shipyard.overview(id);
    return id;
  }
  /** A crew with a free ship that can navigate alone. */
  async function crewWithShip() {
    const leader = await player();
    await crews.found(leader, { name: "Route " + randomUUID().slice(0, 8), emblem: "star" });
    const { id, name } = (await crews.overview(leader)).crew!;
    await sql`UPDATE currency_accounts SET balance_minor_units = 5000000
      WHERE owner_type = 'crew' AND owner_id = ${id}`;
    const [first] = (await ships.overview(leader)).ships;
    await fleet.buy(leader, {
      deliveryShipId: first!.id,
      shipClass: "scout",
      name: "Frachter",
      idempotencyKey: randomUUID(),
    });
    const [row] = await sql<Array<{ ship_id: string; state: ManagedShip }>>`
      SELECT ship_id, state FROM crew_ships WHERE crew_id = ${id}::uuid`;
    const ship = fitModule(row!.state, "computer", "navigation-computer");
    await sql`UPDATE crew_ships SET state = ${JSON.stringify(ship)}::text::jsonb
      WHERE ship_id = ${ship.id}`;
    return { id, name, leader, shipId: ship.id };
  }
  async function join(crewId: string, leader: string, rights: string[]) {
    const member = await player();
    await crews.apply(member, crewId);
    await crews.invite(leader, member);
    await sql`UPDATE crew_positions SET rights = ${rights}::text[]
      WHERE crew_id = ${crewId}::uuid AND kind = 'rank'`;
    return member;
  }
  const place = async (shipId: string) => {
    const [row] = await sql<Array<{ location: SystemLocation }>>`SELECT location
      FROM ship_positions WHERE ship_id = ${shipId}`;
    return row!.location;
  };
  async function neighbour(shipId: string) {
    const { sector, systemId } = await place(shipId);
    const system = galaxy
      .previewSector(sector)
      .systems.find((entry) => entry.npcPresence && entry.id !== systemId)!;
    return { sector, systemId: system.id };
  }
  const route = async (playerId: string, shipId: string) =>
    (await routes.overview(playerId)).ships.find((ship) => ship.shipId === shipId)!.order;
  const view = async (playerId: string) => (await fleet.overview(playerId)).ships[0]!;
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
    await Promise.all([routes.settle(), routes.settle()]);
  }
  beforeAll(async () => {
    if (!databaseUrl || !admin) throw new Error("DATABASE_URL is required");
    passwordHash = await hashPassword("Crew-Routes-Password-1!");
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
      random: () => luck,
    });
    await app.listen();
    sql = app.modules.resolve<Sql>("persistence.client");
    galaxy = app.modules.resolve<GalaxyWorldService>("world.galaxy");
    ships = app.modules.resolve<PersonalShipService>("ships.personal");
    shipyard = app.modules.resolve<ShipyardService>("ships.shipyard");
    crews = app.modules.resolve<CrewService>("crews.service");
    fleet = app.modules.resolve<CrewShipService>("crews.ships");
    routes = app.modules.resolve<CrewRouteService>("crews.routes");
    upkeep = app.modules.resolve<UpkeepService>("ships.upkeep");
    orders = app.modules.resolve<OrderService>("ships.orders");
  });
  afterAll(async () => {
    await app?.close();
    await admin?.unsafe("DROP DATABASE IF EXISTS " + databaseName + " WITH (FORCE)");
    await admin?.end({ timeout: 5 });
  });

  it("trade for the treasury and go on when the planning member leaves", async () => {
    const { id, leader, shipId } = await crewWithShip();
    const member = await join(id, leader, ["trade_routes"]);
    const home = await place(shipId);
    const target = await neighbour(shipId);
    await routes.save(member, {
      shipId,
      steps: [step(home, "buy", { itemId: ore, quantity: 5 }), step(target, "sell")],
      repeating: false,
    });
    expect(await view(leader)).toMatchObject({ onRoute: true, pilot: null, name: "Frachter" });
    await expect(fleet.takeControl(leader, shipId)).rejects.toMatchObject({
      code: "SHIP_CONTROLLED",
    });
    await tick(shipId);
    expect(await view(leader)).toMatchObject({ cargo: 5 });
    await crews.leave(member);
    await tick(shipId);
    expect((await view(leader)).arrivesAt).not.toBeNull();
    await pass(shipId);
    await tick(shipId);
    // The route has ended, and the ship is free again.
    expect(await view(leader)).toMatchObject({ onRoute: false, cargo: 0 });
    expect((await place(shipId)).systemId).toBe(target.systemId);
    expect(await route(leader, shipId)).toBeNull();
    await upkeep.settle();
    const booked = await sql<Array<{ kind: string; player_id: string | null }>>`
      SELECT kind, player_id FROM crew_transactions
      WHERE crew_id = ${id}::uuid AND player_id IS NULL ORDER BY created_at`;
    expect(booked.map((entry) => entry.kind).sort()).toEqual(["ship", "trade", "trade"]);
    // The crew never becomes a player.
    expect(await sql`SELECT 1 FROM player_states WHERE player_id = ${id}::uuid`).toHaveLength(0);
    expect(
      await sql`SELECT 1 FROM currency_accounts WHERE owner_type = 'player' AND owner_id = ${id}`,
    ).toHaveLength(0);
    const notices = await sql`SELECT 1 FROM world_events
      WHERE aggregate_id = ${leader} AND event_type = 'crew.route'`;
    expect(notices).toHaveLength(1);
  });

  it("need the right and a ship without a pilot", async () => {
    const { id, leader, shipId } = await crewWithShip();
    const member = await join(id, leader, ["ships_use"]);
    const input = { shipId, steps: [step(await neighbour(shipId))], repeating: true };
    await expect(routes.save(member, input)).rejects.toMatchObject({ code: "CREW_FORBIDDEN" });
    await fleet.takeControl(member, shipId);
    await expect(routes.save(leader, input)).rejects.toMatchObject({ code: "SHIP_CONTROLLED" });
    await fleet.release(member, shipId);
    await expect(routes.change(leader, shipId, "pause")).rejects.toMatchObject({
      code: "ORDER_NOT_FOUND",
    });
    await routes.save(leader, input);
    await routes.change(leader, shipId, "pause");
    await tick(shipId);
    expect((await view(leader)).arrivesAt).toBeNull();
    expect(await route(leader, shipId)).toMatchObject({ status: "paused", repeating: true });
    await routes.change(leader, shipId, "resume");
    await tick(shipId);
    expect((await view(leader)).arrivesAt).not.toBeNull();
    await routes.change(leader, shipId, "cancel");
    // The journey goes on without the route.
    expect(await view(leader)).toMatchObject({ onRoute: false, arrivesAt: expect.any(String) });
    await fleet.takeControl(member, shipId);
    expect((await ships.overview(member)).ships.map((ship) => ship.id)).toContain(shipId);
  });

  it("fight alone, pay for the recovery and can be lost", async () => {
    for (const danger of ["guarded", "dangerous"]) {
      const { id, leader, shipId } = await crewWithShip();
      const input = { shipId, steps: [step(await neighbour(shipId))], repeating: true };
      await routes.save(leader, input);
      await tick(shipId);
      const state = {
        enemy: {
          name: "Test",
          hull: 100_000,
          maxHull: 100_000,
          attack: 100_000,
          weaponsDisabled: false,
          driveDisabled: false,
        },
        shield: null,
        boostUsed: true,
        rounds: [],
        loot: [],
        recoveryCredits: 0,
      };
      await sql`WITH trip AS (UPDATE ship_trips SET status = 'paused', paused_at = started_at
          WHERE ship_id = ${shipId} AND status = 'running' RETURNING *)
        INSERT INTO ship_encounters (id, trip_id, player_id, ship_id, danger, status, round, state,
          starts_at)
        SELECT gen_random_uuid(), id, player_id, ship_id, ${danger}, 'waiting', 0,
          ${JSON.stringify(state)}::text::jsonb, started_at FROM trip`;
      luck = danger === "dangerous" ? 0 : 0.9999;
      await tick(shipId);
      luck = 0.9999;
      const [encounter] = await sql<Array<{ status: string }>>`SELECT status FROM ship_encounters
        WHERE ship_id = ${shipId}`;
      expect(encounter!.status).toBe("defeated");
      const { ships: remaining } = await fleet.overview(leader);
      if (danger === "guarded") {
        expect(remaining).toMatchObject([{ onRoute: true }]);
        const paid = await sql`SELECT 1 FROM crew_transactions
          WHERE crew_id = ${id}::uuid AND kind = 'ship' AND player_id IS NULL AND amount_minor_units < 0`;
        expect(paid).toHaveLength(1);
      } else {
        expect(remaining).toEqual([]);
        const lost = await sql`SELECT 1 FROM lost_ships WHERE crew_id = ${id}::uuid`;
        expect(lost).toHaveLength(1);
        expect(await sql`SELECT 1 FROM player_states WHERE player_id = ${id}::uuid`).toHaveLength(
          0,
        );
      }
    }
  });

  it("end when the crew is dissolved", async () => {
    const { id, name, leader, shipId } = await crewWithShip();
    await routes.save(leader, {
      shipId,
      steps: [step(await neighbour(shipId))],
      repeating: true,
    });
    await tick(shipId);
    await crews.dissolve(leader, name);
    expect(await sql`SELECT 1 FROM ship_orders WHERE ship_id = ${shipId}`).toHaveLength(0);
    expect(await sql`SELECT 1 FROM player_states WHERE player_id = ${id}::uuid`).toHaveLength(0);
  });
});
