import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import postgres, { type Sql } from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hashPassword } from "../src/server/accounts/crypto.js";
import { createApplication } from "../src/server/app.js";
import type { InventoryService } from "../src/server/inventory/service.js";
import type { PlayerStorageService } from "../src/server/inventory/storage.js";
import { tradeConfig } from "../src/server/market/trade.js";
import { runMigrations } from "../src/server/persistence/migrate.js";
import type { LoadoutService } from "../src/server/ships/loadouts.js";
import {
  hasDeepScanner,
  shipModules,
  type ManagedShip,
  type PersonalShipService,
} from "../src/server/ships/service.js";
import {
  resaleConfig,
  resaleValue,
  shipPrices,
  type ShipyardService,
} from "../src/server/ships/shipyard.js";

const databaseUrl = process.env.DATABASE_URL;
const integration = databaseUrl ? describe : describe.skip;
const password = "Shipyard-Api-Password-2026!";

integration("shipyard", () => {
  // The account tests require a database without accounts, so this suite uses its own.
  const databaseName = "shipyard_" + randomUUID().replaceAll("-", "");
  const admin = databaseUrl ? postgres(databaseUrl, { max: 1, onnotice: () => undefined }) : null;
  let app: ReturnType<typeof createApplication>;
  let baseUrl = "";
  let sql: Sql;
  let ships: PersonalShipService;
  let shipyard: ShipyardService;
  let loadouts: LoadoutService;
  let inventory: InventoryService;
  let storage: PlayerStorageService;

  async function createPlayer(credits?: number) {
    const playerId = randomUUID();
    const shipId = (await ships.get(playerId)).id;
    await shipyard.overview(playerId);
    if (credits !== undefined) {
      await sql`UPDATE currency_accounts SET balance_minor_units = ${String(credits * 100)}
        WHERE owner_type = 'player' AND owner_id = ${playerId}`;
    }
    return { playerId, shipId };
  }
  const credits = async (playerId: string) =>
    Number((await shipyard.overview(playerId)).balanceMinorUnits) / 100;
  const ship = async (playerId: string, index = 0): Promise<ManagedShip> =>
    (await ships.overview(playerId)).ships[index]!;
  const hold = async (playerId: string, index = 0) =>
    (await storage.list(playerId, (await ships.overview(playerId)).ships))[index + 1]!;
  const key = () => randomUUID();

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
    shipyard = app.modules.resolve<ShipyardService>("ships.shipyard");
    loadouts = app.modules.resolve<LoadoutService>("ships.loadouts");
    inventory = app.modules.resolve<InventoryService>("inventory.service");
    storage = app.modules.resolve<PlayerStorageService>("inventory.storage");
  });

  afterAll(async () => {
    await app?.close();
    await admin?.unsafe("DROP DATABASE IF EXISTS " + databaseName + " WITH (FORCE)");
    await admin?.end({ timeout: 5 });
  });

  it("has an item definition for every module that costs money", async () => {
    const items = await sql<Array<{ item_id: string }>>`SELECT item_id FROM item_definitions
      WHERE category = 'equipment'`;
    expect(items.map((item) => item.item_id).sort()).toEqual(
      shipModules
        .filter((module) => module.cost > 0)
        .map((module) => "module." + module.id)
        .sort(),
    );
  });

  it("charges a module once and moves it between hold and slot", async () => {
    const { playerId, shipId } = await createPlayer();
    const order = { playerId, shipId, moduleId: "ion-drive", idempotencyKey: key() };
    await Promise.all([shipyard.buyModule(order), shipyard.buyModule(order)]);
    const price = shipModules.find((module) => module.id === "ion-drive")!.cost;
    expect(await credits(playerId)).toBe(Number(tradeConfig.startingBalance) / 100 - price);
    expect((await shipyard.overview(playerId)).storedModules[shipId]).toEqual(["ion-drive"]);

    await Promise.all([
      shipyard.installModule(playerId, shipId, "ion-drive"),
      shipyard.installModule(playerId, shipId, "ion-drive"),
    ]);
    expect((await ship(playerId)).modules.drive).toBe("ion-drive");
    expect((await hold(playerId)).stacks).toEqual([]);
    await Promise.all([
      shipyard.removeModule(playerId, shipId, "drive"),
      shipyard.removeModule(playerId, shipId, "drive"),
    ]);
    expect((await ship(playerId)).modules.drive).toBeNull();
    expect((await hold(playerId)).stacks).toMatchObject([
      { itemId: "module.ion-drive", quantity: 1 },
    ]);
    // Every change of the equipment is kept, and only its owner sees it.
    const history = await shipyard.configurations(playerId, shipId);
    expect(history.map(({ version, modules }) => [version, modules.drive])).toEqual([
      [3, null],
      [2, "ion-drive"],
      [1, history[2]!.modules.drive],
    ]);
    await expect(
      shipyard.configurations((await createPlayer()).playerId, shipId),
    ).rejects.toMatchObject({ code: "SHIP_NOT_FOUND" });
  });

  it("never turns free basic equipment into goods", async () => {
    const { playerId, shipId } = await createPlayer();
    await shipyard.installModule(playerId, shipId, "mining-laser");
    await shipyard.installModule(playerId, shipId, "gas-collector");
    await shipyard.removeModule(playerId, shipId, "utility");
    expect((await hold(playerId)).stacks).toEqual([]);
    await expect(
      shipyard.buyModule({ playerId, shipId, moduleId: "mining-laser", idempotencyKey: key() }),
    ).rejects.toMatchObject({ code: "MODULE_IS_FREE" });
  });

  it("rejects modules that are missing, unaffordable or incompatible", async () => {
    const { playerId, shipId } = await createPlayer(1_000);
    await expect(shipyard.installModule(playerId, shipId, "ion-drive")).rejects.toMatchObject({
      code: "MODULE_NOT_OWNED",
    });
    const buy = (moduleId: string) =>
      shipyard.buyModule({ playerId, shipId, moduleId, idempotencyKey: key() });
    await buy("cargo-expander");
    await expect(shipyard.installModule(playerId, shipId, "cargo-expander")).rejects.toMatchObject({
      code: "MODULE_INCOMPATIBLE",
    });
    expect((await shipyard.overview(playerId)).storedModules[shipId]).toEqual(["cargo-expander"]);
    await sql`UPDATE currency_accounts SET balance_minor_units = 100
      WHERE owner_type = 'player' AND owner_id = ${playerId}`;
    await expect(buy("ion-drive")).rejects.toMatchObject({ code: "INSUFFICIENT_FUNDS" });
    expect((await hold(playerId)).stacks).toHaveLength(1);
  });

  it("gives larger ships second slots, but no second copy of a module without values", async () => {
    const { playerId, shipId } = await createPlayer(100_000);
    const order = (shipClass: "frigate" | "explorer", name: string) =>
      shipyard.buyShip({
        playerId,
        deliveryShipId: shipId,
        shipClass,
        name,
        idempotencyKey: key(),
      });
    await order("frigate", "Bastion");
    await order("explorer", "Kundschafter");
    const [, frigate, explorer] = (await ships.overview(playerId)).ships;
    expect(hasDeepScanner(explorer!)).toBe(true);
    expect(hasDeepScanner(frigate!)).toBe(false);

    const get = async (moduleId: string, copies = 1) => {
      for (let copy = 0; copy < copies; copy++) {
        await shipyard.buyModule({
          playerId,
          shipId: frigate!.id,
          moduleId,
          idempotencyKey: key(),
        });
      }
    };
    await get("shield-booster", 2);
    await shipyard.installModule(playerId, frigate!.id, "shield-booster");
    await shipyard.installModule(playerId, frigate!.id, "shield-booster");
    const boosted = await ship(playerId, 1);
    expect(boosted.modules).toMatchObject({
      utility: "shield-booster",
      utility2: "shield-booster",
    });
    expect(boosted.maxShield).toBe(frigate!.maxShield + 50);
    await shipyard.installModule(playerId, frigate!.id, "mining-laser", "utility");
    await expect(
      shipyard.installModule(playerId, frigate!.id, "mining-laser", "utility2"),
    ).rejects.toMatchObject({ code: "MODULE_DUPLICATE" });
    await expect(
      shipyard.installModule(playerId, frigate!.id, "mining-laser", "weapon2"),
    ).rejects.toMatchObject({ code: "MODULE_INCOMPATIBLE" });
    await expect(
      shipyard.installModule(playerId, shipId, "mining-laser", "utility2"),
    ).rejects.toMatchObject({ code: "MODULE_INCOMPATIBLE" });
  });

  it("saves sets of modules and fits them completely or not at all", async () => {
    const { playerId, shipId } = await createPlayer(5_000);
    for (const moduleId of ["ion-drive", "shield-booster"]) {
      await shipyard.buyModule({ playerId, shipId, moduleId, idempotencyKey: key() });
      await shipyard.installModule(playerId, shipId, moduleId);
    }
    const full = (await ship(playerId)).modules;
    await loadouts.save(playerId, shipId, " Schutz ");
    await shipyard.removeModule(playerId, shipId, "drive");
    await shipyard.installModule(playerId, shipId, "mining-laser");
    const mining = (await ship(playerId)).modules;
    await loadouts.save(playerId, shipId, "Abbau");
    const sets = (await loadouts.list(playerId)).loadouts;
    expect(sets.map((set) => set.name)).toEqual(["Abbau", "Schutz"]);

    await loadouts.apply(playerId, shipId, sets[1]!.id);
    expect((await ship(playerId)).modules).toEqual(full);
    expect((await hold(playerId)).stacks).toEqual([]);
    await loadouts.apply(playerId, shipId, sets[0]!.id);
    expect((await ship(playerId)).modules).toEqual(mining);

    // Without one of its modules the set changes nothing.
    await sql`DELETE FROM inventory_stacks WHERE item_id = 'module.ion-drive'
      AND container_id = ${(await hold(playerId)).id}::uuid`;
    await expect(loadouts.apply(playerId, shipId, sets[1]!.id)).rejects.toMatchObject({
      code: "MODULE_NOT_OWNED",
    });
    expect((await ship(playerId)).modules).toEqual(mining);
    expect((await hold(playerId)).stacks).toHaveLength(1);

    const other = await createPlayer();
    await expect(loadouts.apply(other.playerId, other.shipId, sets[0]!.id)).rejects.toMatchObject({
      code: "LOADOUT_NOT_FOUND",
    });
    await loadouts.remove(other.playerId, sets[0]!.id);
    expect((await loadouts.list(playerId)).loadouts).toHaveLength(2);
    await loadouts.remove(playerId, sets[0]!.id);
    expect((await loadouts.list(playerId)).loadouts).toHaveLength(1);
    await expect(loadouts.save(playerId, shipId, "  ")).rejects.toMatchObject({
      code: "INVALID_NAME",
    });
  });

  it("paints own ships and keeps the paint after a refit", async () => {
    const { playerId, shipId } = await createPlayer();
    const paint = { colour: "crimson", pattern: "stripe" };
    await ships.paint(playerId, shipId, paint);
    await shipyard.installModule(playerId, shipId, "gas-collector");
    expect((await ship(playerId)).paint).toEqual(paint);
    await expect(
      ships.paint(playerId, shipId, { colour: "constructor", pattern: "plain" }),
    ).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    await expect(ships.paint((await createPlayer()).playerId, shipId, paint)).rejects.toMatchObject(
      { code: "SHIP_NOT_FOUND" },
    );
  });

  it("delivers one ship per order, next to the docked ship", async () => {
    const { playerId, shipId } = await createPlayer(shipPrices.courier + 500);
    const order = {
      playerId,
      deliveryShipId: shipId,
      shipClass: "courier" as const,
      name: "Lastesel",
      idempotencyKey: key(),
    };
    await Promise.all([shipyard.buyShip(order), shipyard.buyShip(order)]);
    expect((await ships.overview(playerId)).ships.map((entry) => entry.name)).toEqual([
      "Pioneer",
      "Lastesel",
    ]);
    expect(await credits(playerId)).toBe(500);
    const positions = await sql<Array<{ system: string }>>`
      SELECT location->>'systemId' AS system FROM ship_positions WHERE player_id = ${playerId}`;
    expect(positions).toHaveLength(2);
    expect(positions[0]!.system).toBe(positions[1]!.system);
    await expect(shipyard.buyShip({ ...order, idempotencyKey: key() })).rejects.toMatchObject({
      code: "INSUFFICIENT_FUNDS",
    });
    await expect(
      shipyard.buyShip({ ...order, shipClass: "scout", name: "pioneer", idempotencyKey: key() }),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(await credits(playerId)).toBe(500);
  });

  it("sells a ship with its modules once and never the last one", async () => {
    const { playerId, shipId } = await createPlayer(shipPrices.courier);
    const sell = (id: string, idempotencyKey = key()) =>
      shipyard.sellShip({ playerId, shipId: id, idempotencyKey });
    await expect(sell(shipId)).rejects.toMatchObject({ code: "LAST_SHIP" });
    const buy = (name: string, shipClass: "scout" | "courier") =>
      shipyard.buyShip({
        playerId,
        deliveryShipId: shipId,
        shipClass,
        name,
        idempotencyKey: key(),
      });
    await buy("Lastesel", "courier");
    const { id } = await ship(playerId, 1);
    const actor = { type: "player" as const, id: playerId };
    const container = await hold(playerId, 1);
    await inventory.add(container.id, actor, "module.ion-drive", 1, key());
    await expect(sell(id)).rejects.toMatchObject({ code: "HOLD_NOT_EMPTY" });
    await shipyard.installModule(playerId, id, "ion-drive");

    // The personal inventory cannot jump to a ship in another system.
    await sql`UPDATE ship_positions SET location = location || '{"systemId":"sys_far"}'::jsonb
      WHERE ship_id = ${id}`;
    await expect(sell(id)).rejects.toMatchObject({ code: "NOT_DOCKED" });
    await expect(sell(shipId)).rejects.toMatchObject({ code: "NOT_CO_LOCATED" });
    await sql`UPDATE ship_positions SET location = (
      SELECT location FROM ship_positions WHERE ship_id = ${shipId}) WHERE ship_id = ${id}`;

    const value = resaleValue(await ship(playerId, 1));
    expect(value).toBe((shipPrices.courier + 120) * resaleConfig.share);
    const saleKey = key();
    const beforeSale = (await ships.overview(playerId)).ships;
    await Promise.all([sell(id, saleKey), sell(id, saleKey)]);
    // A request that read the ships before the sale gets no access to the sold hold.
    expect(await storage.list(playerId, beforeSale)).toHaveLength(2);
    expect((await ships.overview(playerId)).ships.map((entry) => entry.id)).toEqual([shipId]);
    expect(await credits(playerId)).toBe(value);
    await expect(inventory.get(container.id, actor)).rejects.toMatchObject({ statusCode: 403 });

    // A later purchase must not inherit the identity of the sold ship.
    await buy("Nachfolger", "scout");
    expect((await ship(playerId, 1)).id).not.toBe(id);
    expect((await hold(playerId, 1)).stacks).toEqual([]);
  });

  it("changes the hold size with the cargo expander and protects its contents", async () => {
    const { playerId, shipId } = await createPlayer(20_000);
    await shipyard.buyShip({
      playerId,
      deliveryShipId: shipId,
      shipClass: "courier",
      name: "Frachter",
      idempotencyKey: key(),
    });
    const courier = await ship(playerId, 1);
    await shipyard.buyModule({
      playerId,
      shipId: courier.id,
      moduleId: "cargo-expander",
      idempotencyKey: key(),
    });
    await shipyard.installModule(playerId, courier.id, "cargo-expander");
    expect((await ship(playerId, 1)).cargoCapacity).toBe(courier.cargoCapacity + 12);
    const expanded = await hold(playerId, 1);
    expect(expanded.capacityWeightGrams).toBe((courier.cargoCapacity + 12) * 1_000_000);
    // 40 t of ore do not fit into the 32 t hold without the expander.
    await inventory.add(
      expanded.id,
      { type: "player", id: playerId },
      "resource.iron-ore",
      400,
      "shipyard-seed-" + randomUUID(),
    );
    await expect(shipyard.removeModule(playerId, courier.id, "cargo")).rejects.toMatchObject({
      code: "CAPACITY_EXCEEDED",
    });
    expect((await hold(playerId, 1)).capacityWeightGrams).toBe(expanded.capacityWeightGrams);
    expect((await ship(playerId, 1)).modules.cargo).toBe("cargo-expander");
  });

  it("serves only docked ships and requires a session", async () => {
    const { playerId, shipId } = await createPlayer(5_000);
    expect((await fetch(baseUrl + "/api/shipyard")).status).toBe(401);
    const email = "shipyard-" + playerId + "@example.invalid";
    await sql`INSERT INTO accounts
      (id, email, player_name, password_hash, status, email_verified_at)
      VALUES (${playerId}::uuid, ${email}, ${"Yrd" + playerId.slice(0, 12)},
        ${await hashPassword(password)}, 'active', now())`;
    await sql`INSERT INTO account_roles (account_id, role) VALUES (${playerId}::uuid, 'player')`;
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
    const send = async (method: string, path: string, body: unknown) =>
      (await fetch(baseUrl + path, { method, headers, body: JSON.stringify(body) })).status;
    const module = { shipId, moduleId: "ion-drive" };
    expect(await send("POST", "/api/shipyard/modules", { ...module, idempotencyKey: key() })).toBe(
      200,
    );
    expect(await send("PUT", "/api/ships/modules", module)).toBe(200);
    expect(await send("DELETE", "/api/ships/modules", { shipId, slot: "drive" })).toBe(200);
    expect(await send("DELETE", "/api/ships/modules", { shipId, slot: "engine" })).toBe(400);
    expect(
      await send("PUT", "/api/ships/modules", { shipId, moduleId: "ion-drive", slot: "x" }),
    ).toBe(400);
    expect(await send("POST", "/api/ships/loadouts", { shipId, name: "Reise" })).toBe(200);
    expect(await send("DELETE", "/api/ships/loadouts", { loadoutId: "x" })).toBe(400);
    expect(
      await send("PUT", "/api/ships/paint", { shipId, colour: "gold", pattern: "bands" }),
    ).toBe(200);
    const order = { deliveryShipId: shipId, shipClass: "scout", name: "Späher" };
    expect(
      await send("POST", "/api/shipyard/ships", {
        ...order,
        shipClass: "constructor",
        idempotencyKey: key(),
      }),
    ).toBe(400);
    await sql`UPDATE ship_positions SET location = location || '{"systemId":"sys_far"}'::jsonb
      WHERE player_id = ${playerId}`;
    expect(await send("POST", "/api/shipyard/ships", { ...order, idempotencyKey: key() })).toBe(
      409,
    );
    expect(await send("POST", "/api/shipyard/modules", { ...module, idempotencyKey: key() })).toBe(
      409,
    );
  });
});
