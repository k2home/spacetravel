import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import postgres, { type Sql } from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { hashPassword } from "../src/server/accounts/crypto.js";
import { createApplication } from "../src/server/app.js";
import { CraftingService } from "../src/server/crafting/service.js";
import { CrewPlanningService } from "../src/server/crews/planning.js";
import { CrewService } from "../src/server/crews/service.js";
import { CrewShipService } from "../src/server/crews/ships.js";
import type { MoneyService } from "../src/server/economy/service.js";
import type { InventoryService } from "../src/server/inventory/service.js";
import type { PlayerStorageService } from "../src/server/inventory/storage.js";
import type { TradeService } from "../src/server/market/trade.js";
import { travelConfig, TravelService } from "../src/server/navigation/travel.js";
import { runMigrations } from "../src/server/persistence/migrate.js";
import type { PersonalShipService } from "../src/server/ships/service.js";
import { shipPrices, type ShipyardService } from "../src/server/ships/shipyard.js";
import type { GalaxyWorldService } from "../src/server/world/service.js";

const databaseUrl = process.env.DATABASE_URL;
const hour = 3_600_000;

describe.skipIf(!databaseUrl)("crew ships", () => {
  const admin = databaseUrl ? postgres(databaseUrl, { max: 1 }) : null;
  const databaseName = "crewships_" + randomUUID().replaceAll("-", "");
  const password = "Crew-Ships-Password-Test-1!";
  let passwordHash: string;
  let app: ReturnType<typeof createApplication>;
  let baseUrl: string;
  let sql: Sql;
  let galaxy: GalaxyWorldService;
  let ships: PersonalShipService;
  let shipyard: ShipyardService;
  let storage: PlayerStorageService;
  let crews: CrewService;
  let fleet: CrewShipService;
  let travel: TravelService;
  let clock: Date;
  let luck: number;

  const cents = (credits: number) => BigInt(credits) * 100n;
  async function player() {
    const id = randomUUID();
    await sql`INSERT INTO accounts (id, email, player_name, password_hash, status, email_verified_at)
      VALUES (${id}::uuid, ${id + "@example.invalid"}, ${"P" + id.slice(0, 12)}, ${passwordHash},
        'active', now())`;
    await sql`INSERT INTO account_roles (account_id, role) VALUES (${id}::uuid, 'player')`;
    await shipyard.overview(id);
    return id;
  }
  async function crewWith(size: number, credits = 50_000) {
    const leader = await player();
    await crews.found(leader, { name: "Fleet " + randomUUID().slice(0, 8), emblem: "star" });
    const { id, name } = (await crews.overview(leader)).crew!;
    await sql`UPDATE currency_accounts SET balance_minor_units = ${cents(credits).toString()}
      WHERE owner_type = 'crew' AND owner_id = ${id}`;
    const members: string[] = [];
    for (let index = 0; index < size; index += 1) {
      const member = await player();
      await crews.apply(member, id);
      await crews.invite(leader, member);
      members.push(member);
    }
    return { id, name, leader, members };
  }
  const allow = async (crewId: string, rights: string[]) =>
    sql`UPDATE crew_positions SET rights = ${rights}::text[]
      WHERE crew_id = ${crewId}::uuid AND kind = 'rank'`;
  const treasury = async (crewId: string) => {
    const [row] = await sql<Array<{ balance: string }>>`SELECT balance_minor_units::text AS balance
      FROM currency_accounts WHERE owner_type = 'crew' AND owner_id = ${crewId}`;
    return BigInt(row!.balance);
  };
  const own = async (playerId: string) => (await ships.overview(playerId)).ships;
  async function buy(buyer: string, name = "Gemeinsam", shipClass: "scout" | "frigate" = "scout") {
    const [first] = await own(buyer);
    await fleet.buy(buyer, {
      deliveryShipId: first!.id,
      shipClass,
      name,
      idempotencyKey: randomUUID(),
    });
    return (await fleet.overview(buyer)).ships.find((ship) => ship.name === name)!.id;
  }
  async function depart(pilot: string, shipId: string) {
    const { ships: views } = await travel.overview(pilot);
    const { location } = views.find((ship) => ship.shipId === shipId)!;
    const target = galaxy
      .previewSector(location.sector)
      .systems.find((system) => system.id !== location.systemId)!;
    const preview = await travel.preview(pilot, shipId, location.sector, target.id);
    await travel.start({
      playerId: pilot,
      shipId,
      sector: location.sector,
      systemId: target.id,
      speedFactor: travelConfig.speedFactors[0],
      graphRevision: preview.graphRevision,
      idempotencyKey: randomUUID(),
    });
    return target.id;
  }
  async function load(shipId: string, itemId: string, quantity: number) {
    await sql`INSERT INTO inventory_stacks
      (id, container_id, item_id, definition_version, quantity, attributes)
      SELECT gen_random_uuid(), container.id, item.item_id, item.version, ${quantity}, '{}'
      FROM inventory_containers container, item_definitions item
      WHERE container.owner_type = 'ship' AND container.owner_id = ${shipId}
        AND item.item_id = ${itemId} AND item.active`;
  }

  beforeAll(async () => {
    if (!databaseUrl || !admin) throw new Error("DATABASE_URL is required");
    passwordHash = await hashPassword(password);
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
    });
    await app.listen();
    baseUrl = "http://127.0.0.1:" + (app.server.address() as AddressInfo).port;
    sql = app.modules.resolve<Sql>("persistence.client");
    galaxy = app.modules.resolve<GalaxyWorldService>("world.galaxy");
    ships = app.modules.resolve<PersonalShipService>("ships.personal");
    shipyard = app.modules.resolve<ShipyardService>("ships.shipyard");
    storage = app.modules.resolve<PlayerStorageService>("inventory.storage");
    const now = () => clock;
    crews = new CrewService(
      sql,
      app.modules.resolve<MoneyService>("money.service"),
      app.modules.resolve<TradeService>("market.trade"),
      app.modules.resolve<InventoryService>("inventory.service"),
      now,
    );
    fleet = new CrewShipService(sql, crews, ships, shipyard, now);
    travel = new TravelService(sql, galaxy, ships, now, () => luck);
  });
  beforeEach(() => {
    // Ahead of the server's clock, so its background jobs find nothing due.
    clock = new Date(Date.now() + 60 * 24 * hour);
    luck = 1;
  });
  afterAll(async () => {
    await app?.close();
    await admin?.unsafe("DROP DATABASE IF EXISTS " + databaseName + " WITH (FORCE)");
    await admin?.end({ timeout: 5 });
  });

  it("are bought and sold with the treasury by members with the right", async () => {
    const { id, leader, members } = await crewWith(1);
    const [anna] = members as [string];
    await allow(id, ["ships_use"]);
    await expect(buy(anna)).rejects.toMatchObject({ code: "CREW_FORBIDDEN" });
    const [first] = await own(leader);
    const order = {
      deliveryShipId: first!.id,
      shipClass: "scout" as const,
      name: "Gemeinsam",
      idempotencyKey: randomUUID(),
    };
    await Promise.all([fleet.buy(leader, order), fleet.buy(leader, order)]);
    expect(await treasury(id)).toBe(cents(50_000 - shipPrices.scout));
    const view = await fleet.overview(anna);
    expect(view.ships).toMatchObject([{ name: "Gemeinsam", pilot: null, cargo: 0 }]);
    expect(await own(leader)).toHaveLength(1);
    await expect(
      fleet.buy(leader, { ...order, deliveryShipId: "ship_x", idempotencyKey: randomUUID() }),
    ).rejects.toMatchObject({ code: "SHIP_NOT_FOUND" });

    const shipId = view.ships[0]!.id;
    await expect(fleet.sell(anna, shipId, randomUUID())).rejects.toMatchObject({
      code: "CREW_FORBIDDEN",
    });
    await fleet.takeControl(anna, shipId);
    await expect(fleet.sell(leader, shipId, randomUUID())).rejects.toMatchObject({
      code: "SHIP_CONTROLLED",
    });
    await fleet.release(anna, shipId);
    const key = randomUUID();
    await Promise.all([fleet.sell(leader, shipId, key), fleet.sell(leader, shipId, key)]);
    expect(await treasury(id)).toBe(cents(50_000 - shipPrices.scout / 2));
    expect((await fleet.overview(leader)).ships).toEqual([]);

    const poor = await crewWith(0, 10);
    await expect(buy(poor.leader)).rejects.toMatchObject({ code: "INSUFFICIENT_FUNDS" });
    expect((await fleet.overview(poor.leader)).ships).toEqual([]);
  });

  it("have one pilot at a time, who cannot sell or strip them", async () => {
    const { id, leader, members } = await crewWith(2);
    const [anna, ben] = members as [string, string];
    const shipId = await buy(leader);
    await expect(fleet.takeControl(anna, shipId)).rejects.toMatchObject({
      code: "CREW_FORBIDDEN",
    });
    await allow(id, ["ships_use"]);
    const results = await Promise.allSettled([
      fleet.takeControl(anna, shipId),
      fleet.takeControl(ben, shipId),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const { pilot } = (await fleet.overview(leader)).ships[0]!;
    const [winner, loser] = pilot!.id === anna ? [anna, ben] : [ben, anna];
    await fleet.takeControl(winner, shipId);
    expect((await own(winner)).map((ship) => ship.id)).toContain(shipId);
    expect(await own(loser)).toHaveLength(1);
    await expect(fleet.release(loser, shipId)).rejects.toMatchObject({ code: "CREW_FORBIDDEN" });

    await expect(
      shipyard.sellShip({ playerId: winner, shipId, idempotencyKey: randomUUID() }),
    ).rejects.toMatchObject({ code: "CREW_PROPERTY" });
    const [first] = await own(winner);
    await expect(
      shipyard.sellShip({ playerId: winner, shipId: first!.id, idempotencyKey: randomUUID() }),
    ).rejects.toMatchObject({ code: "LAST_SHIP" });
    await shipyard.installModule(winner, shipId, "ion-drive").catch(() => undefined);
    await sql`UPDATE player_states SET state = jsonb_set(state, '{ships,1,modules,drive}',
      '"ion-drive"'), version = version + 1 WHERE player_id = ${winner}::uuid`;
    await expect(shipyard.removeModule(winner, shipId, "drive")).rejects.toMatchObject({
      code: "CREW_PROPERTY",
    });

    // Somebody who may trade ships can recall them, and the pilot hears about it.
    await fleet.release(leader, shipId);
    expect(await own(winner)).toHaveLength(1);
    const { notifications } = await galaxy.getNotificationFeed(winner, 5);
    expect(notifications[0]).toMatchObject({ type: "crew.ship", subject: "Gemeinsam" });
    const foreign = await crewWith(0);
    await expect(fleet.takeControl(foreign.leader, shipId)).rejects.toMatchObject({
      code: "SHIP_NOT_FOUND",
    });
  });

  it("keep their cargo when the control changes", async () => {
    const { id, leader, members } = await crewWith(1);
    const [anna] = members as [string];
    await allow(id, ["ships_use"]);
    const shipId = await buy(leader);
    await fleet.takeControl(anna, shipId);
    const holdOf = async (playerId: string) =>
      (await storage.list(playerId, await own(playerId))).find((hold) => hold.ownerId === shipId);
    const hold = (await holdOf(anna))!;
    await load(shipId, "resource.iron-ore", 3);
    await fleet.release(anna, shipId);
    const inventory = app.modules.resolve<InventoryService>("inventory.service");
    await expect(inventory.get(hold.id, { type: "player", id: anna })).rejects.toMatchObject({
      statusCode: 403,
    });
    await expect(fleet.sell(leader, shipId, randomUUID())).rejects.toMatchObject({
      code: "HOLD_NOT_EMPTY",
    });
    await fleet.takeControl(leader, shipId);
    expect((await holdOf(leader))!.stacks).toMatchObject([
      { itemId: "resource.iron-ore", quantity: 3 },
    ]);
  });

  it("come back at once when the pilot leaves, and still arrive", async () => {
    const { id, leader, members } = await crewWith(2);
    const [anna, ben] = members as [string, string];
    await allow(id, ["ships_use"]);
    const [first, second] = [await buy(leader, "Erstes"), await buy(leader, "Zweites")];
    await fleet.takeControl(anna, first);
    await fleet.takeControl(ben, second);
    const target = await depart(anna, first);
    await crews.leave(anna);
    await crews.exclude(leader, ben, "Test");
    expect(await own(anna)).toHaveLength(1);
    expect(await own(ben)).toHaveLength(1);
    expect((await fleet.overview(leader)).ships).toMatchObject([
      { name: "Erstes", pilot: null, arrivesAt: expect.any(String) },
      { name: "Zweites", pilot: null, arrivesAt: null },
    ]);
    // Another member takes over in flight.
    await fleet.takeControl(leader, first);
    clock = new Date(clock.getTime() + 1_000 * hour);
    await travel.settleArrivals();
    const arrived = (await travel.overview(leader)).ships.find((ship) => ship.shipId === first)!;
    expect(arrived).toMatchObject({ trip: null, location: { systemId: target } });
    // Without a pilot the ship arrives as well.
    await depart(leader, first);
    await fleet.release(leader, first);
    clock = new Date(clock.getTime() + 1_000 * hour);
    await travel.settleArrivals();
    expect((await fleet.overview(leader)).ships[0]).toMatchObject({ arrivesAt: null });
  });

  it("wait for the next pilot after an attack or while goods are made", async () => {
    const { id, leader, members } = await crewWith(1);
    const [anna] = members as [string];
    await allow(id, ["ships_use"]);
    const [attacked, workshop] = [await buy(leader, "Alpha"), await buy(leader, "Beta")];
    await fleet.takeControl(anna, attacked);
    await fleet.takeControl(anna, workshop);
    await depart(anna, attacked);
    const [trip] = await sql<Array<{ id: string }>>`SELECT id FROM ship_trips
      WHERE ship_id = ${attacked} AND status = 'running'`;
    await sql`INSERT INTO ship_encounters
      (id, trip_id, player_id, ship_id, danger, state, starts_at)
      VALUES (${randomUUID()}::uuid, ${trip!.id}::uuid, ${anna}, ${attacked}, 'guarded',
        '{"rounds": []}'::jsonb, ${clock.toISOString()})
      ON CONFLICT (trip_id) DO UPDATE SET starts_at = EXCLUDED.starts_at`;
    await travel.settleArrivals(anna);
    await expect(fleet.release(anna, attacked)).rejects.toMatchObject({
      code: "SHIP_UNDER_ATTACK",
    });
    await sql`INSERT INTO crafting_jobs (id, idempotency_key, player_id, ship_id, recipe_id, place,
        item_id, quantity, started_at, finishes_at)
      VALUES (${randomUUID()}::uuid, ${randomUUID()}, ${anna}, ${workshop}, 'metal-plate',
        'station', 'component.metal-plate', 1, ${clock.toISOString()}, ${clock.toISOString()})`;
    await expect(fleet.release(anna, workshop)).rejects.toMatchObject({ code: "SHIP_BUSY" });

    // Losing the right takes both ships away.
    await fleet.settle();
    expect(await own(anna)).toHaveLength(3);
    await allow(id, []);
    await Promise.all([fleet.settle(), fleet.settle()]);
    expect(await own(anna)).toHaveLength(1);
    const crafting = new CraftingService(
      sql,
      ships,
      storage,
      app.modules.resolve<InventoryService>("inventory.service"),
      app.modules.resolve<TradeService>("market.trade"),
      () => clock,
    );
    await crafting.settle();
    expect(await sql`SELECT 1 FROM player_states WHERE player_id = ${id}::uuid`).toHaveLength(0);
    await fleet.takeControl(leader, attacked);
    await fleet.takeControl(leader, workshop);
    const [encounter] = await sql`SELECT player_id, status FROM ship_encounters
      WHERE ship_id = ${attacked}`;
    expect(encounter).toEqual({ player_id: leader, status: "waiting" });
    await crafting.settle(leader);
    expect((await fleet.overview(leader)).ships[1]).toMatchObject({ name: "Beta", cargo: 1 });
  });

  it("are repaired by the treasury, with or without a pilot", async () => {
    const { id, leader, members } = await crewWith(1);
    const [anna] = members as [string];
    await allow(id, ["ships_use"]);
    const shipId = await buy(leader);
    const before = await treasury(id);
    await sql`UPDATE crew_ships SET state = jsonb_set(state, '{hull}', '90')
      WHERE ship_id = ${shipId}`;
    const key = randomUUID();
    await Promise.all([fleet.repair(anna, shipId, key), fleet.repair(anna, shipId, key)]);
    expect(before - (await treasury(id))).toBe(cents(40));
    await fleet.takeControl(anna, shipId);
    await expect(fleet.repair(leader, shipId, randomUUID())).rejects.toMatchObject({
      code: "SHIP_CONTROLLED",
    });
    await sql`UPDATE player_states SET state = jsonb_set(state, '{ships,1,hull}', '95'),
      version = version + 1 WHERE player_id = ${anna}::uuid`;
    await fleet.repair(anna, shipId, randomUUID());
    expect((await own(anna))[1]).toMatchObject({ hull: 100 });
    expect(before - (await treasury(id))).toBe(cents(60));
  });

  it("are sold with their cargo when the crew is dissolved", async () => {
    const { id, name, leader, members } = await crewWith(1, 30_000);
    const [anna] = members as [string];
    await allow(id, ["ships_use"]);
    const [first] = [await buy(leader, "Erstes"), await buy(leader, "Zweites", "frigate")];
    await fleet.takeControl(anna, first);
    await storage.list(anna, await own(anna));
    await load(first, "resource.iron-ore", 5);
    await depart(anna, first);
    await crews.dissolve(leader, name);
    expect(await own(anna)).toHaveLength(1);
    const [settlement] = (await crews.overview(anna)).settlements;
    expect(BigInt(settlement!.shipsMinorUnits)).toBe(
      cents((shipPrices.scout + shipPrices.frigate) / 2),
    );
    expect(BigInt(settlement!.goodsMinorUnits)).toBeGreaterThan(0n);
    const paid = settlement!.payouts.reduce(
      (sum, entry) => sum + BigInt(entry.amountMinorUnits),
      0n,
    );
    expect(paid).toBe(
      cents(30_000 - (shipPrices.scout + shipPrices.frigate) / 2) +
        BigInt(settlement!.goodsMinorUnits),
    );
    expect(
      await sql`SELECT 1 FROM ship_trips
      WHERE ship_id = ${first} AND status IN ('running', 'paused')`,
    ).toHaveLength(0);
  });

  it("can be lent to a deputy for a while", async () => {
    const { leader, members } = await crewWith(1);
    const [anna] = members as [string];
    const shipId = await buy(leader);
    const planning = new CrewPlanningService(sql, crews, () => clock);
    const end = new Date(clock.getTime() + hour).toISOString();
    await planning.appointDeputy(leader, anna, ["ships_use"], end);
    await fleet.takeControl(anna, shipId);
    await fleet.settle();
    expect(await own(anna)).toHaveLength(2);
    clock = new Date(clock.getTime() + hour);
    await fleet.settle();
    expect(await own(anna)).toHaveLength(1);
  });

  it("takes a ship out of the fleet of its pilot when it returns in flight", async () => {
    const { leader } = await crewWith(0);
    const shipId = await buy(leader);
    const [first] = await own(leader);
    await fleet.takeControl(leader, shipId);
    const { id: fleetId } = await ships.createFleet(leader, "Verband");
    for (const id of [first!.id, shipId]) await travel.changeFleet(leader, fleetId, id, true);
    const { location } = (await travel.overview(leader)).ships[0]!;
    const [stop, target] = galaxy
      .previewSector(location.sector)
      .systems.filter((system) => system.id !== location.systemId);
    const route = {
      fleetId,
      stops: [{ sector: location.sector, systemId: stop!.id }],
      refuel: true,
    };
    const preview = await travel.preview(leader, "", location.sector, target!.id, route);
    await travel.start({
      playerId: leader,
      shipId: "",
      sector: location.sector,
      systemId: target!.id,
      ...route,
      speedFactor: 1,
      graphRevision: preview.graphRevision,
      idempotencyKey: randomUUID(),
    });
    clock = new Date(clock.getTime() + 1_000);
    await fleet.release(leader, shipId);
    clock = new Date(clock.getTime() + 24 * hour);
    await travel.settleArrivals();
    // The returned ship ends its journey at the next stop, the rest of the fleet goes on.
    const places = await sql<Array<{ ship_id: string; system: string }>>`SELECT ship_id,
      location->>'systemId' AS system FROM ship_positions
      WHERE ship_id = ANY(${[first!.id, shipId]}::text[])`;
    expect(places.find((place) => place.ship_id === shipId)!.system).toBe(stop!.id);
    expect(places.find((place) => place.ship_id === first!.id)!.system).toBe(target!.id);
  });

  it("are served over HTTP", async () => {
    const { leader } = await crewWith(0);
    const login = await fetch(baseUrl + "/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: leader + "@example.invalid", password }),
    });
    const { csrfToken } = (await login.json()) as { csrfToken: string };
    const cookie = login.headers.get("set-cookie")!.split(";")[0]!;
    const post = (action: string, body: object, token = csrfToken) =>
      fetch(baseUrl + "/api/crew/ships/" + action, {
        method: "POST",
        headers: { "content-type": "application/json", cookie, "x-csrf-token": token },
        body: JSON.stringify(body),
      });
    const [first] = await own(leader);
    const order = {
      deliveryShipId: first!.id,
      shipClass: "scout",
      name: "Gemeinsam",
      idempotencyKey: randomUUID(),
    };
    expect((await post("buy", order, "wrong")).status).toBe(403);
    expect((await post("buy", { ...order, shipClass: "titan" })).status).toBe(400);
    expect((await post("buy", order)).status).toBe(200);
    expect((await fetch(baseUrl + "/api/crew/ships")).status).toBe(401);
    const read = async () =>
      (await (await fetch(baseUrl + "/api/crew/ships", { headers: { cookie } })).json()) as {
        ships: Array<{ id: string; pilot: object | null }>;
      };
    const shipId = (await read()).ships[0]!.id;
    expect((await post("take", { shipId })).status).toBe(200);
    expect((await read()).ships[0]!.pilot).toMatchObject({ id: leader });
    expect((await post("release", { shipId })).status).toBe(200);
    expect((await post("sell", { shipId, idempotencyKey: randomUUID() })).status).toBe(200);
    expect((await read()).ships).toEqual([]);
  });
});
