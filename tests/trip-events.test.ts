import { randomUUID } from "node:crypto";
import postgres, { type Sql } from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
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
import { pickStory, storyConfig, storyKinds, storyOf } from "../src/server/navigation/stories.js";
import { stories } from "../src/shared/stories.js";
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
    expect(kinds("secure")).toEqual(new Set(["trader", "patrol", "cargo", "story"]));
    expect(kinds("guarded")).toEqual(
      new Set(["trader", "patrol", "cargo", "hazard", "discovery", "story"]),
    );
    expect(kinds("dangerous")).toEqual(
      new Set(["trader", "cargo", "hazard", "discovery", "story"]),
    );
  });

  it("has a free careful choice and words for every story", () => {
    expect(storyKinds).toHaveLength(18);
    for (const kind of storyKinds) {
      const story = Object.entries(storyOf(kind));
      const words = stories[kind];
      const [, careful] = story.at(-1)!;
      expect(careful.cost, kind).toBeUndefined();
      expect(Object.values(careful.results).some(({ hull = 0 }) => hull < 0)).toBe(false);
      expect(Object.keys(words.choices)).toEqual(story.map(([choice]) => choice));
      const results = story.flatMap(([, choice]) => Object.keys(choice.results));
      expect(new Set(Object.keys(words.results))).toEqual(new Set(results));
    }
    const picked = (danger: "secure" | "dangerous") =>
      new Set(Array.from({ length: 200 }, (_, index) => pickStory(danger, index / 200)));
    expect(picked("secure").has("drones")).toBe(false);
    expect(picked("dangerous").has("drones")).toBe(true);
    // Sequels only follow from an earlier decision.
    expect(picked("dangerous").has("gratitude")).toBe(false);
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

  it("tells stories with costs, rewards and a sequel on a later journey", async () => {
    const { playerId, tripId } = await meet("refugees", {}, (id) =>
      change(id, "{ships,0,fuel}", 80),
    );
    const before = (await views(playerId))[0]!;
    const { decision } = before.trip!;
    expect(decision!.choices).toEqual([
      { id: "share", fuel: storyConfig.refugees.share.cost.fuel, credits: 0 },
      { id: "guide", fuel: 0, credits: 0 },
      { id: "decline", fuel: 0, credits: 0 },
    ]);
    await expect(travel.decide(playerId, decision!.id, "detour")).rejects.toMatchObject({
      code: "VALIDATION_FAILED",
    });
    await travel.decide(playerId, decision!.id, "share");
    await travel.decide(playerId, decision!.id, "share");
    expect((await ships.get(playerId)).fuel).toBeCloseTo(before.fuel - 4, 2);
    expect(await sql`SELECT kind FROM trip_event_sequels WHERE player_id = ${playerId}`).toEqual([
      { kind: "reunion" },
    ]);
    const { log } = await arrive(playerId);
    expect(log[0]!.events).toMatchObject([
      { kind: "refugees", detail: { choice: "share", result: "thanked", fuel: -4 } },
    ]);

    // The sequel takes the place of the next story by chance.
    const events = (travel as unknown as { events: TripEvents }).events;
    const [row] = await sql<Array<Parameters<TripEvents["plan"]>[1]>>`SELECT * FROM ship_trips
      WHERE id = ${tripId}::uuid`;
    const rolls = [0, 0.99, 0, 0, 0];
    const chance = events as unknown as { random: () => number };
    const usual = chance.random;
    chance.random = () => rolls.shift()!;
    const { ships: fleet } = await ships.overview(playerId);
    await sql.begin((tx) => events.plan(tx, row!, fleet, "secure"));
    chance.random = usual;
    expect(
      await sql`SELECT kind FROM trip_events WHERE trip_id = ${tripId}::uuid AND status = 'planned'`,
    ).toEqual([{ kind: "reunion" }]);
    expect(await sql`SELECT 1 FROM trip_event_sequels WHERE player_id = ${playerId}`).toEqual([]);
  });

  it("pays credits for a story once and shortens the journey", async () => {
    const pay = vi.fn(async () => true);
    const events = (travel as unknown as { events: TripEvents }).events;
    events.pay = pay;
    const { playerId, duration } = await meet("race", {}, (id) => change(id, "{ships,0,fuel}", 80));
    const { decision, arrivesAt } = (await views(playerId))[0]!.trip!;
    luck = 0;
    await travel.decide(playerId, decision!.id, "accept");
    luck = 0.999;
    const { credits, durationFactor } = storyConfig.race.accept.results.won;
    expect(pay.mock.calls).toEqual([
      [expect.anything(), playerId, credits, `trip-event:${decision!.id}:reward`],
    ]);
    const { trip } = (await views(playerId))[0]!;
    expect(trip!.events).toMatchObject([
      { kind: "race", detail: { result: "won", credits, durationFactor } },
    ]);
    expect(Date.parse(trip!.arrivesAt)).toBeLessThan(Date.parse(arrivesAt));
    expect(Date.parse(trip!.arrivesAt) - Date.parse(trip!.startedAt)).toBeCloseTo(
      duration * durationFactor,
      -2,
    );
    events.pay = null;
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
