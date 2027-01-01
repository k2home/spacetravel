import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import postgres, { type Sql } from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hashPassword } from "../src/server/accounts/crypto.js";
import { createApplication } from "../src/server/app.js";
import type { InventoryService } from "../src/server/inventory/service.js";
import type { PlayerStorageService } from "../src/server/inventory/storage.js";
import { researchConfig } from "../src/server/research/network.js";
import { TravelService } from "../src/server/navigation/travel.js";
import { runMigrations } from "../src/server/persistence/migrate.js";
import { ResourceCatalogService } from "../src/server/resources/catalog.js";
import {
  mineableResources,
  regenerated,
  systemDeposits,
  type Deposit,
} from "../src/server/resources/deposits.js";
import { MiningService } from "../src/server/resources/mining.js";
import type { PersonalShipService } from "../src/server/ships/service.js";
import { generateSector } from "../src/server/world/generator.js";
import type { GalaxyWorldService } from "../src/server/world/service.js";

describe("resource deposits", () => {
  const seed = "mining-test-galaxy-seed";
  const share = (x: number, resourceId: string) => {
    const sector = generateSector(seed, { x, y: 0, z: 0 });
    const resource = mineableResources.find((entry) => entry.id === resourceId)!;
    const suitable = sector.systems
      .flatMap((system) => system.planets)
      .filter((planet) => resource.bodyTypes.includes(planet.type));
    const deposits = sector.systems
      .flatMap((system) => systemDeposits(system, sector.galacticRegion))
      .filter((deposit) => deposit.resource.id === resourceId);
    return { region: sector.galacticRegion, share: deposits.length / suitable.length };
  };

  it("derives the same deposits from the same world, on suitable planets only", () => {
    const sector = generateSector(seed, { x: 0, y: 0, z: 0 });
    const deposits = sector.systems.flatMap((system) =>
      systemDeposits(system, sector.galacticRegion),
    );
    expect(deposits.length).toBeGreaterThan(0);
    expect(
      sector.systems.flatMap((system) => systemDeposits(system, sector.galacticRegion)),
    ).toEqual(deposits);
    expect(deposits.every((entry) => entry.resource.bodyTypes.includes(entry.planetType))).toBe(
      true,
    );
  });

  it("distributes resources by region", () => {
    const core = share(0, "iron-ore");
    const outer = share(5_000, "iron-ore");
    expect([core.region, outer.region]).toEqual(["core", "sparse"]);
    expect(core.share).toBeGreaterThan(outer.share);
    expect(share(0, "crystal").share).toBeLessThan(share(5_000, "crystal").share);
  });

  it("regenerates up to the capacity", () => {
    const deposit = { capacity: 100, regenerationPerHour: 10 };
    expect(regenerated(0, deposit, 3_600_000)).toBe(10);
    expect(regenerated(95, deposit, 3_600_000)).toBe(100);
    expect(regenerated(50, deposit, -5)).toBe(50);
  });
});

const databaseUrl = process.env.DATABASE_URL;
const integration = databaseUrl ? describe : describe.skip;
const password = "Mining-Api-Password-2026!";
const hour = 3_600_000;

integration("automatic mining", () => {
  // The account tests require a database without accounts, so this suite uses its own.
  const databaseName = "mining_" + randomUUID().replaceAll("-", "");
  const admin = databaseUrl ? postgres(databaseUrl, { max: 1, onnotice: () => undefined }) : null;
  let app: ReturnType<typeof createApplication>;
  let baseUrl = "";
  let sql: Sql;
  let galaxy: GalaxyWorldService;
  let ships: PersonalShipService;
  let inventory: InventoryService;
  let storage: PlayerStorageService;
  let clock = new Date();
  let travel: TravelService;
  let mining: MiningService;

  /** Puts a player's first ship into a system that has the wanted deposit. */
  async function shipAt(resourceId: string, accept: (deposit: Deposit) => boolean = () => true) {
    const playerId = randomUUID();
    const shipId = (await ships.get(playerId)).id;
    await travel.overview(playerId);
    const sector = galaxy.previewSector({ x: 0, y: 0, z: 0 });
    for (const system of sector.systems) {
      const deposit = systemDeposits(system, sector.galacticRegion).find(
        (entry) => entry.resource.id === resourceId && accept(entry) && !taken.has(entry.planetId),
      );
      if (!deposit) continue;
      taken.add(deposit.planetId);
      await sql`UPDATE ship_positions SET location = location || ${JSON.stringify({
        systemId: system.id,
        name: system.name,
      })}::text::jsonb WHERE ship_id = ${shipId}`;
      return { playerId, shipId, deposit, planetId: deposit.planetId, resourceId };
    }
    throw new Error("No suitable deposit in the home sector");
  }
  const taken = new Set<string>();

  const start = (target: {
    playerId: string;
    shipId: string;
    planetId: string;
    resourceId: string;
    idempotencyKey?: string;
  }) => mining.start({ idempotencyKey: randomUUID(), ...target });

  async function cargo(playerId: string) {
    const { ships: owned } = await ships.overview(playerId);
    const containers = await storage.list(playerId, owned);
    return containers[1]!.stacks.reduce((sum, stack) => sum + stack.quantity, 0);
  }

  const operation = async (playerId: string) => (await mining.overview(playerId))[0]!.operation;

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
    inventory = app.modules.resolve<InventoryService>("inventory.service");
    storage = app.modules.resolve<PlayerStorageService>("inventory.storage");
    travel = new TravelService(
      sql,
      galaxy,
      ships,
      () => clock,
      () => 1,
    );
    mining = new MiningService(sql, galaxy, ships, travel, inventory, storage, () => clock);
  });

  afterAll(async () => {
    await app?.close();
    await admin?.unsafe("DROP DATABASE IF EXISTS " + databaseName + " WITH (FORCE)");
    await admin?.end({ timeout: 5 });
  });

  it("keeps the seeded catalogue in step with the mining configuration", async () => {
    const catalog = await new ResourceCatalogService(sql).list();
    const items = await sql<Array<{ item_id: string; display_name: string }>>`
      SELECT item_id, display_name FROM item_definitions WHERE item_id LIKE 'resource.%'`;
    for (const resource of mineableResources) {
      const entry = catalog.find((candidate) => candidate.id === resource.id);
      expect(entry?.itemId).toBe(resource.itemId);
      expect([...entry!.bodyTypes].sort()).toEqual([...resource.bodyTypes].sort());
      expect(entry?.extractionProfile).toEqual({ module: resource.moduleId });
      expect(items.find((item) => item.item_id === resource.itemId)?.display_name).toBe(
        resource.name,
      );
    }
  });

  it("works without the module after enough research, only slower", async () => {
    const target = await shipAt("iron-ore");
    const { every, bareMining } = researchConfig.milestones;
    await sql`INSERT INTO player_research
      (player_id, technology, level, idempotency_key, started_at, finishes_at, completed)
      VALUES (${target.playerId}::uuid, 'mining', ${every}, ${randomUUID()}, now(), now(), true)`;
    const offer = async () =>
      (await mining.overview(target.playerId))[0]!.deposits.find(
        (entry) => entry.planetId === target.planetId && entry.resourceId === "iron-ore",
      )!;
    const bare = await offer();
    expect(bare).toMatchObject({ moduleInstalled: false, bareShare: bareMining });
    await start(target);
    clock = new Date(clock.getTime() + 3_600_000);
    await mining.settle();
    expect(await operation(target.playerId)).toMatchObject({ status: "running" });
    expect(await cargo(target.playerId)).toBe(
      Math.floor((await operation(target.playerId))!.unitsPerHour + 1e-6),
    );
    await ships.installModule(target.playerId, target.shipId, "mining-laser");
    expect((await offer()).unitsPerHour).toBeCloseTo(bare.unitsPerHour / bareMining, 0);
  });

  it("requires the matching module and presence at the deposit", async () => {
    const target = await shipAt("iron-ore");
    await expect(start(target)).rejects.toMatchObject({ code: "MODULE_REQUIRED" });
    await ships.installModule(target.playerId, target.shipId, "gas-collector");
    await expect(start(target)).rejects.toMatchObject({ code: "MODULE_REQUIRED" });
    await ships.installModule(target.playerId, target.shipId, "mining-laser");
    await expect(start({ ...target, resourceId: "deuterium" })).rejects.toMatchObject({
      code: "DEPOSIT_NOT_IN_REACH",
    });
    await expect(start({ ...target, playerId: randomUUID() })).rejects.toMatchObject({
      code: "SHIP_NOT_FOUND",
    });
  });

  it("credits the exact yield once, however often it is settled", async () => {
    const target = await shipAt("iron-ore", (deposit) => deposit.capacity > 700);
    await ships.installModule(target.playerId, target.shipId, "mining-laser");
    const idempotencyKey = randomUUID();
    await Promise.all([start({ ...target, idempotencyKey }), start({ ...target, idempotencyKey })]);
    await expect(start(target)).rejects.toMatchObject({ code: "SHIP_BUSY" });
    // 120 units per hour: ten settlements of 45 seconds yield 15 units without rounding loss.
    for (let step = 0; step < 10; step += 1) {
      clock = new Date(clock.getTime() + 45_000);
      await Promise.all([mining.settle(), mining.settle(target.playerId)]);
    }
    expect(await cargo(target.playerId)).toBe(15);
    clock = new Date(clock.getTime() + hour / 2);
    await Promise.all([
      mining.stop(target.playerId, target.shipId),
      mining.stop(target.playerId, target.shipId),
    ]);
    expect(await cargo(target.playerId)).toBe(75);
    expect(await operation(target.playerId)).toMatchObject({
      status: "finished",
      finishReason: "stopped",
      minedUnits: 75,
    });
    // Stopping it oneself is no news.
    expect((await galaxy.getNotificationFeed(target.playerId, 10)).notifications).toEqual([]);
    const [view] = await mining.overview(target.playerId);
    const { available } = view!.deposits.find(
      (entry) => entry.planetId === target.planetId && entry.resourceId === "iron-ore",
    )!;
    // The deposit regenerates a little while it is being mined.
    expect(available).toBeGreaterThanOrEqual(target.deposit.capacity - 75);
    expect(available).toBeLessThan(target.deposit.capacity - 50);
  });

  it("stops when the hold is full and blocks journeys only while mining", async () => {
    const target = await shipAt("iron-ore", (deposit) => deposit.capacity > 700);
    await ships.installModule(target.playerId, target.shipId, "mining-laser");
    await start(target);
    // 200 units fit, and the laser mines 120 per hour.
    expect((await operation(target.playerId))!.forecast).toMatchObject({
      units: 200,
      seconds: 6_000,
      fillsHold: true,
    });
    const sector = { x: 0, y: 0, z: 0 };
    const destination = galaxy
      .previewSector(sector)
      .systems.find((system) => !system.planets.some((planet) => planet.id === target.planetId))!;
    const depart = async () => {
      const preview = await travel.preview(target.playerId, target.shipId, sector, destination.id);
      return travel.start({
        playerId: target.playerId,
        shipId: target.shipId,
        sector,
        systemId: destination.id,
        speedFactor: 1,
        graphRevision: preview.graphRevision,
        idempotencyKey: randomUUID(),
      });
    };
    await expect(depart()).rejects.toMatchObject({ code: "SHIP_BUSY" });
    clock = new Date(clock.getTime() + 5 * hour);
    await mining.settle();
    // A scout holds 20 t, one unit of ore weighs 100 kg.
    expect(await cargo(target.playerId)).toBe(200);
    expect(await operation(target.playerId)).toMatchObject({ finishReason: "cargo_full" });
    expect((await galaxy.getNotificationFeed(target.playerId, 10)).notifications).toMatchObject([
      { type: "mining.finished", reason: "cargo_full", minedUnits: 200, resourceName: "Eisenerz" },
    ]);
    await depart();
    await expect(start(target)).rejects.toMatchObject({ code: "SHIP_IN_TRANSIT" });
    expect((await mining.overview(target.playerId))[0]).toMatchObject({
      inTransit: true,
      deposits: [],
    });
  });

  it("depletes a shared deposit, which then regenerates", async () => {
    const target = await shipAt("water-ice", (deposit) => deposit.capacity > 1_000);
    await ships.installModule(target.playerId, target.shipId, "mining-laser");
    await start(target);
    await sql`UPDATE resource_deposits SET available = 5
      WHERE planet_id = ${target.planetId} AND resource_id = 'water-ice'`;
    clock = new Date(clock.getTime() + hour / 6);
    const view = (await mining.overview(target.playerId))[0]!;
    expect(view.operation).toMatchObject({ finishReason: "depleted" });
    const mined = view.operation!.minedUnits;
    expect(mined).toBeGreaterThanOrEqual(5);
    expect(mined).toBeLessThan(30);
    const left = async () =>
      (await mining.overview(target.playerId))[0]!.deposits.find(
        (entry) => entry.planetId === target.planetId && entry.resourceId === "water-ice",
      )!.available;
    expect(await left()).toBe(0);
    clock = new Date(clock.getTime() + 100 * hour);
    expect(await left()).toBe(target.deposit.capacity);
  });

  it("ends without yield when the module was replaced", async () => {
    const target = await shipAt("iron-ore");
    await ships.installModule(target.playerId, target.shipId, "mining-laser");
    await start(target);
    await ships.installModule(target.playerId, target.shipId, "gas-collector");
    clock = new Date(clock.getTime() + hour);
    expect(await operation(target.playerId)).toMatchObject({ finishReason: "module_missing" });
    expect(await cargo(target.playerId)).toBe(0);
  });

  it("serves mining over HTTP", async () => {
    const target = await shipAt("iron-ore");
    const email = "mining-" + target.playerId + "@example.invalid";
    await sql`INSERT INTO accounts
      (id, email, player_name, password_hash, status, email_verified_at)
      VALUES (${target.playerId}::uuid, ${email}, ${"Min" + target.playerId.slice(0, 12)},
        ${await hashPassword(password)}, 'active', now())`;
    await sql`INSERT INTO account_roles (account_id, role)
      VALUES (${target.playerId}::uuid, 'player')`;
    const login = await fetch(baseUrl + "/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    const headers: Record<string, string> = {
      "content-type": "application/json",
      cookie: login.headers.get("set-cookie")!.split(";")[0]!,
      "x-csrf-token": ((await login.json()) as { csrfToken: string }).csrfToken,
    };
    const send = (method: string, path: string, body: unknown) =>
      fetch(baseUrl + path, { method, headers, body: JSON.stringify(body) });
    const { shipId, planetId, resourceId } = target;
    expect((await fetch(baseUrl + "/api/mining")).status).toBe(401);
    expect(
      (await send("PUT", "/api/ships/modules", { shipId, moduleId: "fusion-drive" })).status,
    ).toBe(409);
    expect(
      (await send("PUT", "/api/ships/modules", { shipId, moduleId: "mining-laser" })).status,
    ).toBe(200);
    const body = { shipId, planetId, resourceId, idempotencyKey: randomUUID() };
    const started = await send("POST", "/api/mining/start", body);
    expect(started.status).toBe(200);
    expect(await started.json()).toMatchObject({ ships: [{ operation: { status: "running" } }] });
    const overview = await fetch(baseUrl + "/api/ships", { headers });
    expect(await overview.json()).toMatchObject({
      ships: [{ activity: { label: "Rohstoffabbau" } }],
    });
    const stopped = await send("POST", "/api/mining/stop", { shipId });
    expect(await stopped.json()).toMatchObject({
      ships: [{ operation: { finishReason: "stopped" } }],
    });
  });
});
