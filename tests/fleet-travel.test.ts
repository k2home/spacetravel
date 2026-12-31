import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import postgres, { type Sql } from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { hashPassword } from "../src/server/accounts/crypto.js";
import { createApplication } from "../src/server/app.js";
import { CombatService } from "../src/server/combat/service.js";
import { combatConfig } from "../src/server/combat/rules.js";
import type { MoneyService } from "../src/server/economy/service.js";
import type { InventoryService } from "../src/server/inventory/service.js";
import type { PlayerStorageService } from "../src/server/inventory/storage.js";
import type { TradeService } from "../src/server/market/trade.js";
import {
  fuelPrice,
  payFuel,
  planJourney,
  planLeg,
  suggestStops,
} from "../src/server/navigation/journey.js";
import {
  distanceBetween,
  toLocation,
  travelConfig,
  TravelService,
  type RouteOptions,
  type SystemLocation,
} from "../src/server/navigation/travel.js";
import { runMigrations } from "../src/server/persistence/migrate.js";
import type { PersonalShipService } from "../src/server/ships/service.js";
import type { GalaxyWorldService } from "../src/server/world/service.js";

const at = (x: number, systemId = "sys" + x): SystemLocation => ({
  systemId,
  name: systemId,
  generatorVersion: 1,
  sector: { x: 0, y: 0, z: 0 },
  localX: x * travelConfig.unitsPerLightUnit,
  localY: 0,
  localZ: 0,
});
const craft = (id: string, fuel: number, baseSpeed = 100, fuelEfficiency = 1) => ({
  id,
  fuel,
  maxFuel: 100,
  profile: {
    baseSpeed,
    fuelPerDistance: 1,
    fuelEfficiency,
    maxSpeedFactor: 1.5,
    engineDamage: 0,
    navigationLevel: 0,
  },
});

describe("journeys of several ships", () => {
  it("follows the slowest ship and shares fuel only when allowed", () => {
    const [slow, fast] = [craft("slow", 100), craft("fast", 20, 200)];
    const leg = planLeg([slow, fast], at(0), at(50), 1.5);
    expect(leg.durationSeconds).toBe(planLeg([slow], at(0), at(50), 1.5).durationSeconds);
    // The fast ship flies below its normal speed and pays no surcharge.
    expect(leg.fuel.get("fast")).toBe(50);
    expect(leg.fuel.get("slow")).toBeGreaterThan(50);
    const needed = new Map([
      ["slow", 50],
      ["fast", 50],
    ]);
    expect(payFuel([slow, fast], needed, false)).toBeNull();
    expect(payFuel([slow, fast], needed, true)).toEqual(
      new Map([
        ["slow", 80],
        ["fast", 20],
      ]),
    );
    expect(payFuel([craft("slow", 79), fast], needed, true)).toBeNull();
  });

  it("refuels at stops only when ordered and suggests stops for distant places", () => {
    const options = { speedFactor: 1, refuel: false, shareFuel: false };
    const stops = [at(90), at(180)];
    const inhabited = () => true;
    const plan = (refuel: boolean) =>
      planJourney([craft("a", 100)], at(0), stops, { ...options, refuel }, inhabited);
    expect(plan(false).affordable).toBe(false);
    expect(plan(true)).toMatchObject({ affordable: true });
    // Only the stop on the way costs fuel money, the destination does not.
    expect(plan(true).fuelCost.get("a")).toBe(fuelPrice(plan(true).legs[0]!.fuel.get("a")!));
    expect(plan(false).fuelCost.get("a")).toBe(0);
    const near = () => [10, 40, 80, 95, 99, 170].map((x) => at(x));
    const suggest = (fuel: number, target: number) =>
      suggestStops([craft("a", fuel)], at(0), [at(target)], false, inhabited, near)?.map(
        (stop) => stop.localX / travelConfig.unitsPerLightUnit,
      );
    expect(suggest(100, 180)).toEqual([95, 180]);
    expect(suggest(50, 180)).toEqual([40, 99, 180]);
    expect(suggest(5, 180)).toBeUndefined();
    expect(suggest(100, 400)).toBeUndefined();
  });
});

const databaseUrl = process.env.DATABASE_URL;
const sector = { x: 0, y: 0, z: 0 };

describe.skipIf(!databaseUrl)("fleet journeys and stops", () => {
  const databaseName = "fleets_" + randomUUID().replaceAll("-", "");
  const admin = databaseUrl ? postgres(databaseUrl, { max: 1, onnotice: () => undefined }) : null;
  let app: ReturnType<typeof createApplication>;
  let baseUrl = "";
  let sql: Sql;
  let galaxy: GalaxyWorldService;
  let ships: PersonalShipService;
  let travel: TravelService;
  let combat: CombatService;
  // Journeys of this suite lie in the future of the real clock, so the server's sweep ignores them.
  let clock = new Date(Date.now() + 86_400_000);
  /** 1 prevents attacks, 0 provokes them. */
  let chance = 1;

  const wait = (milliseconds: number) => {
    clock = new Date(clock.getTime() + milliseconds);
  };
  const views = async (playerId: string) => (await travel.overview(playerId)).ships;
  const feed = async (playerId: string) =>
    (await galaxy.getNotificationFeed(playerId, 20)).notifications;
  /** Systems of the home sector, the nearest first. */
  async function nearby(playerId: string) {
    const { location } = (await views(playerId))[0]!;
    return galaxy
      .previewSector(sector)
      .systems.filter((system) => system.id !== location.systemId && system.npcPresence)
      .map((system) => ({ id: system.id, location: toLocation(sector, system) }))
      .sort(
        (left, right) =>
          distanceBetween(location, left.location) - distanceBetween(location, right.location),
      );
  }
  async function fleetOf(playerId: string, count: number) {
    const ids = [(await ships.overview(playerId)).ships[0]!.id];
    for (let index = 1; index < count; index += 1) {
      ids.push((await ships.create(playerId, "frigate", "Schiff " + index)).id);
    }
    const { id } = await ships.createFleet(playerId, "Alpha");
    for (const shipId of ids) await travel.changeFleet(playerId, id, shipId, true);
    return { id, ids };
  }
  async function go(
    playerId: string,
    target: { shipId?: string; fleetId?: string },
    route: string[],
    extra: { speedFactor?: number; refuel?: boolean } = {},
  ) {
    const systemId = route.at(-1)!;
    const options: RouteOptions = {
      fleetId: target.fleetId,
      refuel: extra.refuel,
      stops: route.slice(0, -1).map((id) => ({ sector, systemId: id })),
    };
    const shipId = target.shipId ?? "";
    const preview = await travel.preview(playerId, shipId, sector, systemId, options);
    const order = {
      playerId,
      shipId,
      sector,
      systemId,
      ...options,
      speedFactor: extra.speedFactor ?? 1,
      graphRevision: preview.graphRevision,
      idempotencyKey: randomUUID(),
    };
    return { preview, order, result: await travel.start(order) };
  }
  const setFuel = (playerId: string, index: number, fuel: number) =>
    sql`UPDATE player_states SET version = version + 1,
      state = jsonb_set(state, ${["ships", String(index), "fuel"]}::text[], ${String(fuel)}::text::jsonb)
      WHERE player_id = ${playerId}`;

  beforeAll(async () => {
    if (!databaseUrl || !admin) throw new Error("DATABASE_URL is required");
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
      random: () => 1,
    });
    await app.listen();
    baseUrl = "http://127.0.0.1:" + (app.server.address() as AddressInfo).port;
    sql = app.modules.resolve<Sql>("persistence.client");
    galaxy = app.modules.resolve<GalaxyWorldService>("world.galaxy");
    ships = app.modules.resolve<PersonalShipService>("ships.personal");
    const trade = app.modules.resolve<TradeService>("market.trade");
    travel = new TravelService(
      sql,
      galaxy,
      ships,
      () => clock,
      () => chance,
    );
    combat = new CombatService(
      sql,
      ships,
      app.modules.resolve<PlayerStorageService>("inventory.storage"),
      app.modules.resolve<InventoryService>("inventory.service"),
      {
        overview: async (playerId: string) => {
          await travel.settleArrivals(playerId);
          return trade.overview(playerId);
        },
      } as TradeService,
      app.modules.resolve<MoneyService>("money.service"),
      () => 0.5,
      () => clock,
    );
  });
  beforeEach(() => {
    chance = 1;
  });
  afterAll(async () => {
    await app?.close();
    await admin?.unsafe("DROP DATABASE IF EXISTS " + databaseName + " WITH (FORCE)");
    await admin?.end({ timeout: 5 });
  });

  it("travels over several stops, also when all of them are due after a downtime", async () => {
    const playerId = randomUUID();
    const [first, second, third] = await nearby(playerId);
    const shipId = (await views(playerId))[0]!.shipId;
    const route = [first!.id, second!.id, third!.id];
    const { preview, order } = await go(playerId, { shipId }, route);
    expect(preview.options[0]!.legs).toHaveLength(3);
    const [ship] = await views(playerId);
    expect(ship!.trip).toMatchObject({
      destination: { systemId: first!.id },
      stops: [{ systemId: second!.id }, { systemId: third!.id }],
    });
    expect(Date.parse(ship!.trip!.finalArrivesAt) - clock.getTime()).toBe(
      preview.options[0]!.durationSeconds * 1_000,
    );
    expect((await travel.start(order)).replayed).toBe(true);

    // The second section starts exactly when the first one ends.
    clock = new Date(ship!.trip!.arrivesAt);
    wait(1_000);
    await Promise.all([travel.settleArrivals(), travel.settleArrivals(playerId)]);
    const [onward] = await views(playerId);
    expect(onward).toMatchObject({ location: { systemId: first!.id } });
    expect(onward!.trip).toMatchObject({
      origin: { systemId: first!.id },
      startedAt: ship!.trip!.arrivesAt,
      stops: [{ systemId: third!.id }],
    });
    expect(await feed(playerId)).toHaveLength(0);

    wait(30 * 86_400_000);
    await travel.settleArrivals();
    const done = await travel.overview(playerId);
    expect(done.ships[0]).toMatchObject({ trip: null, location: { systemId: third!.id } });
    expect(done.ships[0]!.fuel).toBeCloseTo(100 - preview.options[0]!.fuelRequired, 1);
    expect(done.log).toHaveLength(3);
    expect(await feed(playerId)).toMatchObject([
      {
        type: "trip.completed",
        systemId: third!.id,
        occurredAt: ship!.trip!.finalArrivesAt,
      },
    ]);
  });

  it("changes stops in flight and rejects invalid routes", async () => {
    const playerId = randomUUID();
    const [first, second, third] = await nearby(playerId);
    const shipId = (await views(playerId))[0]!.shipId;
    await go(playerId, { shipId }, [first!.id, second!.id]);
    wait(1_000);
    await go(playerId, { shipId }, [third!.id, second!.id]);
    const { ships: after, log } = await travel.overview(playerId);
    expect(after[0]!.trip).toMatchObject({
      destination: { systemId: third!.id },
      stops: [{ systemId: second!.id }],
    });
    expect(log).toMatchObject([{ status: "cancelled", stops: [] }]);
    await expect(go(playerId, { shipId }, [first!.id, first!.id])).rejects.toMatchObject({
      code: "VALIDATION_FAILED",
    });
    await expect(
      go(
        playerId,
        { shipId },
        Array.from({ length: 21 }, (_, index) => (index % 2 ? first!.id : second!.id)),
      ),
    ).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  });

  it("refuels on the way when ordered and ends at a stop without enough fuel", async () => {
    const playerId = randomUUID();
    const [near, , , , , , , , , far] = await nearby(playerId);
    const shipId = (await views(playerId))[0]!.shipId;
    const route = [near!.id, far!.id];
    const { preview } = await go(playerId, { shipId }, route);
    const [first, second] = preview.options[0]!.legs;
    const share = first!.distance / (first!.distance + second!.distance);
    const needed = preview.options[0]!.fuelRequired;
    // Lose fuel while travelling: the ship stops at the first stop and tells its owner.
    await setFuel(playerId, 0, needed * (1 - share) * 0.5);
    wait(30 * 86_400_000);
    expect((await views(playerId))[0]).toMatchObject({
      trip: null,
      location: { systemId: near!.id },
    });
    expect(await feed(playerId)).toMatchObject([{ type: "trip.halted", systemId: near!.id }]);

    // From here the same trick works, because the ship refuels at each stop.
    const other = randomUUID();
    const own = (await views(other))[0]!.shipId;
    await setFuel(other, 0, needed * share * 1.05);
    await expect(go(other, { shipId: own }, route)).rejects.toMatchObject({
      code: "INSUFFICIENT_FUEL",
    });
    await go(other, { shipId: own }, route, { refuel: true });
    wait(30 * 86_400_000);
    const [arrived] = await views(other);
    expect(arrived!.location.systemId).toBe(far!.id);
    expect(arrived!.fuel).toBeGreaterThan(needed * share);
  });

  it("suggests refuelling stops for a destination beyond the range", async () => {
    const playerId = randomUUID();
    const shipId = (await views(playerId))[0]!.shipId;
    const distant = { x: 6, y: 1, z: 0 };
    const target = galaxy.previewSector(distant).systems[0]!;
    const preview = await travel.preview(playerId, shipId, distant, target.id);
    expect(preview.options.some((option) => option.affordable)).toBe(false);
    const suggestion = preview.suggestion!;
    expect(suggestion.length).toBeGreaterThan(2);
    expect(suggestion.at(-1)!.systemId).toBe(target.id);
    const stops = suggestion
      .slice(0, -1)
      .map((stop) => ({ sector: stop.sector, systemId: stop.systemId }));
    const accepted = await travel.preview(playerId, shipId, distant, target.id, {
      stops,
      refuel: true,
    });
    expect(accepted.options[0]!.affordable).toBe(true);
    expect(accepted.suggestion).toBeNull();
  });

  it("moves a fleet together, shares fuel and replays the command", async () => {
    const playerId = randomUUID();
    const fleet = await fleetOf(playerId, 3);
    const [first, second] = await nearby(playerId);
    await setFuel(playerId, 1, 0);
    await ships.setFleetRules(playerId, fleet.id, {
      speedFactor: 1.25,
      refuel: true,
      shareFuel: false,
    });
    expect((await travel.overview(playerId)).fleets).toMatchObject([
      { name: "Alpha", rules: { speedFactor: 1.25, refuel: true, shareFuel: false } },
    ]);
    await expect(go(playerId, { fleetId: fleet.id }, [first!.id])).rejects.toMatchObject({
      code: "INSUFFICIENT_FUEL",
    });
    await ships.setFleetRules(playerId, fleet.id, {
      speedFactor: 1,
      refuel: false,
      shareFuel: true,
    });
    const { order, preview } = await go(playerId, { fleetId: fleet.id }, [first!.id, second!.id]);
    expect(preview.options[0]!.ships).toHaveLength(3);
    expect((await travel.start(order)).replayed).toBe(true);
    const flying = await views(playerId);
    expect(new Set(flying.map((ship) => ship.trip!.arrivesAt)).size).toBe(1);
    expect(new Set(flying.map((ship) => ship.trip!.convoyId)).size).toBe(1);
    expect(flying[1]).toMatchObject({ fuel: 0, trip: { fuelUsed: 0 } });

    // Turning the whole fleet returns the fuel to the ships that paid for it.
    wait((Date.parse(flying[0]!.trip!.arrivesAt) - clock.getTime()) / 2);
    await go(playerId, { fleetId: fleet.id }, [flying[0]!.location.systemId]);
    const turned = await views(playerId);
    expect(new Set(turned.map((ship) => ship.trip!.origin.systemId)).size).toBe(1);
    wait(30 * 86_400_000);
    await travel.settleArrivals();
    expect((await views(playerId)).every((ship) => ship.trip === null)).toBe(true);
    expect(await feed(playerId)).toMatchObject([{ type: "trip.completed", shipName: "Alpha" }]);
  });

  it("lets ships leave in flight and refuses to move a scattered fleet", async () => {
    const playerId = randomUUID();
    const fleet = await fleetOf(playerId, 3);
    const [first, second] = await nearby(playerId);
    await go(playerId, { fleetId: fleet.id }, [first!.id, second!.id]);
    wait(1_000);
    await go(playerId, { shipId: fleet.ids[1]! }, [second!.id]);
    await expect(go(playerId, { fleetId: fleet.id }, [second!.id])).rejects.toMatchObject({
      code: "FLEET_SCATTERED",
    });
    // Removing a ship keeps its course, but it is no longer part of the convoy.
    const before = (await views(playerId))[2]!.trip!;
    await travel.changeFleet(playerId, fleet.id, fleet.ids[2]!, false);
    const after = (await views(playerId))[2]!.trip!;
    expect(before.convoyId).not.toBeNull();
    expect(after).toMatchObject({ id: before.id, convoyId: null, stops: before.stops });
    expect(await feed(playerId)).toMatchObject([
      { type: "fleet.deviation", fleetName: "Alpha", shipName: "Schiff 2" },
      { type: "fleet.deviation", fleetName: "Alpha", shipName: "Schiff 1" },
    ]);
    wait(30 * 86_400_000);
    expect((await views(playerId)).map((ship) => ship.location.systemId)).toEqual([
      second!.id,
      second!.id,
      second!.id,
    ]);
  });

  /** A fleet of two ships that pirates have just stopped. */
  async function attackedFleet() {
    const playerId = randomUUID();
    const fleet = await fleetOf(playerId, 2);
    chance = 0;
    for (const target of (await nearby(playerId)).slice(5)) {
      const { risk } = await travel.preview(playerId, fleet.ids[0]!, sector, target.id);
      if (risk.attackChance === 0) continue;
      await go(playerId, { fleetId: fleet.id }, [target.id]);
      break;
    }
    const { trip } = (await views(playerId))[0]!;
    const duration = Date.parse(trip!.arrivesAt) - clock.getTime();
    wait(duration * combatConfig.attackFrom + 1_000);
    const [encounter] = (await combat.overview(playerId)).encounters;
    return { playerId, fleet, encounter: encounter!, duration };
  }

  it("stops all ships for an attack and continues with all of them", async () => {
    const { playerId, fleet, encounter, duration } = await attackedFleet();
    expect((await views(playerId)).map((ship) => ship.trip!.status)).toEqual(["paused", "paused"]);
    // The strongest ship leads the fleet and meets the pirates.
    expect(encounter).toMatchObject({ status: "waiting", shipName: "Schiff 1" });
    expect(await feed(playerId)).toMatchObject([{ type: "encounter.started", shipName: "Alpha" }]);
    await expect(
      travel.changeFleet(playerId, fleet.id, fleet.ids[0]!, false),
    ).rejects.toMatchObject({ code: "SHIP_UNDER_ATTACK" });
    wait(duration * 2);
    await combat.act({
      playerId,
      encounterId: encounter.id,
      round: 0,
      action: "auto",
      target: "hull",
    });
    const running = await views(playerId);
    expect(running.map((ship) => ship.trip!.status)).toEqual(["running", "running"]);
    expect(running[0]!.trip!.arrivesAt).toBe(running[1]!.trip!.arrivesAt);
    wait(duration * 5);
    expect((await views(playerId)).every((ship) => ship.trip === null)).toBe(true);
  });

  it("halts the fleet when a ship is lost and continues on command", async () => {
    const { playerId, fleet, encounter, duration } = await attackedFleet();
    await sql`UPDATE player_states SET version = version + 1,
      state = jsonb_set(jsonb_set(jsonb_set(state, '{ships,1,hull}', '1'),
        '{ships,1,maxShield}', '1'), '{ships,1,shield}', '1')
      WHERE player_id = ${playerId}`;
    let round = 0;
    let status = "waiting";
    while (status === "waiting" && round < 20) {
      await combat.act({
        playerId,
        encounterId: encounter.id,
        round,
        action: "attack",
        target: "hull",
      });
      ({ round, status } = (await combat.overview(playerId)).encounters[0]!);
    }
    expect(status).toBe("defeated");
    const [left, lost] = await views(playerId);
    expect(lost!.trip).toBeNull();
    expect(left!.trip).toMatchObject({ status: "paused", halted: true });
    expect((await feed(playerId))[0]).toMatchObject({
      type: "fleet.halted",
      fleetName: "Alpha",
      shipName: "Schiff 1",
    });
    expect((await travel.activities(playerId)).get(fleet.ids[0]!)?.label).toBe("Angehalten");
    wait(duration * 3);
    expect((await views(playerId))[0]!.trip).toMatchObject({ halted: true });
    // A halted ship accepts a new course as well as the command to continue.
    const back = await travel.preview(playerId, fleet.ids[0]!, sector, lost!.location.systemId);
    expect(back.options[0]!.affordable).toBe(true);
    await travel.resume(randomUUID(), fleet.ids[0]!).catch(() => undefined);
    expect((await views(playerId))[0]!.trip).toMatchObject({ halted: true });
    await travel.resume(playerId, fleet.ids[0]!);
    expect((await views(playerId))[0]!.trip).toMatchObject({ status: "running", halted: false });
    wait(duration);
    expect((await views(playerId))[0]!.trip).toBeNull();
  });

  it("offers routes, fleet rules and fleet commands over HTTP", async () => {
    const id = randomUUID();
    const email = id + "@example.invalid";
    const password = "Fleet-Travel-Password-2026!";
    await sql`INSERT INTO accounts (id, email, player_name, password_hash, status, email_verified_at)
      VALUES (${id}::uuid, ${email}, ${"Flt" + id.slice(0, 12)}, ${await hashPassword(password)},
        'active', now())`;
    await sql`INSERT INTO account_roles (account_id, role) VALUES (${id}::uuid, 'player')`;
    const login = await fetch(baseUrl + "/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    const { csrfToken } = (await login.json()) as { csrfToken: string };
    const headers = {
      "content-type": "application/json",
      cookie: login.headers.get("set-cookie")!.split(";")[0]!,
      "x-csrf-token": csrfToken,
    };
    const send = (method: string, path: string, body: unknown) =>
      fetch(baseUrl + path, { method, headers, body: JSON.stringify(body) });
    const fleet = await fleetOf(id, 2);
    const [first, second] = await nearby(id);
    const rules = { fleetId: fleet.id, speedFactor: 1.5, refuel: true, shareFuel: true };
    expect((await send("PUT", "/api/fleets/rules", { ...rules, speedFactor: 3 })).status).toBe(400);
    expect((await send("PUT", "/api/fleets/rules", rules)).status).toBe(200);
    const query = new URLSearchParams({
      fleetId: fleet.id,
      x: "0",
      y: "0",
      z: "0",
      systemId: second!.id,
      stop: "0,0,0," + first!.id,
      refuel: "true",
    });
    const preview = await fetch(baseUrl + "/api/navigation/preview?" + query.toString(), {
      headers,
    });
    expect(preview.status).toBe(200);
    const { graphRevision } = (await preview.json()) as { graphRevision: string };
    const body = {
      fleetId: fleet.id,
      ...sector,
      systemId: second!.id,
      stops: [{ ...sector, systemId: first!.id }],
      refuel: true,
      speedFactor: 1,
      graphRevision,
      idempotencyKey: randomUUID(),
    };
    expect((await send("POST", "/api/navigation/start", { ...body, stops: "x" })).status).toBe(400);
    expect((await send("POST", "/api/navigation/start", body)).status).toBe(201);
    expect((await send("POST", "/api/navigation/start", body)).status).toBe(200);
    expect((await send("POST", "/api/navigation/resume", { shipId: fleet.ids[0] })).status).toBe(
      200,
    );
  });
});
