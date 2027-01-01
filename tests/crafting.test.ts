import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import postgres, { type Sql } from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hashPassword } from "../src/server/accounts/crypto.js";
import { createApplication } from "../src/server/app.js";
import {
  blueprintRecipes,
  blueprintsAt,
  foundBlueprint,
  qualityConfig,
  rollResults,
} from "../src/server/crafting/blueprints.js";
import { planCrafting } from "../src/shared/crafting.js";
import { ResearchService } from "../src/server/research/service.js";
import { milestoneState } from "../src/client/views/researchModel.js";
import {
  effectiveLevels,
  personalTechnologies,
  researchConfig,
} from "../src/server/research/network.js";
import type { FactionService } from "../src/server/factions/service.js";
import { craftingConfig, recipes } from "../src/server/crafting/recipes.js";
import { CraftingService } from "../src/server/crafting/service.js";
import type { InventoryService } from "../src/server/inventory/service.js";
import type { PlayerStorageService } from "../src/server/inventory/storage.js";
import { tradeConfig, type TradeService } from "../src/server/market/trade.js";
import type { TravelService } from "../src/server/navigation/travel.js";
import { runMigrations } from "../src/server/persistence/migrate.js";
import { shipModules, type PersonalShipService } from "../src/server/ships/service.js";
import { resaleConfig, type ShipyardService } from "../src/server/ships/shipyard.js";
import type { GalaxyWorldService } from "../src/server/world/service.js";

const plate = recipes.find((recipe) => recipe.id === "metal-plate")!;
const ore = "resource.iron-ore";

describe("recipes", () => {
  it("cost at least as much in raw materials as a used module brings", () => {
    // Selling crafted modules with a ship should not pay better than selling the materials.
    const value = (itemId: string): number => {
      const price = tradeConfig.stationPrices[itemId];
      if (price !== undefined) return price / 100;
      if (itemId === "discovery.artifact") return 0;
      const recipe = [...recipes, ...blueprintRecipes].find((entry) => entry.itemId === itemId)!;
      const materials = Object.entries(recipe.materials);
      return materials.reduce((sum, [id, count]) => sum + value(id) * count, 0) / recipe.output;
    };
    for (const module of shipModules.filter(
      (entry) => entry.cost > 0 && entry.quality !== "faction",
    )) {
      expect(value("module." + module.id), module.id).toBeGreaterThanOrEqual(
        module.cost * resaleConfig.share,
      );
    }
  });

  it("improves modules by chance and leaves other goods alone", () => {
    const recipe = recipes.find((entry) => entry.id === "ion-drive")!;
    const rolls = [0.005, 0.05, 0.5];
    expect(rollResults(recipe, 3, 0, () => rolls.shift()!)).toEqual([
      { itemId: "module.ion-drive", quantity: 1 },
      { itemId: "module.ion-drive.fine", quantity: 1 },
      { itemId: "module.ion-drive.superior", quantity: 1 },
    ]);
    // The same roll is not enough without the research.
    expect(rollResults(recipe, 1, 0, () => 0.2)[0]!.itemId).toBe("module.ion-drive");
    expect(rollResults(recipe, 1, 5, () => 0.2)[0]!.itemId).toBe("module.ion-drive.fine");
    expect(rollResults(plate, 4, 5, () => 0)).toEqual([{ itemId: plate.itemId, quantity: 4 }]);
  });

  it("plans missing parts and counts what is left over", () => {
    const wheel = { itemId: "wheel", output: 4, seconds: 10, materials: { ore: 2 } };
    const cart = { itemId: "cart", output: 1, seconds: 60, materials: { wheel: 6, ore: 1 } };
    expect(planCrafting(cart, 1, { ore: 5, wheel: 1 }, [wheel])).toEqual({
      materials: { ore: 5, wheel: 1 },
      missing: {},
      parts: { wheel: 8 },
      leftovers: { wheel: 3 },
      seconds: 80,
    });
    expect(planCrafting(cart, 1, { ore: 5, wheel: 1 }, []).missing).toEqual({ wheel: 5 });
    expect(planCrafting(cart, 1, {}, [wheel]).missing).toEqual({ ore: 5 });
  });

  it("finds blueprints of every rarity", () => {
    const found = Array.from({ length: 200 }, (_, index) => foundBlueprint(index / 200));
    expect(new Set(found)).toEqual(new Set(blueprintRecipes));
    expect(foundBlueprint(1).rarity).toBe("unique");
    for (const { rarity } of blueprintsAt("sys_any")) expect(rarity).not.toBe("unique");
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
  let research: ResearchService;
  /** Common results, unless a test wants something else. */
  let roll = 1;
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
    crafting = new CraftingService(
      sql,
      ships,
      storage,
      inventory,
      trade,
      () => clock,
      () => roll,
    );
    const factions = app.modules.resolve<FactionService>("factions.service");
    research = new ResearchService(sql, inventory, trade, factions, () => clock);
  });

  afterAll(async () => {
    await app?.close();
    await admin?.unsafe("DROP DATABASE IF EXISTS " + databaseName + " WITH (FORCE)");
    await admin?.end({ timeout: 5 });
  });

  it("knows an item definition for every product and material", async () => {
    const rows = await sql<Array<{ item_id: string }>>`SELECT item_id FROM item_definitions`;
    const known = rows.map((row) => row.item_id);
    for (const recipe of [...recipes, ...blueprintRecipes]) {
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
    await expect(start(player, { runs: 2, idempotencyKey })).rejects.toMatchObject({
      code: "IDEMPOTENCY_CONFLICT",
    });
    // Some stations work faster. The time is rounded nowhere, so this is exact.
    const { ships: views } = await crafting.overview(player.playerId);
    advance(plate.seconds * 4 * views[0]!.stationDurationFactor - 1);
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

  it("delivers better modules, which only workshops make", async () => {
    const player = await createPlayer({ "component.metal-plate": 5, "component.circuit": 1 });
    roll = 0;
    await start(player, { recipeId: "ion-drive" });
    roll = 1;
    expect(await job(player.playerId)).toMatchObject({ status: "running", refined: 0 });
    advance(300);
    expect(await job(player.playerId)).toMatchObject({ status: "finished", refined: 1 });
    const { playerId, shipId } = player;
    await shipyard.installModule(playerId, shipId, "ion-drive.superior");
    expect((await ships.overview(playerId)).ships[0]!.modules.drive).toBe("ion-drive.superior");
    await expect(
      shipyard.buyModule({
        playerId,
        shipId,
        moduleId: "ion-drive.superior",
        idempotencyKey: randomUUID(),
      }),
    ).rejects.toMatchObject({ code: "MODULE_NOT_FOR_SALE" });
  });

  it("teaches recipes with blueprints and sells them only once per command", async () => {
    const player = await createPlayer({ "blueprint.ion-drive.fine": 2 });
    const { playerId, shipId } = player;
    const recipeId = "ion-drive.fine";
    await expect(start(player, { recipeId })).rejects.toMatchObject({ code: "BLUEPRINT_REQUIRED" });
    await expect(research.learn(playerId, shipId, "railgun.fine")).rejects.toMatchObject({
      code: "INSUFFICIENT_ITEMS",
    });
    await Promise.all([1, 2].map(() => research.learn(playerId, shipId, recipeId)));
    // The second copy is not lost.
    expect(await count(playerId, "blueprint.ion-drive.fine")).toBe(1);
    expect((await research.overview(playerId)).blueprints).toMatchObject([{ recipeId }]);
    await add(playerId, "component.metal-plate", 8);
    await add(playerId, "component.circuit", 2);
    await start(player, { recipeId });
    advance(450);
    await crafting.settle();
    expect(await count(playerId, "module.ion-drive.fine")).toBe(1);

    const { stations } = await research.overview(playerId);
    const costly = stations[0]!.offers.find((offer) => offer.rarity === "very-rare")!;
    const buy = (id: string, idempotencyKey = randomUUID()) =>
      research.buyBlueprint({ playerId, shipId, recipeId: id, idempotencyKey });
    await expect(buy(costly.recipeId)).rejects.toMatchObject({ code: "REPUTATION_REQUIRED" });
    await expect(buy("phantom-drive")).rejects.toMatchObject({ code: "BLUEPRINT_NOT_FOUND" });
    await sql`UPDATE currency_accounts SET balance_minor_units = 10000000
      WHERE owner_type = 'player' AND owner_id = ${playerId}`;
    const offer = stations[0]!.offers.find((entry) => entry.rarity === "rare")!;
    const owned = await count(playerId, "blueprint." + offer.recipeId);
    const key = randomUUID();
    await Promise.all([buy(offer.recipeId, key), buy(offer.recipeId, key)]);
    expect(await count(playerId, "blueprint." + offer.recipeId)).toBe(owned + 1);
    expect((await research.overview(playerId)).balanceMinorUnits).toBe(
      String(10_000_000 - Number(offer.priceMinorUnits)),
    );
    expect(qualityConfig.blueprintPrice.rare).toBeGreaterThan(1);
  });

  it("researches one topic at a time, faster in the own focus", async () => {
    const player = await createPlayer({ "component.metal-plate": 20, "component.circuit": 20 });
    const { playerId, shipId } = player;
    const begin = (technology: string, idempotencyKey = randomUUID()) =>
      research.start({ playerId, technology, shipId, idempotencyKey });
    await expect(begin("precision")).rejects.toMatchObject({ code: "TECHNOLOGY_REQUIRED" });
    await expect(research.specialize(playerId, "magic")).rejects.toMatchObject({ statusCode: 400 });
    await research.specialize(playerId, "production");
    const key = randomUUID();
    await Promise.all([begin("materials", key), begin("materials", key)]);
    const { credits, seconds, materials } = personalTechnologies.materials.cost;
    const during = await research.overview(playerId);
    expect(during.running).toMatchObject({ technology: "materials", level: 1 });
    expect(during.balanceMinorUnits).toBe(
      String(Number(tradeConfig.startingBalance) - credits * 100),
    );
    expect(await count(playerId, "component.metal-plate")).toBe(
      20 - materials["component.metal-plate"]!,
    );
    await expect(begin("geology")).rejects.toMatchObject({ code: "RESEARCH_RUNNING" });
    await expect(research.specialize(playerId, "resources")).rejects.toMatchObject({
      code: "RESEARCH_RUNNING",
    });
    advance(seconds * 0.75 - 1);
    expect((await research.overview(playerId)).running).not.toBeNull();
    advance(1);
    expect((await research.overview(playerId)).technologies[0]).toMatchObject({ level: 1 });
    expect(await effectiveLevels(sql, { type: "player", id: playerId })).toMatchObject({
      materials: 1,
      mining: 0,
    });
    expect((await galaxy.getNotificationFeed(playerId, 5)).notifications[0]).toMatchObject({
      type: "research.finished",
      technology: "materials",
      level: 1,
    });
    const drive = (await crafting.overview(playerId)).recipes.find(({ id }) => id === "ion-drive")!;
    expect(drive.seconds).toBeLessThan(300);
  });

  it("queues jobs, makes missing parts and gives materials back", async () => {
    const drive = recipes.find((entry) => entry.id === "ion-drive")!;
    const player = await createPlayer({ [ore]: 100, "resource.crystal": 20 });
    const need = plate.materials[ore]!;
    for (let index = 0; index < craftingConfig.maxJobs; index += 1) await start(player);
    await expect(start(player)).rejects.toMatchObject({ code: "SHIP_BUSY" });
    const view = async () => (await crafting.overview(player.playerId)).ships[0]!;
    const { job: first, waiting } = await view();
    expect(waiting).toHaveLength(craftingConfig.maxJobs - 1);
    expect(waiting[0]!.startedAt).toBe(first!.finishesAt);
    expect(await count(player.playerId, ore)).toBe(100 - need * craftingConfig.maxJobs);
    // A waiting job returns everything and the later ones move forward.
    await crafting.cancel(player.playerId, waiting[0]!.id);
    expect(await count(player.playerId, ore)).toBe(100 - need * (craftingConfig.maxJobs - 1));
    expect((await view()).waiting[0]!.startedAt).toBe(first!.finishesAt);
    // Half of the time is over, so half of the materials are used up.
    advance((Date.parse(first!.finishesAt) - Date.parse(first!.startedAt)) / 2_000);
    await crafting.cancel(player.playerId, first!.id);
    expect(await count(player.playerId, ore)).toBe(
      100 - need * (craftingConfig.maxJobs - 1) + Math.floor(need / 2),
    );
    expect((await view()).job!.startedAt).toBe(clock.toISOString());
    advance(plate.seconds * craftingConfig.maxJobs);
    await crafting.settle();
    expect((await view()).waiting).toEqual([]);
    expect(await count(player.playerId, plate.itemId)).toBe(
      plate.output * (craftingConfig.maxJobs - 2),
    );
    await expect(crafting.cancel(player.playerId, (await view()).job!.id)).rejects.toMatchObject({
      code: "JOB_FINISHED",
    });

    const builder = await createPlayer({ [ore]: 120, "resource.crystal": 30 });
    const wanted = { recipeId: drive.id };
    await expect(start(builder, wanted)).rejects.toMatchObject({ code: "INSUFFICIENT_ITEMS" });
    await start(builder, { ...wanted, withParts: true });
    advance(86_400);
    await crafting.settle();
    expect(await count(builder.playerId, "module.ion-drive")).toBe(1);
  });

  it("allows longer queues and larger series after enough research", async () => {
    const { every, craftingJobs, craftingRuns } = researchConfig.milestones;
    const player = await createPlayer({ [ore]: 125 });
    const runs = craftingConfig.maxRuns + craftingRuns;
    await expect(start(player, { runs })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    for (const technology of ["materials", "precision"]) {
      await sql`INSERT INTO player_research
        (player_id, technology, level, idempotency_key, started_at, finishes_at, completed)
        VALUES (${player.playerId}::uuid, ${technology}, ${every}, ${randomUUID()}, now(), now(),
          true)`;
    }
    expect(await crafting.overview(player.playerId)).toMatchObject({
      maxRuns: runs,
      maxJobs: craftingConfig.maxJobs + craftingJobs,
    });
    // Enough for the series, which uses up the materials of 25 plates.
    await start(player, { runs });
    await sql`DELETE FROM crafting_jobs WHERE player_id = ${player.playerId}`;
    await add(player.playerId, ore, 50);
    for (let index = 0; index < craftingConfig.maxJobs + craftingJobs; index += 1) {
      await start(player);
    }
    await expect(start(player)).rejects.toMatchObject({ code: "SHIP_BUSY" });
  });

  it("shows which level brings the next milestone", () => {
    const milestones = { ...researchConfig.milestones, every: 5, bareMining: 0.5 };
    const state = (technology: "materials" | "mining" | "cartography", level: number) =>
      milestoneState(technology, level, milestones);
    expect(state("materials", 4)).toEqual({ reached: 0, nextLevel: 5 });
    expect(state("materials", 12)).toEqual({ reached: 2, nextLevel: 15 });
    expect(state("mining", 10)).toEqual({ reached: 2, nextLevel: null });
    expect(state("cartography", 30)).toEqual({ reached: 1, nextLevel: null });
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
