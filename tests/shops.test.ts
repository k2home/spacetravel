import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import postgres, { type Sql } from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hashPassword } from "../src/server/accounts/crypto.js";
import { createApplication } from "../src/server/app.js";
import type { InventoryService } from "../src/server/inventory/service.js";
import type { DirectTradeOverview } from "../src/server/market/direct.js";
import { stationStorageConfig } from "../src/server/market/stores.js";
import {
  tradeConfig,
  type RemoteMarketView,
  type TradeOverview,
} from "../src/server/market/trade.js";
import { runMigrations } from "../src/server/persistence/migrate.js";
import type { GalaxyWorldService } from "../src/server/world/service.js";

const databaseUrl = process.env.DATABASE_URL;
const integration = databaseUrl ? describe : describe.skip;
const password = "Shops-Api-Password-2026!";
const ore = "resource.iron-ore";

interface Player {
  readonly id: string;
  readonly headers: Record<string, string>;
}

integration("shops, station storage and direct trade", () => {
  // The account tests require a database without accounts, so this suite uses its own.
  const databaseName = "shops_" + randomUUID().replaceAll("-", "");
  const admin = databaseUrl ? postgres(databaseUrl, { max: 1, onnotice: () => undefined }) : null;
  let app: ReturnType<typeof createApplication>;
  let baseUrl = "";
  let sql: Sql;
  let inventory: InventoryService;

  async function createPlayer(): Promise<Player> {
    const id = randomUUID();
    const email = "shops-" + id + "@example.invalid";
    await sql`INSERT INTO accounts
      (id, email, player_name, password_hash, status, email_verified_at)
      VALUES (${id}::uuid, ${email}, ${"Shp" + id.slice(0, 12)}, ${await hashPassword(password)},
        'active', now())`;
    await sql`INSERT INTO account_roles (account_id, role) VALUES (${id}::uuid, 'player')`;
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
      },
    };
  }

  async function market(player: Player): Promise<TradeOverview> {
    const response = await fetch(baseUrl + "/api/market", { headers: player.headers });
    expect(response.status).toBe(200);
    return (await response.json()) as TradeOverview;
  }

  async function post(player: Player, path: string, body: Record<string, unknown>) {
    const response = await fetch(baseUrl + path, {
      method: "POST",
      headers: player.headers,
      body: JSON.stringify({ idempotencyKey: randomUUID().replaceAll("-", ""), ...body }),
    });
    const result = (await response.json()) as TradeOverview & { error?: { code: string } };
    return { status: response.status, result, code: result.error?.code };
  }

  const hold = (view: TradeOverview) =>
    view.containers.find((container) => container.ownerType === "ship")!;

  async function load(player: Player, quantity: number, itemId = ore) {
    const container = hold(await market(player));
    const actor = { type: "player", id: player.id } as const;
    await inventory.add(container.id, actor, itemId, quantity, "shops-seed-" + randomUUID());
  }

  const amount = (view: TradeOverview, containerId: string, itemId = ore) =>
    view.containers
      .find((container) => container.id === containerId)!
      .stacks.filter((stack) => stack.itemId === itemId)
      .reduce((sum, stack) => sum + stack.quantity, 0);

  async function trades(player: Player): Promise<DirectTradeOverview> {
    const response = await fetch(baseUrl + "/api/trades", { headers: player.headers });
    expect(response.status).toBe(200);
    return (await response.json()) as DirectTradeOverview;
  }

  const moveAway = (player: Player) =>
    sql`UPDATE ship_positions SET location = location || '{"systemId":"sys_far"}'::jsonb
      WHERE player_id = ${player.id}`;

  const notifications = async (player: Player) => {
    const response = await fetch(baseUrl + "/api/notifications", { headers: player.headers });
    const { notifications } = (await response.json()) as {
      notifications: Array<Record<string, unknown>>;
    };
    return notifications;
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
    inventory = app.modules.resolve<InventoryService>("inventory.service");
  });

  afterAll(async () => {
    await app?.close();
    await admin?.unsafe("DROP DATABASE IF EXISTS " + databaseName + " WITH (FORCE)");
    await admin?.end({ timeout: 5 });
  });

  it("opens and extends an own storage once and manages the shop from afar", async () => {
    const [owner, buyer] = [await createPlayer(), await createPlayer()];
    await load(owner, 10);
    const first = await market(owner);
    const station = first.stations[0]!;
    expect(station.storageOpeningMinorUnits).toBe(String(stationStorageConfig.openingMinorUnits));
    const open = { stationId: station.id };
    const opened = await Promise.all([
      post(owner, "/api/market/storage/open", open),
      post(owner, "/api/market/storage/open", open),
    ]);
    expect(opened.map((entry) => entry.status)).toEqual([200, 200]);
    const extend = { ...open, expansions: 0 };
    await Promise.all([
      post(owner, "/api/market/storage/expand", extend),
      post(owner, "/api/market/storage/expand", extend),
    ]);
    const view = await market(owner);
    expect(view.balanceMinorUnits).toBe("50000");
    expect(view.shops).toMatchObject([
      { docked: true, distance: 0, storage: { expansions: 1, expansionMinorUnits: "60000" } },
    ]);
    const shop = view.shops[0]!;
    const storeId = shop.storage!.containerId;
    const store = view.containers.find((entry) => entry.id === storeId)!;
    expect(store.capacityWeightGrams).toBe(40_000_000);
    expect(
      await post(owner, "/api/market/storage/expand", { ...open, expansions: 1 }),
    ).toMatchObject({ code: "INSUFFICIENT_FUNDS" });

    const ship = hold(view);
    const goods = { stationId: station.id, stackId: ship.stacks[0]!.id, quantity: 8 };
    const move = { ...goods, sourceId: ship.id, targetId: storeId };
    expect((await post(owner, "/api/market/storage/move", move)).status).toBe(200);
    // Other players have no access, and the general transfer does not reach storages at stations.
    expect((await post(buyer, "/api/market/storage/move", move)).status).toBe(409);
    expect(await post(owner, "/api/inventory/transfer", move)).toMatchObject({ status: 403 });

    await moveAway(owner);
    const away = await market(owner);
    expect(away.shops[0]).toMatchObject({ docked: false });
    const stackId = away.containers.find((entry) => entry.id === storeId)!.stacks[0]!.id;
    const stored = { stationId: station.id, containerId: storeId, stackId };
    const listed = await post(owner, "/api/market/offers", {
      ...stored,
      quantity: 6,
      unitPriceMinorUnits: "1000",
    });
    expect(listed.status).toBe(200);
    const offerId = listed.result.ownOffers[0]!.id;
    expect(await post(owner, "/api/market/station-sale", { ...stored, quantity: 1 })).toMatchObject(
      { code: "NOT_DOCKED" },
    );
    expect(
      await post(owner, "/api/market/storage/move", {
        ...goods,
        stackId,
        quantity: 1,
        sourceId: storeId,
        targetId: ship.id,
      }),
    ).toMatchObject({ code: "NOT_DOCKED" });
    const renamed = { shopId: shop.id, name: "Erz und mehr" };
    expect((await post(buyer, "/api/market/shops/rename", renamed)).status).toBe(404);
    expect((await post(owner, "/api/market/shops/rename", renamed)).result.shops[0]!.name).toBe(
      "Erz und mehr",
    );
    const price = { offerId, unitPriceMinorUnits: "1200" };
    expect((await post(buyer, "/api/market/offers/price", price)).status).toBe(404);
    expect((await post(owner, "/api/market/offers/price", price)).status).toBe(200);

    const purchase = { offerId, containerId: hold(await market(buyer)).id, quantity: 2 };
    expect(
      await post(buyer, "/api/market/purchase", { ...purchase, expectedUnitPrice: "1000" }),
    ).toMatchObject({ code: "PRICE_CHANGED" });
    const bought = await post(buyer, "/api/market/purchase", {
      ...purchase,
      expectedUnitPrice: "1200",
    });
    expect(bought.status).toBe(200);
    // 24 credits less three percent.
    expect((await market(owner)).balanceMinorUnits).toBe("52328");
    expect(
      await sql`SELECT fee_minor_units::text AS fee FROM market_transactions
      WHERE offer_id = ${offerId}::uuid`,
    ).toMatchObject([{ fee: "72" }]);
    expect((await notifications(owner))[0]).toMatchObject({
      type: "market.sold",
      itemName: "Eisenerz",
      quantity: 2,
    });

    const cancel = { offerId, containerId: storeId };
    const cancelled = await post(owner, "/api/market/offers/cancel", cancel);
    expect(cancelled.status).toBe(200);
    expect(amount(cancelled.result, storeId)).toBe(6);
    expect((await post(owner, "/api/market/offers/price", price)).code).toBe("OFFER_UNAVAILABLE");
  });

  it("shows a market from afar without creating a station", async () => {
    const player = await createPlayer();
    await market(player);
    const [position] = await sql<
      Array<{ location: { systemId: string; sector: { x: number; y: number; z: number } } }>
    >`SELECT location FROM ship_positions WHERE player_id = ${player.id}`;
    const { sector, systemId } = position!.location;
    const galaxy = app.modules.resolve<GalaxyWorldService>("world.galaxy");
    const others = galaxy.previewSector(sector).systems;
    const read = async (id: string) => {
      const query = new URLSearchParams({ systemId: id, x: "" + sector.x, y: "" + sector.y });
      query.set("z", String(sector.z));
      const response = await fetch(baseUrl + "/api/market/remote?" + query, {
        headers: player.headers,
      });
      return { status: response.status, view: (await response.json()) as RemoteMarketView };
    };
    const other = others.find((entry) => entry.npcPresence && entry.id !== systemId)!;
    const count = async () => (await sql`SELECT 1 FROM stations`).length;
    const before = await count();
    const { status, view } = await read(other.id);
    expect(status).toBe(200);
    expect(view.distance).toBeGreaterThan(0);
    expect(view.stations[0]!.region!.goods.map((good) => good.itemId)).toContain(ore);
    expect(await count()).toBe(before);
    expect((await read(systemId)).view.distance).toBe(0);
    expect((await read("sys_" + "0".repeat(32))).status).toBe(404);
  });

  it("exchanges goods and money between two players at the same place exactly once", async () => {
    const [seller, buyer] = [await createPlayer(), await createPlayer()];
    const crystal = "resource.crystal";
    await load(seller, 10);
    await load(buyer, 2, crystal);
    const [sellerHold, buyerHold] = [hold(await market(seller)).id, hold(await market(buyer)).id];
    const partners = (await trades(seller)).places[0]!.partners;
    expect(partners.some((entry) => entry.id === buyer.id)).toBe(true);
    const offer = {
      partnerId: buyer.id,
      containerId: sellerHold,
      give: { itemId: ore, quantity: 6 },
      giveMinorUnits: "0",
      want: { itemId: crystal, quantity: 1 },
      wantMinorUnits: "2500",
      idempotencyKey: randomUUID().replaceAll("-", ""),
    };
    const proposed = await Promise.all([
      post(seller, "/api/trades", offer),
      post(seller, "/api/trades", offer),
    ]);
    expect(proposed.map((entry) => entry.status)).toEqual([200, 200]);
    const incoming = (await trades(buyer)).trades;
    expect(incoming).toMatchObject([
      {
        own: false,
        status: "open",
        gives: { item: { itemId: crystal, quantity: 1 }, minorUnits: "2500" },
        receives: { item: { itemId: ore, quantity: 6 }, minorUnits: "0" },
      },
    ]);
    expect((await notifications(buyer))[0]).toMatchObject({ type: "trade.proposed" });
    const tradeId = incoming[0]!.id;
    const accept = { tradeId, containerId: buyerHold };
    expect((await post(seller, "/api/trades/accept", accept)).status).toBe(403);
    const accepted = await Promise.all([
      post(buyer, "/api/trades/accept", accept),
      post(buyer, "/api/trades/accept", accept),
    ]);
    expect(accepted.map((entry) => entry.status)).toEqual([200, 200]);
    const [left, right] = [await market(seller), await market(buyer)];
    expect([left.balanceMinorUnits, right.balanceMinorUnits]).toEqual(["102500", "97500"]);
    expect([amount(left, sellerHold), amount(right, buyerHold)]).toEqual([4, 6]);
    expect([amount(left, sellerHold, crystal), amount(right, buyerHold, crystal)]).toEqual([1, 1]);
    expect((await post(seller, "/api/trades/refuse", { tradeId })).code).toBe("TRADE_CLOSED");

    // Missing goods, a full hold or a distant partner change nothing.
    const { partnerId, containerId } = offer;
    const again = { partnerId, containerId, giveMinorUnits: "0", want: null, wantMinorUnits: "1" };
    expect(
      (await post(seller, "/api/trades", { ...again, give: { itemId: ore, quantity: 5 } })).code,
    ).toBe("INSUFFICIENT_ITEMS");
    expect(
      (await post(seller, "/api/trades", { ...again, give: null, wantMinorUnits: "1" })).status,
    ).toBe(400);
    const small = { ...again, give: { itemId: ore, quantity: 4 } };
    expect((await post(seller, "/api/trades", small)).status).toBe(200);
    const next = (await trades(buyer)).trades.find((entry) => entry.status === "open")!;
    await sql`DELETE FROM inventory_stacks WHERE container_id = ${sellerHold}::uuid AND item_id = ${ore}`;
    const late = { tradeId: next.id, containerId: buyerHold };
    expect((await post(buyer, "/api/trades/accept", late)).code).toBe("INSUFFICIENT_ITEMS");
    expect((await market(buyer)).balanceMinorUnits).toBe("97500");
    await moveAway(buyer);
    expect((await post(buyer, "/api/trades/accept", late)).code).toBe("PARTNER_NOT_HERE");
    expect(
      (await post(seller, "/api/trades", { ...small, give: { itemId: crystal, quantity: 1 } }))
        .code,
    ).toBe("PARTNER_NOT_HERE");
    expect((await post(buyer, "/api/trades/refuse", { tradeId: next.id })).status).toBe(200);
    expect((await trades(seller)).trades[0]!.status).toBe("declined");

    const [supply] = await sql<Array<{ total: string }>>`
      SELECT SUM(balance_minor_units)::text AS total FROM currency_accounts`;
    expect(supply!.total).toBe(tradeConfig.treasuryBalance);
  });
});
