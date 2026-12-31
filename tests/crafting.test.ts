import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import postgres, { type Sql } from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hashPassword } from "../src/server/accounts/crypto.js";
import { createApplication } from "../src/server/app.js";
import { craftingConfig, recipes } from "../src/server/crafting/recipes.js";
import { CraftingService } from "../src/server/crafting/service.js";
import type { InventoryService } from "../src/server/inventory/service.js";
import type { PlayerStorageService } from "../src/server/inventory/storage.js";
import { tradeConfig, type TradeService } from "../src/server/market/trade.js";
import type { TravelService } from "../src/server/navigation/travel.js";
import { runMigrations } from "../src/server/persistence/migrate.js";
import { shipModules, type PersonalShipService } from "../src/server/ships/service.js";
import { resaleShare, type ShipyardService } from "../src/server/ships/shipyard.js";
import type { GalaxyWorldService } from "../src/server/world/service.js";

const plate = recipes.find((recipe) => recipe.id === "metal-plate")!;
const ore = "resource.iron-ore";

describe("recipes", () => {
  it("cost at least as much in raw materials as a used module brings", () => {
    // Selling crafted modules with a ship should not pay better than selling the materials.
    const value = (itemId: string): number => {
      const price = tradeConfig.stationPrices[itemId];
      if (price !== undefined) return price / 100;
      const recipe = recipes.find((entry) => entry.itemId === itemId)!;
      const materials = Object.entries(recipe.materials);
      return materials.reduce((sum, [id, count]) => sum + value(id) * count, 0) / recipe.output;
    };
    for (const module of shipModules.filter((entry) => entry.cost > 0)) {
      expect(value("module." + module.id), module.id).toBeGreaterThanOrEqual(
        module.cost * resaleShare,
      );
    }
  });
});

const databaseUrl = process.env.DATABASE_URL;
const integration = databaseUrl ? describe : describe.skip;
const password = "Crafting-Api-Password-2026!";

integration("crafting", () => {
  // The account tests require a database without accounts, so this suite uses its own.
  const databaseName = "crafting_" + randomUUID().replaceAll("-", "");
  const admin = databaseUrl ? postgres(databaseUrl, { max: 1, onnotice: () => undefined }) : null;
  let app: ReturnType<typeof createApplication>;
  let baseUrl = "";
  let sql: Sql;
  let ships: PersonalShipService;
  let storage: PlayerStorageService;
  let inventory: InventoryService;
  let shipyard: ShipyardService;
  let galaxy: GalaxyWorldService;
  let travel: TravelService;
  let crafting: CraftingService;
  // Jobs of this suite lie in the future of the real clock, so the server's sweep ignores them.
  let clock = new Date(Date.now() + 86_400_000);

  async function createPlayer(items: Record<string, number>) {
    const playerId = randomUUID();
    const shipId = (await ships.get(playerId)).id;
    await crafting.overview(playerId);
    for (const [itemId, quantity] of Object.entries(items)) await add(playerId, itemId, quantity);
    return { playerId, shipId };
  }
  const hold = async (playerId: string) =>
    (await storage.list(playerId, (await ships.overview(playerId)).ships))[1]!;
  const add = async (playerId: string, itemId: string, quantity: number) =>
    inventory.add(
      (await hold(playerId)).id,
      { type: "player", id: playerId },
      itemId,
      quantity,
      randomUUID(),
    );
  const count = async (playerId: string, itemId: string) =>
    (await hold(playerId)).stacks
      .filter((stack) => stack.itemId === itemId)
      .reduce((sum, stack) => sum + stack.quantity, 0);
  const job = async (playerId: string) => (await crafting.overview(playerId)).ships[0]!.job;
  const start = (
    target: { playerId: string; shipId: string },
    options: Partial<Parameters<CraftingService["start"]>[0]> = {},
  ) =>
    crafting.start({
      ...target,
      recipeId: plate.id,
      place: "station",
      runs: 1,
      idempotencyKey: randomUUID(),
      ...options,
    });
  const advance = (seconds: number) => {
    clock = new Date(clock.getTime() + seconds * 1_000);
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
    });
    await app.listen();
    baseUrl = "http://127.0.0.1:" + (app.server.address() as AddressInfo).port;
    sql = app.modules.resolve<Sql>("persistence.client");
    ships = app.modules.resolve<PersonalShipService>("ships.personal");
    storage = app.modules.resolve<PlayerStorageService>("inventory.storage");
    inventory = app.modules.resolve<InventoryService>("inventory.service");
    shipyard = app.modules.resolve<ShipyardService>("ships.shipyard");
    galaxy = app.modules.resolve<GalaxyWorldService>("world.galaxy");
    travel = app.modules.resolve<TravelService>("navigation.travel");
    const trade = app.modules.resolve<TradeService>("market.trade");
    crafting = new CraftingService(sql, ships, storage, inventory, trade, () => clock);
  });

  afterAll(async () => {
    await app?.close();
    await admin?.unsafe("DROP DATABASE IF EXISTS " + databaseName + " WITH (FORCE)");
    await admin?.end({ timeout: 5 });
  });

  it("knows an item definition for every product and material", async () => {
    const rows = await sql<Array<{ item_id: string }>>`SELECT item_id FROM item_definitions`;
    const known = rows.map((row) => row.item_id);
    for (const recipe of recipes) {
      expect(known).toEqual(
        expect.arrayContaining([recipe.itemId, ...Object.keys(recipe.materials)]),
      );
    }
  });

  it("consumes materials once and delivers the goods once, after the full time", async () => {
    const player = await createPlayer({ [ore]: 30 });
    const idempotencyKey = randomUUID();
    await Promise.all([
      start(player, { runs: 4, idempotencyKey }),
      start(player, { runs: 4, idempotencyKey }),
    ]);
    expect(await count(player.playerId, ore)).toBe(10);
    await expect(start(player)).rejects.toMatchObject({ code: "SHIP_BUSY" });
    await expect(start(player, { runs: 2, idempotencyKey })).rejects.toMatchObject({
      code: "IDEMPOTENCY_CONFLICT",
    });
    advance(plate.seconds * 4 - 1);
    await crafting.settle();
    expect(await count(player.playerId, plate.itemId)).toBe(0);
    advance(1);
    // Two processes sweep at the same time.
    await Promise.all([crafting.settle(), crafting.settle(), crafting.settle(player.playerId)]);
    expect(await count(player.playerId, plate.itemId)).toBe(4);
    expect(await job(player.playerId)).toMatchObject({ status: "finished", delivered: 4 });
    expect((await galaxy.getNotificationFeed(player.playerId, 5)).notifications).toMatchObject([
      { type: "crafting.finished", itemName: "Metallplatte", quantity: 4, shipName: "Pioneer" },
    ]);
  });

  it("changes nothing when materials, module or station are missing", async () => {
    const player = await createPlayer({ [ore]: 100, "component.circuit": 1 });
    // The first material is present, the second is not: nothing may be consumed.
    await expect(start(player, { recipeId: "titanium-alloy" })).rejects.toMatchObject({
      code: "INSUFFICIENT_ITEMS",
    });
    await expect(start(player, { recipeId: "circuit" })).rejects.toMatchObject({
      code: "INSUFFICIENT_ITEMS",
    });
    await expect(start(player, { place: "ship" })).rejects.toMatchObject({
      code: "MODULE_REQUIRED",
    });
    await expect(start(player, { runs: craftingConfig.maxRuns + 1 })).rejects.toMatchObject({
      statusCode: 400,
    });
    await expect(start({ ...player, playerId: randomUUID() })).rejects.toMatchObject({
      code: "SHIP_NOT_FOUND",
    });
    await sql`UPDATE ship_positions SET location = location || '{"systemId":"sys_far"}'::jsonb
      WHERE ship_id = ${player.shipId}`;
    expect((await crafting.overview(player.playerId)).ships[0]!.places).toEqual([]);
    await expect(start(player)).rejects.toMatchObject({ code: "NOT_DOCKED" });
    expect(await count(player.playerId, ore)).toBe(100);
  });

  it("keeps the ship at the station and waits for room in the hold", async () => {
    const player = await createPlayer({ [ore]: 100 });
    await start(player, { runs: 20 });
    const { x, y, z } = { x: 0, y: 0, z: 0 };
    const here = (await travel.overview(player.playerId)).ships[0]!.location.systemId;
    const target = galaxy.previewSector({ x, y, z }).systems.find((entry) => entry.id !== here)!;
    const { graphRevision } = await travel.preview(
      player.playerId,
      player.shipId,
      { x, y, z },
      target.id,
    );
    const depart = {
      playerId: player.playerId,
      shipId: player.shipId,
      sector: { x, y, z },
      systemId: target.id,
      speedFactor: 1,
      graphRevision,
      idempotencyKey: randomUUID(),
    };
    await expect(travel.start(depart)).rejects.toMatchObject({ code: "SHIP_BUSY" });
    // 185 units of ore leave 1.5 t of the 20 t hold, which is room for three plates.
    await add(player.playerId, ore, 185);
    advance(plate.seconds * 20);
    await crafting.settle();
    expect(await job(player.playerId)).toMatchObject({ status: "running", delivered: 3 });
    const { id, stacks } = await hold(player.playerId);
    const oreStack = stacks.find((stack) => stack.itemId === ore)!;
    const [personal] = await storage.list(
      player.playerId,
      (await ships.overview(player.playerId)).ships,
    );
    await inventory.transfer(
      id,
      personal!.id,
      { type: "player", id: player.playerId },
      oreStack.id,
      80,
      randomUUID(),
    );
    await crafting.settle();
    expect(await job(player.playerId)).toMatchObject({ status: "finished", delivered: 20 });
    expect(await count(player.playerId, plate.itemId)).toBe(20);
    // The plates make the ship heavier, so the route has to be calculated again.
    await expect(travel.start(depart)).rejects.toMatchObject({ code: "ROUTE_STALE" });
    const loaded = await travel.preview(player.playerId, player.shipId, { x, y, z }, target.id);
    await travel.start({ ...depart, graphRevision: loaded.graphRevision });
  });

  it("crafts aboard with a workshop, slower but independent of stations", async () => {
    const player = await createPlayer({});
    await sql`UPDATE player_states SET state = jsonb_set(
      jsonb_set(state, '{ships,0,class}', '"courier"'), '{ships,0,modules,utility}',
      '"fabricator"') WHERE player_id = ${player.playerId}`;
    await add(player.playerId, ore, 5);
    await sql`UPDATE ship_positions SET location = location || '{"systemId":"sys_far"}'::jsonb
      WHERE ship_id = ${player.shipId}`;
    expect((await crafting.overview(player.playerId)).ships[0]!.places).toEqual(["ship"]);
    await start(player, { place: "ship" });
    await expect(
      shipyard.removeModule(player.playerId, player.shipId, "utility"),
    ).rejects.toMatchObject({ code: "SHIP_BUSY" });
    advance(plate.seconds);
    expect(await job(player.playerId)).toMatchObject({ status: "running" });
    advance(plate.seconds * (craftingConfig.shipDurationFactor - 1));
    expect(await job(player.playerId)).toMatchObject({ status: "finished" });
    await shipyard.removeModule(player.playerId, player.shipId, "utility");
    expect(await count(player.playerId, "module.fabricator")).toBe(1);
  });

  it("serves crafting over HTTP", async () => {
    const player = await createPlayer({ [ore]: 5 });
    const email = "crafting-" + player.playerId + "@example.invalid";
    await sql`INSERT INTO accounts
      (id, email, player_name, password_hash, status, email_verified_at)
      VALUES (${player.playerId}::uuid, ${email}, ${"Crf" + player.playerId.slice(0, 12)},
        ${await hashPassword(password)}, 'active', now())`;
    await sql`INSERT INTO account_roles (account_id, role)
      VALUES (${player.playerId}::uuid, 'player')`;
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
    expect((await fetch(baseUrl + "/api/crafting")).status).toBe(401);
    const body = JSON.stringify({
      shipId: player.shipId,
      recipeId: plate.id,
      place: "station",
      runs: 1,
      idempotencyKey: randomUUID(),
    });
    const send = (sent: Record<string, string>) =>
      fetch(baseUrl + "/api/crafting/start", { method: "POST", headers: sent, body });
    const withoutCsrf = { "content-type": headers["content-type"], cookie: headers.cookie };
    expect((await send(withoutCsrf)).status).toBe(403);
    const response = await send(headers);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      ships: [{ job: { status: "running", quantity: 1 }, materials: {} }],
    });
  });
});
