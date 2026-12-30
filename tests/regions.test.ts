import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import postgres, { type Sql } from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hashPassword } from "../src/server/accounts/crypto.js";
import { createApplication } from "../src/server/app.js";
import { RegionService } from "../src/server/economy/regions.js";
import {
  advanceEconomy,
  economyConfig,
  goods,
  initialRegion,
  isSoldByStations,
  targetStock,
  type Region,
} from "../src/server/economy/simulation.js";
import type { InventoryService } from "../src/server/inventory/service.js";
import { purchaseBase, saleBase, suggestPrices } from "../src/server/market/advice.js";
import { tradeConfig, type TradeOverview } from "../src/server/market/trade.js";
import { runMigrations } from "../src/server/persistence/migrate.js";
import { marketPrice, scarcityFactor } from "../src/shared/pricing.js";

/** A small, repeatable economy: nine neighbouring regions from a fixed seed. */
function testEconomy(seed: string, tick: number): Region[] {
  return [-1, 0, 1].flatMap((x) =>
    [-1, 0, 1].map((y) => initialRegion(seed, { x, y, z: 0 }, tick)),
  );
}

describe("economy simulation", () => {
  const seed = "economy-test-seed";

  it("repeats exactly, no matter how the hours are divided", () => {
    const start = testEconomy(seed, 5_000);
    const whole = advanceEconomy(seed, start, 5_000, 5_200);
    const half = advanceEconomy(seed, start, 5_000, 5_077);
    expect(advanceEconomy(seed, half, 5_077, 5_200)).toEqual(whole);
    expect(testEconomy(seed, 5_000)).toEqual(start);
    expect(
      advanceEconomy("another-seed", testEconomy("another-seed", 5_000), 5_000, 5_200),
    ).not.toEqual(whole);
  });

  it("stays within limits over three months and lets regions differ", () => {
    let regions = testEconomy(seed, 1_000);
    const factors = new Map<string, number[]>();
    let crises = 0;
    let shipments = 0;
    for (let tick = 1_000; tick < 3_160; tick += 24) {
      regions = advanceEconomy(seed, regions, tick, tick + 24);
      for (const region of regions) {
        crises += region.crises.length;
        shipments += region.shipments.length;
        expect(region.crises.length).toBeLessThanOrEqual(economyConfig.crisis.maximum);
        for (const itemId of Object.keys(goods)) {
          const stock = region.stocks[itemId]!;
          expect(stock).toBeGreaterThan(0);
          expect(stock).toBeLessThanOrEqual(targetStock(itemId) * economyConfig.maximumStock);
          const list = factors.get(itemId) ?? [];
          factors.set(itemId, [...list, scarcityFactor(stock, targetStock(itemId))]);
        }
      }
    }
    expect(crises).toBeGreaterThan(0);
    expect(shipments).toBeGreaterThan(0);
    for (const [itemId, list] of factors) {
      const average = list.reduce((sum, value) => sum + value, 0) / list.length;
      expect(average).toBeGreaterThan(0.6);
      expect(average).toBeLessThan(1.6);
      if (isSoldByStations(itemId)) {
        expect(Math.max(...list) / Math.min(...list)).toBeGreaterThan(1.3);
      }
    }
  });

  it("makes a troubled region more expensive and further crises more likely", () => {
    const [calm] = testEconomy(seed, 1_000);
    const drought = { kind: "water", startedTick: 1_000, endsTick: 1_060 } as const;
    const later = (region: Region) => advanceEconomy(seed, [region], 1_000, 1_048)[0]!;
    const water = "resource.water-ice";
    const base = { ...calm!, crises: [] };
    expect(later({ ...base, crises: [drought] }).stocks[water]).toBeLessThan(
      later(base).stocks[water]!,
    );

    const started = (crises: Region["crises"]) => {
      let count = 0;
      for (let tick = 0; tick < 3_000; tick += 1) {
        const next = advanceEconomy(seed, [{ ...base, crises }], tick, tick + 1)[0]!;
        count += next.crises.length - crises.length;
      }
      return count;
    };
    const lasting = { ...drought, endsTick: 100_000 };
    expect(started([lasting])).toBeGreaterThan(started([]));
  });

  it("never lets a player gain by trading back and forth at one place", () => {
    for (const itemId of Object.keys(goods).filter(isSoldByStations)) {
      const target = targetStock(itemId);
      for (const seller of [-1_000, 0, 1_000]) {
        for (const buyer of [-1_000, 0, 1_000]) {
          const pays = purchaseBase("sys_a", itemId, seller)!;
          const asks = saleBase("sys_a", itemId, buyer)!;
          for (const stock of [target * 0.2, target, target * 3]) {
            const quantity = Math.floor(target * 0.1);
            const earned = Number(marketPrice(pays, stock + quantity, target));
            expect(earned).toBeLessThan(Number(marketPrice(asks, stock, target)));
          }
        }
      }
    }
  });

  it("suggests prices from the market, recent sales, competition and demand", () => {
    const good = {
      itemId: "a",
      stock: 100,
      target: 100,
      purchaseBase: 100,
      saleBase: 140,
      available: 90,
    };
    const region = { rising: true, demandPercent: 100, crises: [], incoming: 0, goods: [good] };
    const offer = (unitPriceMinorUnits: string, own = false) =>
      ({ itemId: "a", unitPriceMinorUnits, own }) as Parameters<
        typeof suggestPrices
      >[0]["offers"][number];
    const suggest = (offers = [] as string[], requests = [] as string[], recent?: number) =>
      suggestPrices({
        region,
        offers: offers.map((price) => offer(price)),
        requests: requests.map((price) => offer(price)),
        recent: new Map(recent ? [["a", recent]] : []),
      }).a;
    expect(suggest()).toBe("120");
    expect(suggest([], [], 130)).toBe("125");
    expect(suggest(["110"])).toBe("109");
    expect(suggest(["50"])).toBe("100");
    expect(suggest([], ["135"])).toBe("135");
    const own = { region, offers: [offer("50", true)], requests: [], recent: new Map() };
    expect(suggestPrices(own).a).toBe("120");
  });
});

const databaseUrl = process.env.DATABASE_URL;
const integration = databaseUrl ? describe : describe.skip;
const password = "Shops-Api-Password-2026!";
const ore = "resource.iron-ore";

interface Player {
  readonly id: string;
  readonly headers: Record<string, string>;
}

integration("regional economy", () => {
  // The account tests require a database without accounts, so this suite uses its own.
  const databaseName = "regions_" + randomUUID().replaceAll("-", "");
  const admin = databaseUrl ? postgres(databaseUrl, { max: 1, onnotice: () => undefined }) : null;
  const seed = "regional-economy-test-seed";
  let app: ReturnType<typeof createApplication>;
  let baseUrl = "";
  let sql: Sql;
  let inventory: InventoryService;

  async function createPlayer(): Promise<Player> {
    const id = randomUUID();
    const email = "regions-" + id + "@example.invalid";
    await sql`INSERT INTO accounts
      (id, email, player_name, password_hash, status, email_verified_at)
      VALUES (${id}::uuid, ${email}, ${"Reg" + id.slice(0, 12)}, ${await hashPassword(password)},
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
      galaxySeed: seed,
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

  it("moves the price with every trade and rejects a price that has changed", async () => {
    const [seller, buyer] = [await createPlayer(), await createPlayer()];
    await load(seller, 200);
    const view = await market(seller);
    const station = view.stations[0]!;
    const good = station.region!.goods.find((entry) => entry.itemId === ore)!;
    const container = hold(view);
    const quantity = 200;
    const price = marketPrice(good.purchaseBase, good.stock + quantity, good.target);
    const sale = {
      stationId: station.id,
      containerId: container.id,
      stackId: container.stacks[0]!.id,
      quantity,
    };
    const higher = String(Number(price) + 1);
    expect(
      await post(seller, "/api/market/station-sale", { ...sale, expectedUnitPrice: higher }),
    ).toMatchObject({ code: "PRICE_CHANGED" });
    const sold = await post(seller, "/api/market/station-sale", {
      ...sale,
      expectedUnitPrice: price,
    });
    expect(sold.status).toBe(200);
    expect(sold.result.balanceMinorUnits).toBe(
      String(Number(tradeConfig.startingBalance) + Number(price) * quantity),
    );
    const after = sold.result.stations[0]!.region!.goods.find((entry) => entry.itemId === ore)!;
    expect(after.stock).toBeCloseTo(good.stock + quantity, 5);

    // Buying the same amount back costs more than the sale brought in.
    const purchase = {
      stationId: station.id,
      containerId: hold(await market(buyer)).id,
      itemId: ore,
      quantity: 50,
      idempotencyKey: randomUUID().replaceAll("-", ""),
    };
    const bought = await Promise.all([
      post(buyer, "/api/market/station-purchase", purchase),
      post(buyer, "/api/market/station-purchase", purchase),
    ]);
    expect(bought.map((entry) => entry.status)).toEqual([200, 200]);
    const paid = marketPrice(after.saleBase!, after.stock - 50, after.target);
    expect(Number(paid)).toBeGreaterThan(Number(price));
    const end = await market(buyer);
    expect(end.balanceMinorUnits).toBe(
      String(Number(tradeConfig.startingBalance) - Number(paid) * 50),
    );
    expect(amount(end, hold(end).id)).toBe(50);
    const order = { ...purchase, idempotencyKey: undefined };
    const refuse = async (change: object) =>
      (
        await post(buyer, "/api/market/station-purchase", {
          ...order,
          ...change,
          idempotencyKey: randomUUID().replaceAll("-", ""),
        })
      ).code;
    expect(await refuse({ itemId: "discovery.artifact", quantity: 1 })).toBe("ITEM_NOT_SOLD");
    expect(await refuse({ quantity: 1_000_000 })).toBe("OUT_OF_STOCK");
    expect(await refuse({ expectedUnitPrice: "1" })).toBe("PRICE_CHANGED");
    const [supply] = await sql<Array<{ total: string }>>`
      SELECT SUM(balance_minor_units)::text AS total FROM currency_accounts`;
    expect(supply!.total).toBe(tradeConfig.treasuryBalance);
  });

  it("goes on while nobody is online, once per hour even in several processes", async () => {
    await market(await createPlayer());
    const [clock] = await sql<Array<{ last_tick: string }>>`SELECT last_tick::text
      FROM economy_clock`;
    const start = Number(clock!.last_tick);
    const [before] = await sql<Array<Region & { sector_x: number }>>`SELECT * FROM market_regions`;
    const later = () => new Date((start + 60) * economyConfig.tickMs + 5);
    const [first, second] = [0, 1].map(() => new RegionService(sql, seed, later));
    await Promise.all([first!.settle(), second!.settle()]);
    const [after] = await sql<Array<Region>>`SELECT stocks, crises, shipments FROM market_regions`;
    const sector = { x: before!.sector_x, y: 0, z: 0 };
    const row = await sql<Array<{ sector_y: number; sector_z: number }>>`SELECT sector_y, sector_z
      FROM market_regions`;
    const region = { ...sector, y: row[0]!.sector_y, z: row[0]!.sector_z };
    const { stocks, crises, shipments } = before!;
    const [expected] = advanceEconomy(
      seed,
      [{ sector: region, stocks, crises, shipments }],
      start,
      start + 60,
    );
    expect(after).toEqual({
      stocks: expected!.stocks,
      crises: expected!.crises,
      shipments: expected!.shipments,
    });
    expect((await first!.region({ x: 40, y: 2, z: 0 }, false)).tick).toBe(start + 60);
    expect(await sql`SELECT 1 FROM market_regions`).toHaveLength(1);
  });
});
