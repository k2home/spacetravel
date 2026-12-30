import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import postgres, { type Sql } from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { formatMoney, multiplyMoney, parseMoney } from "../src/client/views/marketModel.js";
import { hashPassword } from "../src/server/accounts/crypto.js";
import { createApplication } from "../src/server/app.js";
import type { MoneyService } from "../src/server/economy/service.js";
import type { InventoryService } from "../src/server/inventory/service.js";
import { stationPrice, tradeConfig, type TradeOverview } from "../src/server/market/trade.js";
import { runMigrations } from "../src/server/persistence/migrate.js";
import { mineableResources } from "../src/server/resources/deposits.js";

describe("trade amounts", () => {
  it("formats and reads money without floating point numbers", () => {
    expect(formatMoney("5", 2, "de")).toBe("0,05");
    expect(formatMoney("123456789012345678", 2, "en")).toBe("1,234,567,890,123,456.78");
    expect(parseMoney("2,5", 2)).toBe("250");
    expect(parseMoney("0.01", 2)).toBe("1");
    for (const invalid of ["", "0", "-1", "1,234", "abc", "1e5"]) {
      expect(parseMoney(invalid, 2)).toBeNull();
    }
    expect(multiplyMoney("250", 4)).toBe("1000");
  });

  it("offers a stable price for every mineable resource within the configured spread", () => {
    for (const { itemId } of mineableResources) {
      const average = tradeConfig.stationPrices[itemId]!;
      const price = Number(stationPrice("sys_a", itemId));
      expect(stationPrice("sys_a", itemId)).toBe(String(price));
      expect(Math.abs(price - average)).toBeLessThanOrEqual(
        average * tradeConfig.stationPriceSpread + 1,
      );
    }
    expect(stationPrice("sys_a", "unknown")).toBeNull();
  });
});

const databaseUrl = process.env.DATABASE_URL;
const integration = databaseUrl ? describe : describe.skip;
const password = "Trade-Api-Password-2026!";
const ore = "resource.iron-ore";

interface Player {
  readonly id: string;
  readonly headers: Record<string, string>;
}

integration("trade at stations", () => {
  // The account tests require a database without accounts, so this suite uses its own.
  const databaseName = "trade_" + randomUUID().replaceAll("-", "");
  const admin = databaseUrl ? postgres(databaseUrl, { max: 1, onnotice: () => undefined }) : null;
  let app: ReturnType<typeof createApplication>;
  let baseUrl = "";
  let sql: Sql;
  let inventory: InventoryService;

  async function createPlayer(): Promise<Player> {
    const id = randomUUID();
    const email = "trade-" + id + "@example.invalid";
    await sql`INSERT INTO accounts
      (id, email, player_name, password_hash, status, email_verified_at)
      VALUES (${id}::uuid, ${email}, ${"Trd" + id.slice(0, 12)}, ${await hashPassword(password)},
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

  /** Gives the player's first ship some ore and returns what is needed to trade it. */
  async function loaded(player: Player, quantity: number) {
    const container = hold(await market(player));
    await inventory.add(
      container.id,
      { type: "player", id: player.id },
      ore,
      quantity,
      "trade-seed-" + randomUUID(),
    );
    const view = await market(player);
    return {
      stationId: view.stations[0]!.id,
      containerId: container.id,
      stackId: hold(view).stacks[0]!.id,
      price: BigInt(view.stations[0]!.purchasePrices[ore]!),
    };
  }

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

  it("reports a second galactic currency as a conflict instead of a database error", async () => {
    // Parallel first requests hit the same index, which used to answer them with status 500.
    const money = app.modules.resolve<MoneyService>("money.service");
    const { code, name, fractionDigits } = tradeConfig.currency;
    const define = (currency: string) =>
      money.defineCurrency({ code: currency, name, kind: "galactic", fractionDigits });
    await define(code);
    await expect(define("OTHER")).rejects.toMatchObject({ code: "CURRENCY_EXISTS" });
    await define(code);
  });

  it("pays the starting balance once and shares one station, even for parallel requests", async () => {
    expect((await fetch(baseUrl + "/api/market")).status).toBe(401);
    const players = await Promise.all([createPlayer(), createPlayer()]);
    const views = await Promise.all([...players, ...players].map(market));
    expect(views.map((view) => view.balanceMinorUnits)).toEqual(
      views.map(() => tradeConfig.startingBalance),
    );
    expect(new Set(views.map((view) => view.stations[0]!.id)).size).toBe(1);
    expect(views[0]!.stations).toHaveLength(1);
    // Visiting a station must not count as discovering the system.
    expect(await sql`SELECT 1 FROM system_discoveries`).toHaveLength(0);
  });

  it("sells goods to the station once per key at the server-side price", async () => {
    const player = await createPlayer();
    const { price, ...goods } = await loaded(player, 10);
    const sale = { ...goods, quantity: 4, idempotencyKey: randomUUID().replaceAll("-", "") };
    const results = await Promise.all([
      post(player, "/api/market/station-sale", sale),
      post(player, "/api/market/station-sale", { ...sale, unitPriceMinorUnits: "999999" }),
    ]);
    expect(results.map((entry) => entry.status)).toEqual([200, 200]);
    const view = await market(player);
    expect(view.balanceMinorUnits).toBe(
      (BigInt(tradeConfig.startingBalance) + price * 4n).toString(),
    );
    expect(hold(view).stacks[0]!.quantity).toBe(6);
    expect(await post(player, "/api/market/station-sale", { ...goods, quantity: 7 })).toMatchObject(
      { status: 409, code: "INSUFFICIENT_ITEMS" },
    );
  });

  it("trades between players and keeps the money supply constant", async () => {
    const [seller, buyer] = [await createPlayer(), await createPlayer()];
    const { stationId, containerId, stackId } = await loaded(seller, 10);
    const listed = await post(seller, "/api/market/offers", {
      stationId,
      containerId,
      stackId,
      quantity: 8,
      unitPriceMinorUnits: "1500",
    });
    expect(listed.status).toBe(200);
    const offerId = listed.result.ownOffers[0]!.id;
    const before = await market(buyer);
    expect(before.stations[0]!.offers.find((offer) => offer.id === offerId)).toMatchObject({
      own: false,
      remainingQuantity: 8,
    });
    const purchase = { offerId, containerId: hold(before).id, quantity: 3 };
    expect(await post(seller, "/api/market/purchase", purchase)).toMatchObject({
      code: "NOT_DOCKED",
    });
    const bought = await post(buyer, "/api/market/purchase", purchase);
    expect(bought.status).toBe(200);
    expect(bought.result.balanceMinorUnits).toBe("95500");
    expect(hold(bought.result).stacks[0]).toMatchObject({ itemId: ore, quantity: 3 });
    // The station keeps three percent of 45 credits.
    expect((await market(seller)).balanceMinorUnits).toBe("104365");

    expect(await post(buyer, "/api/market/offers/cancel", purchase)).toMatchObject({
      status: 403,
    });
    const cancelled = await post(seller, "/api/market/offers/cancel", { offerId, containerId });
    expect(cancelled.status).toBe(200);
    expect(cancelled.result.ownOffers).toEqual([]);
    expect(hold(cancelled.result).stacks[0]!.quantity).toBe(7);

    const [supply] = await sql<Array<{ total: string }>>`
      SELECT SUM(balance_minor_units)::text AS total FROM currency_accounts`;
    expect(supply!.total).toBe(tradeConfig.treasuryBalance);
  });

  it("reserves money for a buy offer, pays deliveries and hands the goods over", async () => {
    const [buyer, seller] = [await createPlayer(), await createPlayer()];
    const { stationId, containerId, stackId } = await loaded(seller, 10);
    const order = {
      stationId,
      itemId: ore,
      quantity: 8,
      unitPriceMinorUnits: "1000",
      idempotencyKey: randomUUID().replaceAll("-", ""),
    };
    await market(buyer);
    const placed = await Promise.all([
      post(buyer, "/api/market/requests", order),
      post(buyer, "/api/market/requests", order),
    ]);
    expect(placed.map((entry) => entry.status)).toEqual([200, 200]);
    const own = await market(buyer);
    expect(own.balanceMinorUnits).toBe("92000");
    expect(own.ownRequests).toHaveLength(1);
    const offerId = own.ownRequests[0]!.id;
    expect(own.stations[0]!.offers.some((offer) => offer.id === offerId)).toBe(false);

    const delivery = { offerId, containerId, stackId, quantity: 5 };
    // Two deliveries of five compete for eight wanted units.
    const deliveries = await Promise.all([
      post(seller, "/api/market/requests/fulfil", delivery),
      post(seller, "/api/market/requests/fulfil", delivery),
    ]);
    expect(deliveries.map((entry) => entry.status).sort()).toEqual([200, 409]);
    expect((await market(seller)).balanceMinorUnits).toBe("104850");
    expect(hold(await market(seller)).stacks[0]!.quantity).toBe(5);

    const collection = { offerId, containerId: hold(own).id, quantity: 5 };
    expect(
      await post(seller, "/api/market/requests/collect", { ...collection, containerId }),
    ).toMatchObject({ status: 403 });
    expect(await post(seller, "/api/market/requests/cancel", { offerId })).toMatchObject({
      status: 403,
    });
    const cancelled = await post(buyer, "/api/market/requests/cancel", { offerId });
    expect(cancelled.result.balanceMinorUnits).toBe("95000");
    expect(cancelled.result.ownRequests).toMatchObject([
      { remainingQuantity: 0, deliveredQuantity: 5 },
    ]);
    expect(
      await post(seller, "/api/market/requests/fulfil", { ...delivery, quantity: 1 }),
    ).toMatchObject({ code: "OFFER_UNAVAILABLE" });
    const collected = await post(buyer, "/api/market/requests/collect", collection);
    expect(collected.status).toBe(200);
    expect(hold(collected.result).stacks[0]).toMatchObject({ itemId: ore, quantity: 5 });
    expect(collected.result.ownRequests).toEqual([]);
    expect(await post(buyer, "/api/market/requests/collect", collection)).toMatchObject({
      code: "INSUFFICIENT_ITEMS",
    });
    const [escrow] = await sql<Array<{ balance: string }>>`
      SELECT balance_minor_units::text AS balance FROM currency_accounts
      WHERE owner_type = 'system' AND owner_id = 'market-escrow'`;
    expect(escrow!.balance).toBe("0");

    // Unaffordable, unknown and unsuitable goods are refused.
    const refused = { stationId, itemId: ore, quantity: 1, unitPriceMinorUnits: "100001" };
    expect(await post(buyer, "/api/market/requests", refused)).toMatchObject({
      code: "INSUFFICIENT_FUNDS",
    });
    expect(
      await post(buyer, "/api/market/requests", { ...refused, itemId: "resource.none" }),
    ).toMatchObject({ code: "ITEM_NOT_FOUND" });
    const other = await post(buyer, "/api/market/requests", {
      ...refused,
      itemId: "resource.crystal",
      unitPriceMinorUnits: "100",
    });
    const otherId = other.result.ownRequests[0]!.id;
    expect(
      await post(seller, "/api/market/requests/fulfil", {
        offerId: otherId,
        containerId,
        stackId,
        quantity: 1,
      }),
    ).toMatchObject({ code: "ITEM_NOT_WANTED" });
    expect(hold(await market(seller)).stacks[0]!.quantity).toBe(5);
  });

  it("requires a docked ship and own storage", async () => {
    const [player, other] = [await createPlayer(), await createPlayer()];
    const { stationId, containerId, stackId } = await loaded(player, 5);
    const goods = { stationId, containerId, stackId };
    const foreign = hold(await market(other)).id;
    expect(
      await post(player, "/api/market/station-sale", {
        ...goods,
        containerId: foreign,
        quantity: 1,
      }),
    ).toMatchObject({ code: "NOT_DOCKED" });
    // Move the ship elsewhere: the station is out of reach now.
    await sql`UPDATE ship_positions SET location = location || '{"systemId":"sys_far"}'::jsonb
      WHERE player_id = ${player.id}`;
    expect(await post(player, "/api/market/station-sale", { ...goods, quantity: 1 })).toMatchObject(
      { status: 409, code: "NOT_DOCKED" },
    );
    expect((await market(player)).stations).toEqual([]);
  });
});
