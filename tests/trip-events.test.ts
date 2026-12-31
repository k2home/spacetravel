import { randomUUID } from "node:crypto";
import postgres, { type Sql } from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApplication } from "../src/server/app.js";
import {
  attackChance,
  combatConfig,
  createEncounter,
  deterrence,
  patrolArrives,
} from "../src/server/combat/rules.js";
import type { InventoryService } from "../src/server/inventory/service.js";
import type { PlayerStorageService } from "../src/server/inventory/storage.js";
import {
  eventChance,
  pickEvent,
  tripEventConfig,
  TripEvents,
  type TripEventKind,
} from "../src/server/navigation/events.js";
import { distanceBetween, toLocation, TravelService } from "../src/server/navigation/travel.js";
import { runMigrations } from "../src/server/persistence/migrate.js";
import type { ManagedShip, PersonalShipService } from "../src/server/ships/service.js";
import type { GalaxyWorldService } from "../src/server/world/service.js";

describe("travel event rules", () => {
  it("depends on distance, duration and danger", () => {
    expect(eventChance(200, 1)).toBeGreaterThan(eventChance(100, 1));
    expect(eventChance(100, 2)).toBeGreaterThan(eventChance(100, 1));
    expect(eventChance(100_000, 10)).toBeLessThanOrEqual(1);
    const kinds = (danger: "secure" | "guarded" | "dangerous") =>
      new Set(Array.from({ length: 100 }, (_, index) => pickEvent(danger, index / 100)));
    expect(kinds("secure")).toEqual(new Set(["trader", "patrol", "cargo"]));
    expect(kinds("guarded")).toEqual(new Set(["trader", "patrol", "cargo", "hazard", "discovery"]));
    expect(kinds("dangerous")).toEqual(new Set(["trader", "cargo", "hazard", "discovery"]));
  });

  it("lets strong fleets, patrols and drones change attacks", () => {
    const ship = { class: "frigate", modules: {}, damageZones: [] } as unknown as ManagedShip;
    const scout = { ...ship, class: "scout" } as ManagedShip;
    expect(deterrence([scout])).toBe(1);
    expect(deterrence([ship])).toBeLessThan(1);
    expect(deterrence([ship, ship, ship, ship])).toBe(combatConfig.lowestDeterrence);
    expect(attackChance("guarded", 100, 1, 0.5)).toBeLessThan(attackChance("guarded", 100, 1));
    expect(createEncounter("dangerous", 0.99).enemy.kind).toBe("drones");
    expect(createEncounter("guarded", 0.99).enemy.kind).toBe("pirates");
    expect(patrolArrives("guarded", 1, () => 0)).toBe(false);
    expect(patrolArrives("guarded", 2, () => 0)).toBe(true);
    expect(patrolArrives("dangerous", 9, () => 0)).toBe(false);
  });
});

const databaseUrl = process.env.DATABASE_URL;
const sector = { x: 0, y: 0, z: 0 };

describe.skipIf(!databaseUrl)("events on the way", () => {
  const databaseName = "events_" + randomUUID().replaceAll("-", "");
  const admin = databaseUrl ? postgres(databaseUrl, { max: 1, onnotice: () => undefined }) : null;
  let app: ReturnType<typeof createApplication>;
  let sql: Sql;
  let galaxy: GalaxyWorldService;
  let ships: PersonalShipService;
  let storage: PlayerStorageService;
  let travel: TravelService;
  let clock = new Date(Date.now() + 86_400_000);
  let luck = 0.999;

  const views = async (playerId: string) => (await travel.overview(playerId)).ships;
  const hold = async (playerId: string) =>
    (await storage.list(playerId, (await ships.overview(playerId)).ships)).find(
      (entry) => entry.ownerType === "ship",
    )!.stacks;
  const change = (playerId: string, path: string, value: unknown) =>
    sql`UPDATE player_states SET version = version + 1,
      state = jsonb_set(state, ${path}::text[], ${JSON.stringify(value)}::text::jsonb)
      WHERE player_id = ${playerId}`;

  /** A journey with exactly this event in its middle. */
  async function meet(kind: TripEventKind, detail: object = {}, prepare?: (id: string) => unknown) {
    const playerId = randomUUID();
    const { shipId, location } = (await views(playerId))[0]!;
    await storage.list(playerId, (await ships.overview(playerId)).ships);
    await prepare?.(playerId);
    const target = galaxy
      .previewSector(sector)
      .systems.map((system) => toLocation(sector, system))
      .filter((system) => system.systemId !== location.systemId)
      .sort((left, right) => distanceBetween(location, right) - distanceBetween(location, left))
      .find((system) => distanceBetween(location, system) < 250)!;
    const preview = await travel.preview(playerId, shipId, sector, target.systemId);
    const { trip } = await travel.start({
      playerId,
      shipId,
      sector,
      systemId: target.systemId,
      speedFactor: 1,
      graphRevision: preview.graphRevision,
      idempotencyKey: randomUUID(),
    });
    await sql`DELETE FROM trip_events WHERE trip_id = ${trip.id}::uuid AND kind <> 'scan'`;
    const running = (await views(playerId))[0]!.trip!;
    const duration = Date.parse(running.arrivesAt) - Date.parse(running.startedAt);
    const middle = new Date(Date.parse(running.startedAt) + duration / 2);
    if (kind !== "scan") {
      await sql`INSERT INTO trip_events (id, trip_id, kind, detail, happens_at)
        VALUES (${randomUUID()}::uuid, ${trip.id}::uuid, ${kind},
          ${JSON.stringify(detail)}::text::jsonb, ${middle.toISOString()})`;
    }
    clock = new Date(middle.getTime() + 1_000);
    return { playerId, shipId, duration, tripId: trip.id, target };
  }
  const arrive = async (playerId: string) => {
    clock = new Date(clock.getTime() + 86_400_000);
    return travel.overview(playerId);
  };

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
      random: () => 0.999,
    });
    await app.listen();
    sql = app.modules.resolve<Sql>("persistence.client");
    galaxy = app.modules.resolve<GalaxyWorldService>("world.galaxy");
    ships = app.modules.resolve<PersonalShipService>("ships.personal");
    storage = app.modules.resolve<PlayerStorageService>("inventory.storage");
    travel = new TravelService(
      sql,
      galaxy,
      ships,
      () => clock,
      () => 0.999,
      new TripEvents(
        galaxy,
        app.modules.resolve<InventoryService>("inventory.service"),
        () => luck,
      ),
    );
  });
  beforeEach(() => {
    luck = 0.999;
  });
  afterAll(async () => {
    await app?.close();
    await admin?.unsafe("DROP DATABASE IF EXISTS " + databaseName + " WITH (FORCE)");
    await admin?.end({ timeout: 5 });
  });

  it("plans events at departure without revealing them", async () => {
    luck = 0;
    const { playerId, tripId } = await meet("trader");
    luck = 0.999;
    // The planned one was replaced, so plan a second journey and look at the stored row.
    await arrive(playerId);
    const { shipId, location } = (await views(playerId))[0]!;
    const target = galaxy.previewSector(sector).systems.find((e) => e.id !== location.systemId)!;
    await travel.refuel(playerId, shipId);
    const { graphRevision } = await travel.preview(playerId, shipId, sector, target.id);
    luck = 0;
    const { trip } = await travel.start({
      playerId,
      shipId,
      sector,
      systemId: target.id,
      speedFactor: 1,
      graphRevision,
      idempotencyKey: randomUUID(),
    });
    expect(trip.id).not.toBe(tripId);
    expect(
      await sql`SELECT kind, status FROM trip_events WHERE trip_id = ${trip.id}::uuid`,
    ).toHaveLength(1);
    expect((await views(playerId))[0]!.trip).toMatchObject({ events: [], decision: null });
  });

  it("handles harmless encounters without stopping, once and in the travel log", async () => {
    const trader = await meet("trader", {}, (id) => change(id, "{ships,0,fuel}", 80));
    const before = (await ships.get(trader.playerId)).fuel;
    await Promise.all([travel.settleArrivals(), travel.settleArrivals(trader.playerId)]);
    await travel.settleArrivals();
    const [ship] = await views(trader.playerId);
    expect(ship!.trip!.status).toBe("running");
    expect(ship!.fuel).toBeCloseTo(before + tripEventConfig.traderFuel, 2);
    const { log } = await arrive(trader.playerId);
    expect(log[0]!.events).toMatchObject([
      { kind: "trader", detail: { fuel: tripEventConfig.traderFuel } },
    ]);

    const patrol = await meet("patrol", {}, (id) => change(id, "{ships,0,hull}", 95));
    await arrive(patrol.playerId);
    expect((await ships.get(patrol.playerId)).hull).toBe(100);

    const cargo = await meet("cargo");
    const { log: found } = await arrive(cargo.playerId);
    expect(found[0]!.events).toMatchObject([
      { kind: "cargo", detail: { items: [{ itemName: "Metallplatte", quantity: 3 }] } },
    ]);
    expect(await hold(cargo.playerId)).toMatchObject([{ quantity: 3 }]);
  });

  it("stops at a debris field and lets the player choose the way", async () => {
    const { playerId, shipId, duration } = await meet("hazard");
    const [ship] = await views(playerId);
    const { decision } = ship!.trip!;
    expect(ship!.trip).toMatchObject({ status: "paused", halted: true });
    expect(decision).toMatchObject({ kind: "hazard" });
    const { notifications } = await galaxy.getNotificationFeed(playerId, 10);
    expect(notifications).toMatchObject([{ type: "trip.decision" }]);
    await expect(travel.resume(playerId, shipId)).rejects.toMatchObject({
      code: "DECISION_REQUIRED",
    });
    await expect(travel.decide(playerId, decision!.id, "investigate")).rejects.toMatchObject({
      code: "VALIDATION_FAILED",
    });
    await expect(travel.decide(randomUUID(), decision!.id, "detour")).rejects.toMatchObject({
      statusCode: 404,
    });
    clock = new Date(clock.getTime() + 3_600_000);
    await Promise.all([
      travel.decide(playerId, decision!.id, "detour"),
      travel.decide(playerId, decision!.id, "detour"),
    ]);
    const { trip } = (await views(playerId))[0]!;
    expect(trip).toMatchObject({ status: "running", halted: false, decision: null });
    const rest = Date.parse(trip!.arrivesAt) - clock.getTime();
    expect(Math.abs(rest - (duration / 2) * tripEventConfig.detourFactor)).toBeLessThan(50);
    expect((await ships.get(playerId)).hull).toBe(100);

    const fast = await meet("hazard");
    const waiting = (await views(fast.playerId))[0]!.trip!.decision!;
    await travel.decide(fast.playerId, waiting.id, "through");
    const hull = (await ships.get(fast.playerId)).hull;
    expect(hull).toBe(100 - tripEventConfig.hazardDamage.max);
    expect((await ships.overview(fast.playerId)).ships[0]!.status).toBe("damaged");
  });

  it("investigates a discovery once or turns away from it", async () => {
    const { playerId } = await meet("discovery", { place: "wreck" });
    const { fuel, trip } = (await views(playerId))[0]!;
    await Promise.all([
      travel.decide(playerId, trip!.decision!.id, "investigate"),
      travel.decide(playerId, trip!.decision!.id, "investigate"),
    ]);
    const [after] = await views(playerId);
    expect(after!.fuel).toBeCloseTo(fuel - tripEventConfig.investigationFuel, 2);
    expect((await hold(playerId)).map((stack) => stack.quantity).sort()).toEqual([1, 6]);

    // A new course is an answer as well.
    const other = await meet("discovery", { place: "wreck" });
    const [stopped] = await views(other.playerId);
    const home = stopped!.location.systemId;
    const { graphRevision } = await travel.preview(other.playerId, other.shipId, sector, home);
    await travel.start({
      playerId: other.playerId,
      shipId: other.shipId,
      sector,
      systemId: home,
      speedFactor: 1,
      graphRevision,
      idempotencyKey: randomUUID(),
    });
    await travel.decide(other.playerId, stopped!.trip!.decision!.id, "investigate");
    expect(await hold(other.playerId)).toEqual([]);
    expect((await arrive(other.playerId)).ships[0]).toMatchObject({ trip: null });
  });

  it("scans a system near the route only with a deep scanner", async () => {
    const scanner = (id: string) => change(id, "{ships,0,modules,utility}", "survey-scanner");
    const { playerId } = await meet("scan", {}, scanner);
    const surveys = () => sql`SELECT level FROM system_surveys WHERE player_id = ${playerId}`;
    expect(await surveys()).toHaveLength(0);
    const { log } = await arrive(playerId);
    expect(await surveys()).toEqual([{ level: 1 }]);
    expect(log[0]!.events).toMatchObject([{ kind: "scan" }]);
    const plain = await meet("scan");
    expect((await arrive(plain.playerId)).log[0]!.events).toEqual([]);
  });

  it("chases pirates in a sector after an attack", async () => {
    const { playerId, tripId, shipId } = await meet("trader");
    const [ship] = await views(playerId);
    const guarded = galaxy
      .previewSector(sector)
      .systems.map((system) => system.id)
      .filter((id) => id !== ship!.location.systemId && id !== ship!.trip!.destination.systemId);
    await change(playerId, "{ships,0,modules,computer}", "navigation-computer");
    const risks = async () => {
      for (const id of guarded) {
        const { risk } = await travel.preview(playerId, shipId, sector, id);
        if (risk.danger === "guarded") return risk;
      }
      throw new Error("No guarded system");
    };
    const calm = await risks();
    expect(calm.patrols).toBe(false);
    await sql`INSERT INTO ship_encounters
      (id, trip_id, player_id, ship_id, danger, status, state, starts_at, finished_at)
      VALUES (gen_random_uuid(), ${tripId}::uuid, ${playerId}, ${shipId}, 'guarded', 'won',
        ${JSON.stringify(createEncounter("guarded"))}::text::jsonb, ${clock.toISOString()},
        ${clock.toISOString()})`;
    const hunted = await risks();
    expect(hunted.patrols).toBe(true);
    expect(hunted.attackChance).toBeLessThan(calm.attackChance);
    clock = new Date(clock.getTime() + (combatConfig.huntHours + 1) * 3_600_000);
  });
});
