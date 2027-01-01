import { randomUUID } from "node:crypto";
import { researchConfig } from "../src/server/research/network.js";
import type { AddressInfo } from "node:net";
import postgres, { type Sql } from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hashPassword } from "../src/server/accounts/crypto.js";
import { createApplication } from "../src/server/app.js";
import { dataValue, explorationConfig, findsAt, relicAt } from "../src/server/exploration/rules.js";
import type { ExplorationService } from "../src/server/exploration/service.js";
import type { FactionService } from "../src/server/factions/service.js";
import type { InventoryService } from "../src/server/inventory/service.js";
import type { PlayerStorageService } from "../src/server/inventory/storage.js";
import type { TradeService } from "../src/server/market/trade.js";
import { expansionPrice, type PersonalStorageService } from "../src/server/inventory/expansion.js";
import { storageConfig } from "../src/server/inventory/storage.js";
import { distanceBetween, toLocation } from "../src/server/navigation/travel.js";
import { runMigrations } from "../src/server/persistence/migrate.js";
import type { PersonalShipService } from "../src/server/ships/service.js";
import type { SectorCoordinates, StarSystem } from "../src/server/world/generator.js";
import type { GalaxyWorldService } from "../src/server/world/service.js";

describe("exploration rules", () => {
  it("give every place fixed finds", () => {
    const anomalies = Array.from({ length: 200 }, (_, index) =>
      findsAt({ id: "loc_" + index, type: "anomaly" }),
    );
    expect(findsAt({ id: "loc_1", type: "anomaly" })).toEqual(anomalies[1]);
    const artifacts = anomalies.filter(([find]) => find!.itemId === "discovery.artifact").length;
    expect(artifacts).toBeGreaterThan(20);
    expect(artifacts).toBeLessThan(65);
    expect(findsAt({ id: "loc_1", type: "settlement" })).toEqual([]);
  });

  it("pay for data once per level and less for old data", () => {
    const { dataCredits, uninhabitedFactor } = explorationConfig;
    expect(dataValue({ level: 1, soldLevel: 0 }, true, 0)).toBe(dataCredits[1]);
    expect(dataValue({ level: 2, soldLevel: 1 }, true, 0)).toBe(dataCredits[2] - dataCredits[1]);
    expect(dataValue({ level: 2, soldLevel: 2 }, true, 0)).toBe(0);
    expect(dataValue({ level: 2, soldLevel: 0 }, false, 0)).toBe(
      dataCredits[2] * uninhabitedFactor,
    );
    expect(dataValue({ level: 2, soldLevel: 0 }, false, 10_000)).toBe(
      (dataCredits[2] * uninhabitedFactor) / 2,
    );
  });
});

const databaseUrl = process.env.DATABASE_URL;

describe.skipIf(!databaseUrl)("exploration", () => {
  const admin = databaseUrl ? postgres(databaseUrl, { max: 1 }) : null;
  const databaseName = "exploration_" + randomUUID().replaceAll("-", "");
  let app: ReturnType<typeof createApplication>;
  let baseUrl: string;
  let sql: Sql;
  let galaxy: GalaxyWorldService;
  let ships: PersonalShipService;
  let storage: PlayerStorageService;
  let trade: TradeService;
  let exploration: ExplorationService;

  const shipOf = async (playerId: string) => (await ships.overview(playerId)).ships[0]!;
  const hold = async (playerId: string) =>
    (await storage.list(playerId, (await ships.overview(playerId)).ships)).find(
      (entry) => entry.ownerType === "ship",
    )!;
  const balance = async (playerId: string) =>
    Number((await trade.overview(playerId)).balanceMinorUnits);
  const minor = (credits: number) => credits * 100;

  /** A player whose only ship is in the given system. */
  async function pilotAt(system: StarSystem, scanner = false) {
    const playerId = randomUUID();
    await trade.overview(playerId);
    await moveTo(playerId, system);
    if (scanner) await fitScanner(playerId);
    return { playerId, shipId: (await shipOf(playerId)).id };
  }
  const moveTo = (playerId: string, system: StarSystem) => sql`UPDATE ship_positions
    SET location = ${JSON.stringify(toLocation(where(system), system))}::text::jsonb
    WHERE player_id = ${playerId}`;
  const fitScanner = (playerId: string) => sql`UPDATE player_states
    SET state = jsonb_set(state, '{ships,0,modules,utility}', '"survey-scanner"'),
      version = version + 1 WHERE player_id = ${playerId}::uuid`;
  const sectorOf = new Map<string, SectorCoordinates>();
  const where = (system: StarSystem) => sectorOf.get(system.id)!;
  /** Every test takes its own system, since discoveries are shared by all players. */
  function find(condition: (system: StarSystem) => boolean) {
    // Uninhabited systems are rare, so one sector is not enough.
    for (let x = 0; x < 200; x += 1) {
      const sector = { x, y: 0, z: 0 };
      const system = galaxy
        .previewSector(sector)
        .systems.find((entry) => !sectorOf.has(entry.id) && condition(entry));
      if (!system) continue;
      sectorOf.set(system.id, sector);
      return system;
    }
    throw new Error("No matching system found");
  }
  const has = (type: string) => (system: StarSystem) =>
    system.locations.some((location) => location.type === type);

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
    galaxy = app.modules.resolve<GalaxyWorldService>("world.galaxy");
    ships = app.modules.resolve<PersonalShipService>("ships.personal");
    storage = app.modules.resolve<PlayerStorageService>("inventory.storage");
    trade = app.modules.resolve<TradeService>("market.trade");
    exploration = app.modules.resolve<ExplorationService>("exploration.service");
  });

  afterAll(async () => {
    await app?.close();
    await admin?.unsafe("DROP DATABASE IF EXISTS " + databaseName + " WITH (FORCE)");
    await admin?.end({ timeout: 5 });
  });

  it("needs a ship on site and reveals more with a better scanner", async () => {
    const system = find(
      (entry) => !entry.npcPresence && has("anomaly")(entry) && entry.locations.length > 1,
    );
    const elsewhere = find((entry) => entry.npcPresence);
    const { playerId, shipId } = await pilotAt(elsewhere);
    await expect(
      exploration.scan(playerId, where(system), system.id, shipId),
    ).rejects.toMatchObject({
      code: "SHIP_NOT_PRESENT",
    });
    expect(await exploration.system(playerId, where(system), system.id)).toMatchObject({
      status: "unknown",
      ships: [],
      survey: null,
      locations: [],
      hiddenLocations: 0,
      deposits: [],
    });

    await moveTo(playerId, system);
    await exploration.scan(playerId, where(system), system.id, shipId);
    const basic = await exploration.system(playerId, where(system), system.id);
    const anomalies = system.locations.filter((entry) => entry.type === "anomaly");
    expect(basic).toMatchObject({ status: "known", survey: { level: 1 }, deposits: [] });
    expect(basic.hiddenLocations).toBe(anomalies.length);
    expect(basic.locations.every((entry) => entry.type !== "anomaly")).toBe(true);
    await expect(
      exploration.investigate(playerId, where(system), system.id, anomalies[0]!.id, shipId),
    ).rejects.toMatchObject({ code: "LOCATION_NOT_FOUND" });

    await fitScanner(playerId);
    await exploration.scan(playerId, where(system), system.id, shipId);
    const deep = await exploration.system(playerId, where(system), system.id);
    expect(deep).toMatchObject({ survey: { level: 2 }, hiddenLocations: 0 });
    expect(deep.locations).toHaveLength(system.locations.length);
    for (const place of system.locations) {
      await exploration.investigate(playerId, where(system), system.id, place.id, shipId);
    }
    expect((await exploration.system(playerId, where(system), system.id)).status).toBe("explored");
  });

  it("scans deeply without the scanner after enough research", async () => {
    const system = find(has("anomaly"));
    const { playerId, shipId } = await pilotAt(system);
    await sql`INSERT INTO player_research
      (player_id, technology, level, idempotency_key, started_at, finishes_at, completed)
      VALUES (${playerId}::uuid, 'cartography', ${researchConfig.milestones.every},
        ${randomUUID()}, now(), now(), true)`;
    await exploration.scan(playerId, where(system), system.id, shipId);
    expect((await exploration.system(playerId, where(system), system.id)).survey).toMatchObject({
      level: 2,
    });
  });

  it("allows only a simple scan with damaged sensors", async () => {
    const system = find((entry) => !entry.npcPresence);
    const { playerId, shipId } = await pilotAt(system);
    const change = (path: string, value: unknown) => sql`UPDATE player_states
      SET state = jsonb_set(state, ${["ships", "0", ...path.split(",")]}::text[],
        ${JSON.stringify(value)}::text::jsonb)
      WHERE player_id = ${playerId}::uuid`;
    await change("modules,utility", "survey-scanner");
    const level = async () =>
      (await exploration.system(playerId, where(system), system.id)).ships.find(
        (entry) => entry.id === shipId,
      )!.level;
    expect(await level()).toBe(2);
    await change("damageZones", ["starboard"]);
    expect(await level()).toBe(1);
    await exploration.scan(playerId, where(system), system.id, shipId);
    const [row] = await sql<Array<{ level: number }>>`SELECT level FROM system_surveys
      WHERE player_id = ${playerId} AND system_id = ${system.id}`;
    expect(row!.level).toBe(1);
  });

  it("rewards only the first of two simultaneous discoverers", async () => {
    const system = find((entry) => !entry.npcPresence);
    const pilots = await Promise.all([pilotAt(system), pilotAt(system)]);
    const before = await Promise.all(pilots.map(({ playerId }) => balance(playerId)));
    await Promise.all(
      pilots.flatMap(({ playerId, shipId }) => [
        exploration.scan(playerId, where(system), system.id, shipId),
        exploration.scan(playerId, where(system), system.id, shipId),
      ]),
    );
    const gained = await Promise.all(
      pilots.map(async ({ playerId }, index) => (await balance(playerId)) - before[index]!),
    );
    expect(gained.sort((a, b) => a - b)).toEqual([
      0,
      minor(explorationConfig.firstDiscoveryCredits),
    ]);
    expect(await galaxy.getPublicDiscovery(system.id)).toMatchObject({ firstDiscoverer: true });

    const inhabited = find((entry) => entry.npcPresence);
    const { playerId, shipId } = await pilotAt(inhabited);
    const start = await balance(playerId);
    await exploration.scan(playerId, where(inhabited), inhabited.id, shipId);
    expect(await balance(playerId)).toBe(start);
  });

  it("gives the finds of a place once to each player", async () => {
    const system = find(has("wreck"));
    const place = system.locations.find((entry) => entry.type === "wreck")!;
    const expected = findsAt(place).reduce((sum, item) => sum + item.quantity, 0);
    for (const { playerId, shipId } of [await pilotAt(system), await pilotAt(system)]) {
      await exploration.scan(playerId, where(system), system.id, shipId);
      const visit = () =>
        exploration.investigate(playerId, where(system), system.id, place.id, shipId);
      await Promise.all([visit(), visit(), visit()]);
      const { stacks } = await hold(playerId);
      expect(stacks.reduce((sum, stack) => sum + stack.quantity, 0)).toBe(expected);
    }
  });

  it("keeps a place untouched when the hold is full", async () => {
    const system = find(has("wreck"));
    const place = system.locations.find((entry) => entry.type === "wreck")!;
    const { playerId, shipId } = await pilotAt(system);
    await exploration.scan(playerId, where(system), system.id, shipId);
    const { id } = await hold(playerId);
    await sql.begin((tx) =>
      app.modules.resolve<InventoryService>("inventory.service").addFitting(tx, {
        containerId: id,
        actor: { type: "player", id: playerId },
        itemId: "resource.iron-ore",
        quantity: 1_000,
        operationKey: randomUUID(),
        eventType: "test.filled",
        metadata: {},
      }),
    );
    await expect(
      exploration.investigate(playerId, where(system), system.id, place.id, shipId),
    ).rejects.toMatchObject({ code: "CAPACITY_EXCEEDED" });
    const { locations } = await exploration.system(playerId, where(system), system.id);
    expect(locations.find((entry) => entry.id === place.id)).toMatchObject({ visited: false });
  });

  it("improves the reputation once for a visited settlement", async () => {
    const system = find((entry) => entry.npcPresence && has("settlement")(entry));
    const place = system.locations.find((entry) => entry.type === "settlement")!;
    const { playerId, shipId } = await pilotAt(system);
    await exploration.scan(playerId, where(system), system.id, shipId);
    for (let index = 0; index < 2; index += 1) {
      await exploration.investigate(playerId, where(system), system.id, place.id, shipId);
    }
    const factions = await app.modules
      .resolve<FactionService>("factions.service")
      .overview(playerId);
    expect(factions.factions.map((faction) => faction.points).sort((a, b) => b - a)[0]).toBe(
      explorationConfig.settlementReputation,
    );
  });

  it("sells data once and pays only the difference for a better scan", async () => {
    const system = find((entry) => entry.npcPresence);
    const { playerId, shipId } = await pilotAt(system);
    const start = await balance(playerId);
    await exploration.scan(playerId, where(system), system.id, shipId);
    await Promise.all([
      exploration.sell(playerId, system.id),
      exploration.sell(playerId, system.id),
    ]);
    expect((await balance(playerId)) - start).toBe(minor(explorationConfig.dataCredits[1]));
    expect((await exploration.log(playerId)).surveys).toMatchObject([
      { systemId: system.id, level: 1, value: 0 },
    ]);
    await fitScanner(playerId);
    await exploration.scan(playerId, where(system), system.id, shipId);
    await exploration.sell(playerId, system.id);
    expect((await balance(playerId)) - start).toBe(minor(explorationConfig.dataCredits[2]));

    await expect(exploration.sell(randomUUID(), system.id)).rejects.toMatchObject({
      code: expect.stringMatching(/SURVEY_NOT_FOUND|NOT_DOCKED/),
    });
  });

  const load = async (playerId: string, itemId: string, quantity: number) => {
    const { id } = await hold(playerId);
    await sql.begin((tx) =>
      app.modules.resolve<InventoryService>("inventory.service").addFitting(tx, {
        containerId: id,
        actor: { type: "player", id: playerId },
        itemId,
        quantity,
        operationKey: randomUUID(),
        eventType: "test.items",
        metadata: {},
      }),
    );
  };
  const account = async (playerId: string) => {
    const name = "Scout" + playerId.slice(0, 8);
    await sql`INSERT INTO accounts (id, email, player_name, password_hash, status, email_verified_at)
      VALUES (${playerId}, ${playerId + "@example.invalid"}, ${name}, 'none', 'active', now())`;
    return name;
  };

  it("shares data with friends and publishes it, but pays only for own scans", async () => {
    const system = find((entry) => entry.npcPresence && has("anomaly")(entry));
    const giver = await pilotAt(system, true);
    const friend = await pilotAt(system);
    const reader = await pilotAt(system);
    const name = await account(giver.playerId);
    await account(friend.playerId);
    await exploration.scan(giver.playerId, where(system), system.id, giver.shipId);
    const share = () => exploration.share(giver.playerId, system.id, friend.playerId);
    await expect(share()).rejects.toMatchObject({ code: "NOT_FRIENDS" });
    await sql`INSERT INTO friendships (requester_id, addressee_id, requested_at, accepted_at)
      VALUES (${friend.playerId}, ${giver.playerId}, now(), now())`;
    await share();
    expect((await exploration.log(friend.playerId)).surveys).toMatchObject([
      { level: 2, value: 0, source: name, published: false },
    ]);
    // A later own scan with a weaker scanner is worth something, but keeps the better data.
    await exploration.scan(friend.playerId, where(system), system.id, friend.shipId);
    expect((await exploration.log(friend.playerId)).surveys).toMatchObject([
      { level: 2, value: explorationConfig.dataCredits[1], source: name },
    ]);
    await exploration.sell(friend.playerId, system.id);
    expect((await exploration.log(friend.playerId)).surveys[0]!.value).toBe(0);

    await exploration.publish(giver.playerId, system.id);
    const view = () => exploration.system(reader.playerId, where(system), system.id);
    expect(await view()).toMatchObject({ survey: null, published: { level: 2, playerName: name } });
    await exploration.adopt(reader.playerId, where(system), system.id);
    expect(await view()).toMatchObject({ survey: { level: 2 }, published: null });
    expect((await exploration.log(reader.playerId)).surveys[0]).toMatchObject({ value: 0 });
  });

  it("uses one probe for a simple scan of a system within reach", async () => {
    const base = find((entry) => entry.npcPresence);
    const { playerId, shipId } = await pilotAt(base);
    const sector = where(base);
    const near = galaxy
      .previewSector(sector)
      .systems.filter((entry) => entry.id !== base.id)
      .map((entry) => ({
        entry,
        distance: distanceBetween(toLocation(sector, base), toLocation(sector, entry)),
      }))
      .sort((left, right) => left.distance - right.distance)[0]!;
    expect(near.distance).toBeLessThan(explorationConfig.probe.reach);
    const launch = (target = sector, id = near.entry.id) =>
      exploration.launchProbe(playerId, target, id, shipId);
    await expect(launch()).rejects.toMatchObject({ code: "INSUFFICIENT_ITEMS" });
    await load(playerId, explorationConfig.probe.itemId, 3);
    expect((await exploration.system(playerId, sector, near.entry.id)).probes).toHaveLength(1);
    await Promise.all([launch(), launch()]);
    expect(await exploration.system(playerId, sector, near.entry.id)).toMatchObject({
      survey: { level: 1 },
      probes: [],
    });
    expect((await hold(playerId)).stacks).toMatchObject([{ quantity: 2 }]);
    const distant = { ...sector, y: 50 };
    await expect(
      launch(distant, galaxy.previewSector(distant).systems[0]!.id),
    ).rejects.toMatchObject({ code: "OUT_OF_REACH" });
  });

  it("gives a relic only to the first who solves its place", async () => {
    const system = find((entry) => entry.locations.some((place) => relicAt(place)));
    const place = system.locations.find((entry) => relicAt(entry))!;
    const pilots = [await pilotAt(system, true), await pilotAt(system, true)];
    const { keyItemId, keys, credits } = explorationConfig.relics;
    const solve = ({ playerId, shipId }: { playerId: string; shipId: string }) =>
      exploration.solve(playerId, where(system), system.id, place.id, shipId);
    for (const pilot of pilots) {
      await exploration.scan(pilot.playerId, where(system), system.id, pilot.shipId);
      await expect(solve(pilot)).rejects.toMatchObject({ code: "LOCATION_NOT_FOUND" });
      await exploration.investigate(
        pilot.playerId,
        where(system),
        system.id,
        place.id,
        pilot.shipId,
      );
    }
    await expect(solve(pilots[0]!)).rejects.toMatchObject({ code: "INSUFFICIENT_ITEMS" });
    for (const pilot of pilots) await load(pilot.playerId, keyItemId, keys);
    const before = await Promise.all(pilots.map((pilot) => balance(pilot.playerId)));
    const results = await Promise.allSettled(pilots.map(solve));
    const winner = results.findIndex((result) => result.status === "fulfilled");
    expect(results[1 - winner]).toMatchObject({ reason: { code: "ALREADY_FOUND" } });
    await solve(pilots[winner]!);
    expect((await balance(pilots[winner]!.playerId)) - before[winner]!).toBe(minor(credits));
    const relics = await Promise.all(
      pilots.map(async ({ playerId }) =>
        (await hold(playerId)).stacks.filter((stack) => stack.itemId === relicAt(place)),
      ),
    );
    expect(relics.map((stacks) => stacks.length)).toEqual(winner === 0 ? [1, 0] : [0, 1]);
    const { locations } = await exploration.system(
      pilots[1 - winner]!.playerId,
      where(system),
      system.id,
    );
    expect(locations.find((entry) => entry.id === place.id)!.secret).toMatchObject({
      solved: true,
    });
  });

  it("enlarges the personal inventory step by step", async () => {
    const { playerId } = await pilotAt(find((entry) => entry.npcPresence));
    const personal = app.modules.resolve<PersonalStorageService>("inventory.expansion");
    const size = async () =>
      (await storage.list(playerId, [])).find((entry) => entry.ownerType === "player")!
        .capacityWeightGrams / storageConfig.cargoUnitWeightGrams;
    const { units, credits, most } = storageConfig.personalExpansion;
    const first = await size();
    await sql`UPDATE currency_accounts SET balance_minor_units = ${minor(credits)}
      WHERE owner_type = 'player' AND owner_id = ${playerId}`;
    await Promise.all([personal.expand(playerId, first), personal.expand(playerId, first)]);
    expect(await size()).toBe(first + units);
    expect(await balance(playerId)).toBe(0);
    await expect(personal.expand(playerId, first + units)).rejects.toThrow();
    expect(await size()).toBe(first + units);
    expect(expansionPrice(first + units * most)).toBeNull();
  });

  it("shows only rough data of undiscovered systems and serves the routes", async () => {
    const system = find((entry) => !entry.npcPresence);
    const query = new URLSearchParams({
      ...Object.fromEntries(
        Object.entries(where(system)).map(([key, value]) => [key, String(value)]),
      ),
      systemId: system.id,
    });
    const detail = async () => {
      const response = await fetch(baseUrl + "/api/world/systems/detail?" + query);
      return ((await response.json()) as { system: { charted: boolean; planets: unknown[] } })
        .system;
    };
    const surface = () =>
      fetch(baseUrl + "/api/world/planets/surface?" + query + "&planetId=" + system.planets[0]!.id);
    expect(await detail()).toMatchObject({
      name: system.name,
      charted: false,
      planets: [],
      locations: [],
    });
    expect((await surface()).status).toBe(404);

    const email = randomUUID() + "@example.invalid";
    const password = "Exploration-Password-1!";
    const playerId = randomUUID();
    await sql`INSERT INTO accounts (id, email, player_name, password_hash, status, email_verified_at)
      VALUES (${playerId}, ${email}, ${"Scout" + playerId.slice(0, 8)},
        ${await hashPassword(password)}, 'active', now())`;
    await sql`INSERT INTO account_roles (account_id, role) VALUES (${playerId}, 'player')`;
    await trade.overview(playerId);
    await moveTo(playerId, system);
    const { id: shipId } = await shipOf(playerId);
    const login = await fetch(baseUrl + "/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    const { csrfToken } = (await login.json()) as { csrfToken: string };
    const cookie = login.headers.get("set-cookie")!.split(";")[0]!;
    const post = (path: string, body: object, token = csrfToken) =>
      fetch(baseUrl + "/api/exploration/" + path, {
        method: "POST",
        headers: { "content-type": "application/json", cookie, "x-csrf-token": token },
        body: JSON.stringify(body),
      });
    const target = { ...where(system), systemId: system.id, shipId };
    expect((await fetch(baseUrl + "/api/exploration/log")).status).toBe(401);
    expect((await post("scan", target, "wrong")).status).toBe(403);
    expect((await post("scan", { ...target, x: "0" })).status).toBe(400);
    const scanned = await post("scan", target);
    expect(scanned.status).toBe(200);
    expect(await scanned.json()).toMatchObject({ status: "known", survey: { level: 1 } });
    expect((await post("investigate", { ...target, locationId: "loc_unknown" })).status).toBe(404);

    expect((await detail()).planets).toHaveLength(system.planets.length);
    expect((await surface()).status).toBe(200);
    const log = await fetch(baseUrl + "/api/exploration/log", { headers: { cookie } });
    expect(await log.json()).toMatchObject({ surveys: [{ systemId: system.id }] });
  });
});
