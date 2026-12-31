import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import postgres, { type Sql } from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hashPassword } from "../src/server/accounts/crypto.js";
import { createApplication } from "../src/server/app.js";
import { reputationConfig } from "../src/server/factions/factions.js";
import type { FactionService } from "../src/server/factions/service.js";
import type { InventoryService } from "../src/server/inventory/service.js";
import type { PlayerStorageService } from "../src/server/inventory/storage.js";
import type { TradeService } from "../src/server/market/trade.js";
import { chainConfig } from "../src/server/missions/chains.js";
import { missionConfig, missionWindow, stationOffers } from "../src/server/missions/offers.js";
import { MissionService } from "../src/server/missions/service.js";
import type { SystemLocation, TravelService } from "../src/server/navigation/travel.js";
import { runMigrations } from "../src/server/persistence/migrate.js";
import type { PersonalShipService } from "../src/server/ships/service.js";
import type { GalaxyWorldService } from "../src/server/world/service.js";

const location = (systemId: string, localX: number): SystemLocation => ({
  systemId,
  name: systemId,
  generatorVersion: 1,
  sector: { x: 0, y: 0, z: 0 },
  localX,
  localY: 0,
  localZ: 0,
});
const home = location("home", 0);
const systems = [
  { location: home, inhabited: true },
  { location: location("near", 1_000), inhabited: true },
  { location: location("wild", 5_000), inhabited: false },
];

describe("mission offers", () => {
  it("follow from station and time window", () => {
    const offers = stationOffers(home, systems, 7);
    expect(stationOffers(home, systems, 7)).toEqual(offers);
    expect(stationOffers(home, systems, 8)).not.toEqual(offers);
    expect(offers.slice(0, 3).map((offer) => offer.type)).toEqual([
      "collect",
      "transport",
      "explore",
    ]);
    expect(["hunt", "escort"]).toContain(offers[3]!.type);
  });

  it("react to events in the sector", () => {
    const usual = stationOffers(home, systems, 7);
    expect(usual.some((offer) => offer.event)).toBe(false);
    const raid = stationOffers(home, systems, 7, { raid: true, need: true });
    expect(raid.slice(0, -1)).toEqual(usual);
    expect(raid.at(-1)).toMatchObject({ type: "hunt", event: true, target: { systemId: "wild" } });
    const need = stationOffers(home, systems, 7, { raid: false, need: true });
    expect(need.at(-1)).toMatchObject({ type: "transport", event: true });
  });

  it("always have a reachable target, a fitting load and a reward", () => {
    for (let window = 0; window < 200; window += 1) {
      for (const offer of stationOffers(home, systems, window)) {
        expect(BigInt(offer.rewardMinorUnits)).toBeGreaterThan(0n);
        if (offer.type === "collect") expect(offer.target).toEqual(home);
        else expect(offer.target).not.toEqual(home);
        if (offer.type === "transport") {
          expect(offer.target.systemId).toBe("near");
          expect(offer.quantity).toBeGreaterThanOrEqual(missionConfig.cargoUnits.min);
          expect(offer.quantity).toBeLessThanOrEqual(missionConfig.cargoUnits.max);
        }
        expect(offer.quantity === 0).toBe(["explore", "hunt", "escort"].includes(offer.type));
      }
    }
  });

  it("fall back to collecting where no other system exists", () => {
    const offers = stationOffers(home, systems.slice(0, 1), 1);
    expect(new Set(offers.map((offer) => offer.type))).toEqual(new Set(["collect"]));
  });
});

const databaseUrl = process.env.DATABASE_URL;
const integration = databaseUrl ? describe : describe.skip;
const password = "Mission-Api-Password-2026!";

integration("missions", () => {
  // The account tests require a database without accounts, so this suite uses its own.
  const databaseName = "missions_" + randomUUID().replaceAll("-", "");
  const admin = databaseUrl ? postgres(databaseUrl, { max: 1, onnotice: () => undefined }) : null;
  let app: ReturnType<typeof createApplication>;
  let baseUrl = "";
  let sql: Sql;
  let ships: PersonalShipService;
  let storage: PlayerStorageService;
  let inventory: InventoryService;
  let trade: TradeService;
  let missions: MissionService;
  let clock = new Date();

  async function createPlayer() {
    const playerId = randomUUID();
    const shipId = (await ships.get(playerId)).id;
    const [station] = (await missions.overview(playerId)).stations;
    const offer = (type: string) => station!.offers.find((entry) => entry.type === type)!;
    return { playerId, shipId, offer };
  }
  const hold = async (playerId: string) =>
    (await storage.list(playerId, (await ships.overview(playerId)).ships)).find(
      (entry) => entry.ownerType === "ship",
    )!;
  const count = async (playerId: string, itemId: string) =>
    (await hold(playerId)).stacks
      .filter((stack) => stack.itemId === itemId)
      .reduce((sum, stack) => sum + stack.quantity, 0);
  const add = async (playerId: string, itemId: string, quantity: number) =>
    inventory.add(
      (await hold(playerId)).id,
      { type: "player", id: playerId },
      itemId,
      quantity,
      randomUUID(),
    );
  const balance = async (playerId: string) =>
    BigInt((await trade.overview(playerId)).balanceMinorUnits);
  const latest = async (playerId: string) => (await missions.overview(playerId)).missions[0]!;
  const move = (shipId: string, target: object) => sql`UPDATE ship_positions
    SET location = ${JSON.stringify(target)}::text::jsonb WHERE ship_id = ${shipId}`;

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
    });
    await app.listen();
    baseUrl = "http://127.0.0.1:" + (app.server.address() as AddressInfo).port;
    sql = app.modules.resolve<Sql>("persistence.client");
    ships = app.modules.resolve<PersonalShipService>("ships.personal");
    storage = app.modules.resolve<PlayerStorageService>("inventory.storage");
    inventory = app.modules.resolve<InventoryService>("inventory.service");
    trade = app.modules.resolve<TradeService>("market.trade");
    missions = new MissionService(
      sql,
      app.modules.resolve<GalaxyWorldService>("world.galaxy"),
      ships,
      app.modules.resolve<TravelService>("navigation.travel"),
      storage,
      inventory,
      trade,
      app.modules.resolve<FactionService>("factions.service"),
      () => clock,
    );
  });

  afterAll(async () => {
    await app?.close();
    await admin?.unsafe("DROP DATABASE IF EXISTS " + databaseName + " WITH (FORCE)");
    await admin?.end({ timeout: 5 });
  });

  it("takes collected goods and pays exactly once", async () => {
    const { playerId, shipId, offer } = await createPlayer();
    const { key, quantity, rewardMinorUnits } = offer("collect");
    await Promise.all([
      missions.accept(playerId, key, shipId),
      missions.accept(playerId, key, shipId),
    ]);
    const { missions: accepted, stations } = await missions.overview(playerId);
    expect(accepted).toMatchObject([{ type: "collect", status: "active", ready: false }]);
    expect(stations[0]!.offers.some((entry) => entry.key === key)).toBe(false);
    const { id } = accepted[0]!;
    await expect(missions.complete(playerId, id)).rejects.toMatchObject({
      code: "INSUFFICIENT_ITEMS",
    });
    const [row] = await sql<Array<{ item_id: string }>>`SELECT item_id FROM missions
      WHERE id = ${id}::uuid`;
    await add(playerId, row!.item_id, quantity + 1);
    expect(await latest(playerId)).toMatchObject({ ready: true });
    const before = await balance(playerId);
    await Promise.all([missions.complete(playerId, id), missions.complete(playerId, id)]);
    expect(await count(playerId, row!.item_id)).toBe(1);
    expect((await balance(playerId)) - before).toBe(BigInt(rewardMinorUnits));
    await expect(missions.cancel(playerId, id)).rejects.toMatchObject({
      code: "MISSION_NOT_ACTIVE",
    });
    await expect(missions.complete(randomUUID(), id)).rejects.toMatchObject({
      code: "MISSION_NOT_FOUND",
    });
  });

  it("loads transport cargo and accepts it only at the target", async () => {
    const { playerId, shipId, offer } = await createPlayer();
    const { key, quantity, target, rewardMinorUnits } = offer("transport");
    await missions.accept(playerId, key, shipId);
    expect(await count(playerId, missionConfig.cargoItemId)).toBe(quantity);
    const { id } = await latest(playerId);
    await expect(missions.complete(playerId, id)).rejects.toMatchObject({
      code: "NOT_AT_DESTINATION",
    });
    await move(shipId, target);
    const before = await balance(playerId);
    await missions.complete(playerId, id);
    expect(await count(playerId, missionConfig.cargoItemId)).toBe(0);
    expect((await balance(playerId)) - before).toBe(BigInt(rewardMinorUnits));
  });

  it("rejects a transport without room and takes cargo back on cancellation", async () => {
    const { playerId, shipId, offer } = await createPlayer();
    const { key, quantity } = offer("transport");
    // Leaves less than three tonnes of the 20 t hold.
    await add(playerId, "resource.iron-ore", 180);
    await expect(missions.accept(playerId, key, shipId)).rejects.toMatchObject({
      code: "CAPACITY_EXCEEDED",
    });
    expect(await count(playerId, missionConfig.cargoItemId)).toBe(0);
    expect((await missions.overview(playerId)).missions).toEqual([]);
    const other = await createPlayer();
    await missions.accept(other.playerId, key, other.shipId);
    expect(await count(other.playerId, missionConfig.cargoItemId)).toBe(quantity);
    const { id } = await latest(other.playerId);
    await missions.cancel(other.playerId, id);
    await missions.cancel(other.playerId, id);
    expect(await count(other.playerId, missionConfig.cargoItemId)).toBe(0);
    await missions.accept(other.playerId, key, other.shipId);
    expect(await latest(other.playerId)).toMatchObject({ status: "cancelled" });
  });

  it("counts exploration only for a journey after accepting", async () => {
    const { playerId, shipId, offer } = await createPlayer();
    const { key, target } = offer("explore");
    await missions.accept(playerId, key, shipId);
    const { id } = await latest(playerId);
    await move(shipId, target);
    expect(await latest(playerId)).toMatchObject({ ready: false });
    await expect(missions.complete(playerId, id)).rejects.toMatchObject({ code: "NOT_EXPLORED" });
    await sql`INSERT INTO ship_trips (id, idempotency_key, request_fingerprint, ship_id, player_id,
        origin, destination, route, graph_revision, fuel_reserved, status, started_at, arrives_at,
        finished_at)
      VALUES (${randomUUID()}::uuid, ${randomUUID()}, 'test', ${shipId}, ${playerId}, '{}'::jsonb,
        ${JSON.stringify(target)}::text::jsonb, '{}'::jsonb, 'test', 0, 'completed',
        ${clock.toISOString()}, ${clock.toISOString()}, ${clock.toISOString()})`;
    expect(await latest(playerId)).toMatchObject({ ready: true });
    await missions.complete(playerId, id);
    expect(await latest(playerId)).toMatchObject({ status: "completed" });
  });

  it("limits active missions and rejects expired, distant and invented offers", async () => {
    const { playerId, shipId, offer } = await createPlayer();
    const { key } = offer("collect");
    await expect(missions.accept(playerId, key + "9", shipId)).rejects.toMatchObject({
      code: "MISSION_EXPIRED",
    });
    await expect(
      missions.accept(playerId, offer("transport").key, "unknown"),
    ).rejects.toMatchObject({
      code: "NOT_DOCKED",
    });
    const start = clock;
    const window = missionWindow(clock);
    clock = new Date((window + 2) * missionConfig.windowHours * 3_600_000);
    await expect(missions.accept(playerId, key, shipId)).rejects.toMatchObject({
      code: "MISSION_EXPIRED",
    });
    clock = start;
    await sql`INSERT INTO missions (id, player_id, offer_key, mission_type, origin, target, item_id,
        quantity, reward_minor_units, accepted_at)
      SELECT gen_random_uuid(), ${playerId}, 'filler:' || n, 'explore', '{}'::jsonb, '{}'::jsonb,
        NULL, 0, 1, now() FROM generate_series(1, ${missionConfig.maxActive - 1}::int) AS n`;
    const second = offer("explore").key;
    const results = await Promise.allSettled([
      missions.accept(playerId, key, shipId),
      missions.accept(playerId, second, shipId),
    ]);
    expect(results.filter((entry) => entry.status === "rejected")).toMatchObject([
      { reason: { code: "MISSION_LIMIT" } },
    ]);
    await move(shipId, { ...offer("explore").target, systemId: "sys_far" });
    await expect(missions.accept(playerId, offer("transport").key, shipId)).rejects.toMatchObject({
      code: "NOT_DOCKED",
    });
  });

  it("shows travel time and the enemy of dangerous missions, which then really waits", async () => {
    const { playerId, shipId, offer } = await createPlayer();
    const [station] = (await missions.overview(playerId)).stations;
    const fight = station!.offers.find((entry) => entry.fight)!;
    expect(["guarded", "dangerous"]).toContain(fight.fight!.danger);
    expect(fight.travel).toMatchObject([{ shipId }]);
    expect(fight.travel[0]!.seconds).toBeGreaterThan(0);
    expect(offer("explore")).toMatchObject({ fight: null, story: null });
    await missions.accept(playerId, fight.key, shipId);
    const { target } = await latest(playerId);
    const travel = app.modules.resolve<TravelService>("navigation.travel");
    const { risk } = await travel.preview(playerId, shipId, target.sector, target.systemId);
    expect(risk).toMatchObject({ mission: true, attackChance: 1, fight: fight.fight });
  });

  it("tells the story of a faction step by step", async () => {
    const { playerId, shipId } = await createPlayer();
    const story = async () => {
      const overview = await missions.overview(playerId);
      return {
        offer: overview.stations[0]!.offers.find((entry) => entry.story),
        progress: overview.stories,
      };
    };
    const { offer } = await story();
    const { factionId } = offer!.story!;
    const progressOf = async () =>
      (await story()).progress.find((entry) => entry.factionId === factionId)!;
    expect(offer!.story!.step).toBe(0);
    await missions.accept(playerId, offer!.key, shipId);
    expect((await story()).offer).toBeUndefined();
    expect(await progressOf()).toMatchObject({ done: 0, total: 4, active: true });

    // A cancelled part returns with the next offers.
    await missions.cancel(playerId, (await latest(playerId)).id);
    expect(await progressOf()).toMatchObject({ done: 0, active: false });
    const start = clock;
    clock = new Date(clock.getTime() + missionConfig.windowHours * 3_600_000);
    const again = (await story()).offer!;
    expect(again).toMatchObject({ story: { factionId, step: 0 } });
    expect(again.key).not.toBe(offer!.key);
    await missions.accept(playerId, again.key, shipId);
    await sql`UPDATE missions SET status = 'completed', finished_at = now()
      WHERE player_id = ${playerId} AND offer_key = ${again.key}`;
    expect(await progressOf()).toMatchObject({ done: 1, reputationFrom: 20 });
    expect((await story()).offer).toBeUndefined();

    // The last part brings a blueprint and more reputation than usual.
    await sql`INSERT INTO player_reputations (player_id, faction_id, points)
      VALUES (${playerId}, ${factionId}, 200)
      ON CONFLICT (player_id, faction_id) DO UPDATE SET points = 200`;
    expect((await story()).offer!.story).toEqual({ factionId, step: 1 });
    const home = again.origin;
    await sql`INSERT INTO missions (id, player_id, offer_key, mission_type, origin, target, item_id,
        quantity, reward_minor_units, accepted_at, status, finished_at)
      SELECT gen_random_uuid(), ${playerId}, 'x:1:story-' || ${factionId}::text || '-' || n,
        'collect', ${JSON.stringify(home)}::text::jsonb, ${JSON.stringify(home)}::text::jsonb,
        'resource.iron-ore', 1, 1, now(), CASE WHEN n = 3 THEN 'active' ELSE 'completed' END,
        CASE WHEN n = 3 THEN NULL ELSE now() END FROM generate_series(1, 3) AS n`;
    const last = (await missions.overview(playerId)).missions.find(
      (entry) => entry.status === "active",
    )!;
    expect(last.story).toEqual({ factionId, step: 3 });
    await add(playerId, "resource.iron-ore", 1);
    await missions.complete(playerId, last.id);
    expect(await progressOf()).toMatchObject({
      done: 4,
      reputationFrom: null,
      reputation: 200 + reputationConfig.missionCompleted + chainConfig.finalReputation,
    });
    const containers = await storage.list(playerId, (await ships.overview(playerId)).ships);
    expect(
      containers.flatMap((entry) => entry.stacks).some((stack) => /blueprint/.test(stack.itemId)),
    ).toBe(true);
    clock = start;
  });

  it("serves missions over HTTP", async () => {
    const { playerId, shipId, offer } = await createPlayer();
    const email = "missions-" + playerId + "@example.invalid";
    await sql`INSERT INTO accounts
      (id, email, player_name, password_hash, status, email_verified_at)
      VALUES (${playerId}::uuid, ${email}, ${"Msn" + playerId.slice(0, 12)},
        ${await hashPassword(password)}, 'active', now())`;
    await sql`INSERT INTO account_roles (account_id, role) VALUES (${playerId}::uuid, 'player')`;
    const login = await fetch(baseUrl + "/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    const headers = {
      "content-type": "application/json",
      cookie: login.headers.get("set-cookie")!.split(";")[0]!,
      "x-csrf-token": ((await login.json()) as { csrfToken: string }).csrfToken,
    };
    expect((await fetch(baseUrl + "/api/missions")).status).toBe(401);
    const send = (action: string, body: object, sent: Record<string, string> = headers) =>
      fetch(baseUrl + "/api/missions/" + action, {
        method: "POST",
        headers: sent,
        body: JSON.stringify(body),
      });
    const body = { offerKey: offer("transport").key, shipId };
    const withoutCsrf = { "content-type": headers["content-type"], cookie: headers.cookie };
    expect((await send("accept", body, withoutCsrf)).status).toBe(403);
    const accepted = await send("accept", body);
    expect(accepted.status).toBe(200);
    const [mission] = ((await accepted.json()) as { missions: Array<{ id: string }> }).missions;
    expect((await send("complete", { missionId: "x" })).status).toBe(400);
    expect((await send("complete", { missionId: mission!.id })).status).toBe(409);
    const cancelled = await send("cancel", { missionId: mission!.id });
    expect(await cancelled.json()).toMatchObject({ missions: [{ status: "cancelled" }] });
  });
});
