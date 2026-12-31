import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import postgres, { type Sql } from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  formatDuration,
  groupShips,
  mapPoint,
  tripProgress,
  type TravelState,
} from "../src/client/views/travelModel.js";
import { hashPassword } from "../src/server/accounts/crypto.js";
import { createApplication } from "../src/server/app.js";
import type { InventoryService } from "../src/server/inventory/service.js";
import type { PlayerStorageView } from "../src/server/inventory/storage.js";
import {
  distanceBetween,
  emergencyPrice,
  positionOnRoute,
  shipProfile,
  toLocation,
  travelConfig,
  TravelService,
  type SystemLocation,
} from "../src/server/navigation/travel.js";
import { runMigrations } from "../src/server/persistence/migrate.js";
import type { PersonalShipService } from "../src/server/ships/service.js";
import type { ShipyardService } from "../src/server/ships/shipyard.js";
import { planJourney } from "../src/server/navigation/journey.js";
import { spaceOf } from "../src/server/navigation/space.js";
import type { GalaxyWorldService } from "../src/server/world/service.js";

const location = (x: number, localX: number): SystemLocation => ({
  systemId: "sys",
  name: "Test",
  generatorVersion: 1,
  sector: { x, y: 0, z: 0 },
  localX,
  localY: 0,
  localZ: 0,
});

describe("travel calculations", () => {
  it("measures distances across sector borders", () => {
    expect(distanceBetween(location(0, 119_000), location(1, -119_000))).toBeCloseTo(2);
    expect(distanceBetween(location(0, 0), location(-2, 0))).toBeCloseTo(480);
  });

  it("knows calm space, nebulas and currents, and charges heavy ships more for haste", () => {
    const sectors = Array.from({ length: 400 }, (_, x) => ({ x: x + 1, y: 0, z: 0 }));
    expect(spaceOf(travelConfig.homeSector)).toBe("clear");
    const count = (kind: string) => sectors.filter((entry) => spaceOf(entry) === kind).length;
    expect(count("nebula")).toBeGreaterThan(count("current"));
    expect(count("current")).toBeGreaterThan(0);
    expect(count("clear")).toBeGreaterThan(200);

    const ship = {
      fuelPerDistance: 1,
      maxSpeedFactor: 2,
      engineDamage: 0,
      baseSpeed: 5,
      fuelEfficiency: 1,
      mass: 1,
      cargoLoad: 0,
      navigationLevel: 0,
    };
    const plan = (kind: string, speedFactor = 1, strain = 1) => {
      const at = sectors.find((entry) => spaceOf(entry) === kind)!.x;
      return planJourney(
        [{ id: "s", fuel: 100, maxFuel: 100, profile: { ...ship, strain } }],
        location(at, 0),
        [location(at, 5)],
        { speedFactor, refuel: false, shareFuel: false },
        () => false,
      );
    };
    const [calm, slow, quick] = ["clear", "nebula", "current"].map(
      (kind) => plan(kind).legs[0]!.durationSeconds,
    );
    expect(slow).toBeGreaterThan(calm!);
    expect(quick).toBeLessThan(calm!);
    const fuel = (speedFactor: number, strain: number) =>
      plan("clear", speedFactor, strain).fuel.get("s")!;
    expect(fuel(1, 2)).toBe(fuel(1, 1));
    expect(fuel(1.5, 2)).toBeGreaterThan(fuel(1.5, 1));
  });

  it("locates a travelling ship across sector borders", () => {
    const from = location(0, 100_000);
    const to = location(1, -100_000);
    const middle = positionOnRoute("id", from, to, 0.75);
    expect(middle).toMatchObject({ systemId: "trip:id", sector: { x: 1, y: 0, z: 0 } });
    expect(distanceBetween(from, middle)).toBeCloseTo(30);
    expect(distanceBetween(middle, to)).toBeCloseTo(10);
  });

  it("shows ships that travel together as one entry with the leader first", () => {
    const ship = (shipId: string, convoyId: string | null) => ({
      shipId,
      trip: convoyId ? { convoyId, fleetId: "fleet" } : null,
    });
    const travel = {
      ships: [ship("a", "convoy"), ship("b", null), ship("c", "convoy"), ship("d", null)],
      fleets: [{ id: "fleet", leaderShipId: "c", shipIds: ["a", "c", "d"] }],
    } as unknown as TravelState;
    expect(groupShips(travel).map((group) => group.ships.map((entry) => entry.shipId))).toEqual([
      ["c", "a"],
      ["b"],
      ["d"],
    ]);
  });

  it("keeps progress in range and joins neighbouring sectors on the map", () => {
    const trip = {
      id: "trip",
      shipId: "ship",
      origin: location(0, 0),
      destination: location(1, 0),
      distance: 1,
      fuelUsed: 1,
      status: "running" as const,
      startedAt: "2026-01-01T00:00:00.000Z",
      arrivesAt: "2026-01-01T00:10:00.000Z",
      finishedAt: null,
    };
    const start = Date.parse(trip.startedAt);
    expect([-1, 5, 11].map((minutes) => tripProgress(trip, start + minutes * 60_000))).toEqual([
      0, 0.5, 1,
    ]);
    expect(formatDuration(3_725)).toBe("1 h 2 min");
    expect(formatDuration(61)).toBe("1 min 1 s");
    expect(mapPoint(location(0, 120_000), { x: 0, y: 0 })).toEqual(
      mapPoint(location(1, -120_000), { x: 0, y: 0 }),
    );
  });
});

const databaseUrl = process.env.DATABASE_URL;
const integration = databaseUrl ? describe : describe.skip;
const password = "Travel-Api-Password-2026!";
const sector = { x: 0, y: 0, z: 0 };

integration("travel between systems", () => {
  // The account tests require a database without accounts, so this suite uses its own.
  const databaseName = "travel_" + randomUUID().replaceAll("-", "");
  const admin = databaseUrl ? postgres(databaseUrl, { max: 1, onnotice: () => undefined }) : null;
  let app: ReturnType<typeof createApplication>;
  let baseUrl = "";
  let sql: Sql;
  let galaxy: GalaxyWorldService;
  let ships: PersonalShipService;
  let clock = new Date();
  let travel: TravelService;

  /** An account without a session, which spares the login limit. */
  async function createAccount() {
    const id = randomUUID();
    const email = "travel-" + id + "@example.invalid";
    await sql`INSERT INTO accounts
      (id, email, player_name, password_hash, status, email_verified_at)
      VALUES (${id}::uuid, ${email}, ${"Trv" + id.slice(0, 12)}, ${await hashPassword(password)},
        'active', now())`;
    await sql`INSERT INTO account_roles (account_id, role) VALUES (${id}::uuid, 'player')`;
    return { id, email };
  }

  async function createPlayer() {
    const { id, email } = await createAccount();
    const login = await fetch(baseUrl + "/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    expect(login.status).toBe(200);
    const { csrfToken } = (await login.json()) as { csrfToken: string };
    return {
      id,
      headers: {
        "content-type": "application/json",
        cookie: login.headers.get("set-cookie")!.split(";")[0]!,
        "x-csrf-token": csrfToken,
      } as Record<string, string>,
    };
  }

  const post = (headers: Record<string, string>, path: string, body: unknown) =>
    fetch(baseUrl + path, { method: "POST", headers, body: JSON.stringify(body) });

  /** Systems of the home sector sorted by distance from the ship. */
  async function destinations(playerId: string) {
    const ship = (await travel.overview(playerId)).ships[0]!;
    const systems = galaxy
      .previewSector(sector)
      .systems.map((system) => ({
        system,
        distance: distanceBetween(ship.location, {
          ...ship.location,
          sector,
          localX: system.localX,
          localY: system.localY,
          localZ: system.localZ,
        }),
      }))
      .filter((entry) => entry.system.id !== ship.location.systemId)
      .sort((left, right) => left.distance - right.distance)
      .map((entry) => entry.system);
    return { ship, systems };
  }

  async function order(playerId: string, shipId: string, systemId: string, speedFactor = 1) {
    const preview = await travel.preview(playerId, shipId, sector, systemId);
    return {
      playerId,
      shipId,
      sector,
      systemId,
      speedFactor,
      graphRevision: preview.graphRevision,
      idempotencyKey: randomUUID(),
    };
  }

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
    travel = new TravelService(
      sql,
      galaxy,
      ships,
      () => clock,
      () => 1,
    );
  });

  afterAll(async () => {
    await app?.close();
    await admin?.unsafe("DROP DATABASE IF EXISTS " + databaseName + " WITH (FORCE)");
    await admin?.end({ timeout: 5 });
  });

  it("offers faster options for disproportionately more fuel", async () => {
    const { id } = await createPlayer();
    const { ship, systems } = await destinations(id);
    const { options } = await travel.preview(id, ship.shipId, sector, systems[0]!.id);
    expect(options.map((option) => option.speedFactor)).toEqual([...travelConfig.speedFactors]);
    const [slow, middle, fast] = options;
    expect(slow!.durationSeconds).toBeGreaterThan(middle!.durationSeconds);
    expect(middle!.durationSeconds).toBeGreaterThan(fast!.durationSeconds);
    expect(fast!.fuelRequired - middle!.fuelRequired).toBeGreaterThan(
      middle!.fuelRequired - slow!.fuelRequired,
    );
  });

  it("knows exact risks and safer routes only with a computer", async () => {
    const { id } = await createPlayer();
    const { ship, systems } = await destinations(id);
    const fit = (module: string) =>
      sql`UPDATE player_states SET state = jsonb_set(state, '{ships,0,modules,computer}',
        ${JSON.stringify(module)}::text::jsonb) WHERE player_id = ${id}`;
    const rough = await travel.preview(id, ship.shipId, sector, systems.at(-1)!.id);
    expect(rough.navigationLevel).toBe(0);
    expect(rough.risk.attackChance).toBe(Number(rough.risk.attackChance.toFixed(1)));
    expect(rough.safer).toBeNull();
    expect(rough.options[0]!.legs[0]!.attackChance).toBeUndefined();

    // A full hold slows the ship down.
    const own = (await ships.overview(id)).ships[0]!;
    expect(shipProfile(own, 1).baseSpeed).toBeCloseTo(
      shipProfile(own).baseSpeed / (1 + travelConfig.loadPenalty),
    );

    await fit("navigation-computer");
    let found = 0;
    for (const system of systems) {
      const preview = await travel.preview(id, ship.shipId, sector, system.id);
      if (!preview.safer) continue;
      found += 1;
      expect(preview.safer.stops.at(-1)!.systemId).toBe(system.id);
      expect(preview.safer.attackChance).toBeLessThanOrEqual(preview.risk.attackChance * 0.8);
      expect(preview.safer.durationSeconds).toBeGreaterThanOrEqual(
        preview.options[0]!.durationSeconds,
      );
    }
    expect(found).toBeGreaterThan(0);

    await fit("expedition-computer");
    const exact = await travel.preview(id, ship.shipId, sector, systems.at(-1)!.id);
    expect(exact.options[0]!.legs[0]!).toMatchObject({
      danger: exact.risk.danger,
      attackChance: exact.risk.attackChance,
    });
    expect(exact.options[0]!.legs[0]!.eventChance).toBeGreaterThan(0);

    // Emergency fuel exists only where no supply station is.
    const shipyard = app.modules.resolve<ShipyardService>("ships.shipyard");
    await expect(shipyard.callForFuel(id, ship.shipId, randomUUID())).rejects.toMatchObject({
      code: "SUPPLY_AVAILABLE",
    });
    const wild = Array.from({ length: 200 }, (_, index) => ({
      x: (index % 20) - 10,
      y: Math.floor(index / 20) - 5,
      z: 0,
    }))
      .flatMap((place) =>
        galaxy
          .previewSector(place)
          .systems.filter((system) => !system.npcPresence)
          .map((system) => ({ place, system })),
      )
      .at(0)!;
    await sql`UPDATE ship_positions SET location = ${JSON.stringify(toLocation(wild.place, wild.system))}::text::jsonb
      WHERE ship_id = ${ship.shipId}`;
    await sql`UPDATE player_states SET state = jsonb_set(state, '{ships,0,fuel}', '30')
      WHERE player_id = ${id}`;
    const stranded = (await travel.overview(id)).ships[0]!;
    expect(stranded.emergencyCredits).toBe(emergencyPrice(30, 100));
    const balance = async () => Number((await shipyard.overview(id)).balanceMinorUnits);
    const before = await balance();
    const key = randomUUID();
    await shipyard.callForFuel(id, ship.shipId, key);
    await shipyard.callForFuel(id, ship.shipId, key);
    expect((await travel.overview(id)).ships[0]).toMatchObject({
      fuel: 100,
      emergencyCredits: null,
    });
    expect(before - (await balance())).toBe(stranded.emergencyCredits! * 100);
  });

  it("shows ships of others only where the player has a docked ship", async () => {
    const [viewer, other] = [await createAccount(), await createAccount()];
    const { ship, systems } = await destinations(viewer.id);
    await travel.overview(other.id);
    const seen = async () =>
      (await travel.nearby(viewer.id)).systems.flatMap((system) =>
        system.ships.filter((entry) => entry.owner === "Trv" + other.id.slice(0, 12)),
      );
    expect(await seen()).toMatchObject([{ name: "Pioneer", class: "scout" }]);
    const command = await order(viewer.id, ship.shipId, systems[0]!.id);
    await travel.start(command);
    expect(await travel.nearby(viewer.id)).toEqual({ systems: [] });
    clock = new Date(Date.parse((await travel.overview(viewer.id)).ships[0]!.trip!.arrivesAt));
    expect(await seen()).toEqual([]);
  });

  it("starts once, deducts fuel once and arrives while the player is away", async () => {
    const { id } = await createPlayer();
    const { ship, systems } = await destinations(id);
    const input = await order(id, ship.shipId, systems[0]!.id);
    const [left, right] = await Promise.all([travel.start(input), travel.start(input)]);
    expect(left.trip.id).toBe(right.trip.id);
    expect([left.replayed, right.replayed].sort()).toEqual([false, true]);

    const running = (await travel.overview(id)).ships[0]!;
    expect(running.fuel).toBeCloseTo(100 - left.trip.fuelReserved, 2);
    expect(running.location.systemId).toBe(ship.location.systemId);
    expect(running.trip?.destination.systemId).toBe(systems[0]!.id);
    expect((await ships.get(id)).fuel).toBe(running.fuel);
    await expect(travel.refuel(id, ship.shipId)).rejects.toMatchObject({
      code: "SHIP_IN_TRANSIT",
    });

    clock = new Date(Date.parse(running.trip!.arrivesAt) - 1);
    await travel.settleArrivals();
    expect((await travel.overview(id)).ships[0]!.trip).not.toBeNull();
    clock = new Date(Date.parse(running.trip!.arrivesAt));
    // Two processes sweep at the same time; neither needs a request of the player.
    const settled = await Promise.all([travel.settleArrivals(), travel.settleArrivals()]);
    expect(settled[0]! + settled[1]!).toBe(1);
    const arrived = await travel.overview(id);
    expect(arrived.ships[0]).toMatchObject({ trip: null, location: { systemId: systems[0]!.id } });
    expect(arrived.log).toMatchObject([{ id: left.trip.id, status: "completed" }]);
    expect((await travel.start(input)).replayed).toBe(true);

    const feed = await galaxy.getNotificationFeed(id, 10);
    expect(feed.unreadCount).toBe(1);
    expect(feed.notifications).toMatchObject([
      {
        type: "trip.completed",
        shipName: ship.name,
        systemId: systems[0]!.id,
        systemName: systems[0]!.name,
        occurredAt: running.trip!.arrivesAt,
        read: false,
      },
    ]);
    // Notifications about own ships stay private.
    const stranger = await createPlayer();
    expect(await galaxy.getNotificationFeed(stranger.id, 10)).toMatchObject({
      notifications: [],
      unreadCount: 0,
    });
    expect(await galaxy.markNotificationsRead(id, feed.latestEventId)).toBe(0);
  });

  it("changes course from open space and charges only the covered distance", async () => {
    const { id } = await createPlayer();
    const { ship, systems } = await destinations(id);
    const first = await travel.start(await order(id, ship.shipId, systems.at(-1)!.id));
    const before = (await travel.overview(id)).ships[0]!;
    const half = (Date.parse(before.trip!.startedAt) + Date.parse(before.trip!.arrivesAt)) / 2;
    clock = new Date(half);

    // Turning back to the origin; a parallel command to another system must lose.
    const [back, away] = await Promise.all([
      order(id, ship.shipId, ship.location.systemId),
      order(id, ship.shipId, systems[0]!.id),
    ]);
    const results = await Promise.allSettled([travel.start(back), travel.start(away)]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const after = await travel.overview(id);
    expect(after.log).toMatchObject([
      { id: first.trip.id, status: "cancelled", finishedAt: new Date(half).toISOString() },
    ]);
    expect(after.log[0]!.fuelUsed).toBeCloseTo(first.trip.fuelReserved / 2, 2);
    const { trip, fuel } = after.ships[0]!;
    expect(trip!.origin.systemId).toBe("trip:" + first.trip.id);
    expect(fuel).toBeCloseTo(100 - after.log[0]!.fuelUsed - trip!.fuelUsed, 2);

    // Speed can change on the way to the same destination as well.
    const target = trip!.destination.systemId;
    clock = new Date(half + 1_000);
    await travel.start(await order(id, ship.shipId, target, 1.5));
    const faster = (await travel.overview(id)).ships[0]!.trip!;
    expect(Date.parse(faster.arrivesAt)).toBeLessThan(Date.parse(trip!.arrivesAt));
    clock = new Date(faster.arrivesAt);
    expect((await travel.overview(id)).ships[0]).toMatchObject({
      trip: null,
      location: { systemId: target },
    });
    // Only the arrival is announced, not the course changes.
    expect((await galaxy.getNotificationFeed(id, 10)).notifications).toHaveLength(1);
  });

  it("refuses a course change without enough fuel or after arrival", async () => {
    const { id } = await createPlayer();
    const { ship, systems } = await destinations(id);
    const { trip } = await travel.start(await order(id, ship.shipId, systems.at(-1)!.id));
    await sql`UPDATE player_states
      SET state = jsonb_set(state, '{ships,0,fuel}', '0'::jsonb) WHERE player_id = ${id}`;
    const { arrivesAt } = (await travel.overview(id)).ships[0]!.trip!;
    const start = Date.parse(trip.startedAt);
    clock = new Date(start + (Date.parse(arrivesAt) - start) * 0.9);
    const back = await order(id, ship.shipId, ship.location.systemId);
    await expect(travel.start(back)).rejects.toMatchObject({ code: "INSUFFICIENT_FUEL" });
    expect((await travel.overview(id)).ships[0]!.trip!.id).toBe(trip.id);
    clock = new Date(arrivesAt);
    await expect(travel.start(back)).rejects.toMatchObject({ code: "ROUTE_STALE" });
  });

  it("holds the course with a damaged drive and on the final approach", async () => {
    const { id } = await createAccount();
    const { ship, systems } = await destinations(id);
    await travel.start(await order(id, ship.shipId, systems.at(-1)!.id));
    const back = await order(id, ship.shipId, ship.location.systemId);
    const damage = (zones: string[]) =>
      sql`UPDATE player_states SET state = jsonb_set(state, '{ships,0,damageZones}',
        ${JSON.stringify(zones)}::text::jsonb) WHERE player_id = ${id}`;
    await damage(["aft"]);
    await expect(travel.start(back)).rejects.toMatchObject({ code: "DRIVE_DAMAGED" });
    expect((await travel.overview(id)).ships[0]!.damageZones).toEqual(["aft"]);
    await damage([]);
    const { startedAt, arrivesAt } = (await travel.overview(id)).ships[0]!.trip!;
    const start = Date.parse(startedAt);
    clock = new Date(start + (Date.parse(arrivesAt) - start) * 0.96);
    await expect(order(id, ship.shipId, ship.location.systemId)).rejects.toMatchObject({
      code: "ON_APPROACH",
    });
  });

  it("sends help to a ship that is stranded between the systems", async () => {
    const { id } = await createAccount();
    const { ship, systems } = await destinations(id);
    await travel.start(await order(id, ship.shipId, systems.at(-1)!.id));
    await sql`UPDATE player_states SET state = jsonb_set(state, '{ships,0,fuel}', '40')
      WHERE player_id = ${id}`;
    const shipyard = app.modules.resolve<ShipyardService>("ships.shipyard");
    const call = () => shipyard.callForFuel(id, ship.shipId, randomUUID());
    await expect(call()).rejects.toMatchObject({ code: "SHIP_IN_TRANSIT" });
    await sql`UPDATE ship_trips SET status = 'paused', halted = true, paused_at = started_at
      WHERE ship_id = ${ship.shipId}`;
    const [stranded] = (await travel.overview(id)).ships;
    expect(stranded!.emergencyCredits).toBe(emergencyPrice(40, 100, true));
    expect(emergencyPrice(40, 100, true)).toBeGreaterThan(emergencyPrice(40, 100));
    await call();
    expect((await travel.overview(id)).ships[0]).toMatchObject({
      fuel: 100,
      emergencyCredits: null,
      trip: { halted: true },
    });
  });

  it("allows only one of two competing journeys", async () => {
    const { id } = await createPlayer();
    const { ship, systems } = await destinations(id);
    const orders = await Promise.all(
      systems.slice(0, 2).map((system) => order(id, ship.shipId, system.id)),
    );
    const results = await Promise.allSettled(orders.map((entry) => travel.start(entry)));
    expect(results.map((result) => result.status).sort()).toEqual(["fulfilled", "rejected"]);
    const { ships: after } = await travel.overview(id);
    expect(after[0]!.fuel).toBeCloseTo(100 - after[0]!.trip!.fuelUsed, 2);
  });

  it("rejects foreign ships, stale routes, reused keys and missing fuel", async () => {
    const [owner, stranger] = await Promise.all([createPlayer(), createPlayer()]);
    const { ship, systems } = await destinations(owner.id);
    const input = await order(owner.id, ship.shipId, systems[0]!.id);
    await expect(travel.start({ ...input, playerId: stranger.id })).rejects.toMatchObject({
      code: "SHIP_NOT_FOUND",
    });
    await expect(travel.start({ ...input, graphRevision: "0".repeat(64) })).rejects.toMatchObject({
      code: "ROUTE_STALE",
    });
    await expect(travel.start({ ...input, speedFactor: 5 })).rejects.toMatchObject({
      code: "ROUTE_UNAVAILABLE",
    });
    await sql`UPDATE player_states
      SET state = jsonb_set(state, '{ships,0,fuel}', '0'::jsonb) WHERE player_id = ${owner.id}`;
    await expect(travel.start(input)).rejects.toMatchObject({ code: "INSUFFICIENT_FUEL" });
    // Even an uninhabited system lets the ship leave again.
    const { fuel } = await travel.refuel(owner.id, ship.shipId);
    expect(fuel).toBeGreaterThanOrEqual(100 * travelConfig.emergencyFuelShare);
    await travel.start(input);
    await expect(travel.start({ ...input, speedFactor: 1.25 })).rejects.toMatchObject({
      code: "IDEMPOTENCY_CONFLICT",
    });
  });

  it("serves the journey over HTTP and keeps cargo with its ship", async () => {
    const player = await createPlayer();
    expect((await fetch(baseUrl + "/api/navigation")).status).toBe(401);
    await ships.create(player.id, "courier", "Zweitschiff");
    const { ship, systems } = await destinations(player.id);
    const target = { shipId: ship.shipId, ...sector, systemId: systems[0]!.id };
    const query = new URLSearchParams(
      Object.entries(target).map(([key, value]) => [key, String(value)]),
    );
    const response = await fetch(baseUrl + "/api/navigation/preview?" + query.toString(), {
      headers: player.headers,
    });
    expect(response.status).toBe(200);
    const { graphRevision } = (await response.json()) as { graphRevision: string };
    query.set("x", "");
    const invalid = await fetch(baseUrl + "/api/navigation/preview?" + query.toString(), {
      headers: player.headers,
    });
    expect(invalid.status).toBe(400);

    const inventory = app.modules.resolve<InventoryService>("inventory.service");
    await inventory.defineItem({
      id: "test.travel.ore",
      version: 1,
      name: "Travel ore",
      category: "resource",
      stackLimit: 100,
      unitWeightGrams: 1_000,
      unitVolumeCm3: 1_000,
    });
    const storages = async () =>
      (
        (await (await fetch(baseUrl + "/api/inventory", { headers: player.headers })).json()) as {
          containers: PlayerStorageView[];
        }
      ).containers;
    const [personal, firstHold, secondHold] = await storages();
    await inventory.add(
      personal!.id,
      { type: "player", id: player.id },
      "test.travel.ore",
      5,
      "travel-seed-" + randomUUID(),
    );
    const move = async (targetId: string) =>
      (
        await post(player.headers, "/api/inventory/transfer", {
          sourceId: personal!.id,
          targetId,
          stackId: (await storages())[0]!.stacks[0]!.id,
          quantity: 1,
          idempotencyKey: randomUUID(),
        })
      ).status;
    expect(await move(secondHold!.id)).toBe(200);

    const start = { ...target, speedFactor: 1, graphRevision, idempotencyKey: randomUUID() };
    const withoutCsrf = { ...player.headers };
    delete withoutCsrf["x-csrf-token"];
    expect((await post(withoutCsrf, "/api/navigation/start", start)).status).toBe(403);
    expect((await post(player.headers, "/api/navigation/start", start)).status).toBe(201);
    expect((await post(player.headers, "/api/navigation/start", start)).status).toBe(200);
    const overview = await fetch(baseUrl + "/api/ships", { headers: player.headers });
    expect(await overview.json()).toMatchObject({
      ships: [{ activity: { label: "Unterwegs", status: "in_progress" } }, { activity: null }],
    });
    // Cargo aboard the travelling ship can be rearranged, but not beamed to the other ship.
    expect(await move(firstHold!.id)).toBe(200);
    expect(await move(secondHold!.id)).toBe(409);
    expect(
      (await post(player.headers, "/api/navigation/refuel", { shipId: ship.shipId })).status,
    ).toBe(409);
  });
});
