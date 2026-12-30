import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import postgres from "postgres";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { createPersistenceConnection } from "../src/server/persistence/client.js";
import { InventoryService } from "../src/server/inventory/service.js";
import { MarketService, type MarketActor } from "../src/server/market/service.js";
import { MoneyService } from "../src/server/economy/service.js";
import { StationService } from "../src/server/stations/service.js";

const databaseUrl = process.env.DATABASE_URL;
const integration = databaseUrl ? describe : describe.skip;

integration("station market domain", () => {
  const connection = databaseUrl ? createPersistenceConnection(databaseUrl, 4) : null;
  const raw = databaseUrl ? postgres(databaseUrl, { max: 8, prepare: false }) : null;
  const stationService = raw ? new StationService(raw) : null;
  const inventoryService = raw ? new InventoryService(raw) : null;
  const moneyService = raw ? new MoneyService(raw) : null;
  const marketService = raw ? new MarketService(raw) : null;
  const systemId = "sys_" + randomUUID().replaceAll("-", "");
  const coordinates = {
    x: Number.parseInt(randomUUID().slice(0, 6), 16) - 500_000,
    y: Number.parseInt(randomUUID().slice(0, 6), 16) - 500_000,
    z: Number.parseInt(randomUUID().slice(0, 6), 16) - 500_000,
  };

  beforeAll(async () => {
    if (!connection || !raw) throw new Error("DATABASE_URL is required");
    await migrate(connection.db, { migrationsFolder: "migrations" });
    await raw`
      INSERT INTO world_sectors (x, y, z, seed, generator_version, state, generated_at)
      VALUES (${coordinates.x}, ${coordinates.y}, ${coordinates.z},
        ${"c".repeat(64)}, 1, '{}'::jsonb, now())
    `;
    await raw`
      INSERT INTO world_systems
        (system_id, sector_x, sector_y, sector_z, seed, generator_version, state, materialized_at)
      VALUES (${systemId}, ${coordinates.x}, ${coordinates.y}, ${coordinates.z},
        ${"d".repeat(64)}, 1, '{}'::jsonb, now())
    `;
    await moneyService!.defineCurrency({
      code: "GALACTIC",
      name: "Galactic Credit",
      kind: "galactic",
      fractionDigits: 2,
    });
  });

  afterAll(async () => {
    await Promise.all([connection?.close(), raw?.end({ timeout: 5 })]);
  });

  async function setupMarket(quantity = 5, buyerBalance = 1_000) {
    if (!raw || !stationService || !inventoryService || !moneyService || !marketService) {
      throw new Error("Missing database services");
    }
    const seller: MarketActor = { type: "player", id: randomUUID() };
    const buyer: MarketActor = { type: "player", id: randomUUID() };
    const stationId = await stationService.create({
      systemId,
      name: "Market Station " + randomUUID().slice(0, 8),
      type: "orbital",
      operatorType: "npc",
      services: ["trade"],
    });
    const shop = await marketService.createShop(
      stationId,
      seller,
      "Seller Shop " + randomUUID().slice(0, 8),
      "market-shop-" + randomUUID(),
    );
    const itemId = "test.market." + randomUUID().replaceAll("-", "");
    await inventoryService.defineItem({
      id: itemId,
      version: 1,
      name: "Market test cargo",
      category: "commodity",
      stackLimit: 100,
      unitWeightGrams: 10,
      unitVolumeCm3: 5,
    });
    const sellerInventoryId = await inventoryService.createContainer({
      ownerType: "player",
      ownerId: seller.id,
      capacityWeightGrams: 100_000,
      capacityVolumeCm3: 100_000,
    });
    const buyerInventoryId = await inventoryService.createContainer({
      ownerType: "player",
      ownerId: buyer.id,
      capacityWeightGrams: 100_000,
      capacityVolumeCm3: 100_000,
    });
    await inventoryService.add(
      sellerInventoryId,
      seller,
      itemId,
      quantity,
      "market-seed-" + randomUUID(),
    );
    const sellerStack = (await inventoryService.get(sellerInventoryId, seller)).stacks[0]!;
    const sellerAccount = await moneyService.createAccount("player", seller.id, "GALACTIC");
    const buyerAccount = await moneyService.createAccount("player", buyer.id, "GALACTIC");
    await raw`UPDATE currency_accounts SET balance_minor_units = ${buyerBalance}
      WHERE id = ${buyerAccount.id}::uuid`;
    const offer = await marketService.createSellOffer({
      shopId: shop.id,
      inventoryContainerId: sellerInventoryId,
      stackId: sellerStack.id,
      quantity,
      currencyCode: "GALACTIC",
      unitPriceMinorUnits: "10",
      actor: seller,
      idempotencyKey: "market-offer-" + randomUUID(),
    });
    return {
      seller,
      buyer,
      stationId,
      shop,
      itemId,
      sellerInventoryId,
      buyerInventoryId,
      sellerAccount,
      buyerAccount,
      offer,
    };
  }

  it("escrows sell listings and settles purchases atomically and idempotently", async () => {
    if (!marketService || !inventoryService || !moneyService || !raw) {
      throw new Error("Missing database services");
    }
    const setup = await setupMarket(5, 1_000);
    expect(await inventoryService.get(setup.sellerInventoryId, setup.seller)).toMatchObject({
      stacks: [],
    });
    expect(await marketService.listOffers(setup.stationId)).toHaveLength(1);

    const key = "market-purchase-" + randomUUID();
    const purchase = await marketService.purchaseSellOffer({
      offerId: setup.offer.id,
      buyerInventoryId: setup.buyerInventoryId,
      quantity: 2,
      actor: setup.buyer,
      idempotencyKey: key,
    });
    expect(purchase).toMatchObject({
      offerId: setup.offer.id,
      buyerId: setup.buyer.id,
      sellerId: setup.seller.id,
      quantity: 2,
      currencyCode: "GALACTIC",
      totalPriceMinorUnits: "20",
      replayed: false,
    });
    expect(
      await marketService.purchaseSellOffer({
        offerId: setup.offer.id,
        buyerInventoryId: setup.buyerInventoryId,
        quantity: 2,
        actor: setup.buyer,
        idempotencyKey: key,
      }),
    ).toMatchObject({ ...purchase, replayed: true });
    expect((await inventoryService.get(setup.buyerInventoryId, setup.buyer)).stacks).toMatchObject([
      { itemId: setup.itemId, quantity: 2 },
    ]);
    expect((await moneyService.getAccount(setup.buyerAccount.id)).balanceMinorUnits).toBe("980");
    expect((await moneyService.getAccount(setup.sellerAccount.id)).balanceMinorUnits).toBe("20");
    expect(await marketService.listOffers(setup.stationId)).toHaveLength(1);

    await marketService.cancelSellOffer({
      offerId: setup.offer.id,
      destinationInventoryId: setup.sellerInventoryId,
      actor: setup.seller,
      idempotencyKey: "market-cancel-" + randomUUID(),
    });
    expect(
      (await inventoryService.get(setup.sellerInventoryId, setup.seller)).stacks,
    ).toMatchObject([{ itemId: setup.itemId, quantity: 3 }]);
    expect(await marketService.listOffers(setup.stationId)).toHaveLength(0);
    const [transaction] = await raw`SELECT quantity, total_price_minor_units::text AS total
      FROM market_transactions WHERE id = ${purchase.transactionId}::uuid`;
    expect(transaction).toEqual({ quantity: 2, total: "20" });
    await expect(
      raw`UPDATE market_transactions SET quantity = 99 WHERE id = ${purchase.transactionId}::uuid`,
    ).rejects.toThrow(/append-only/);
  });

  it("rejects purchases without funds without consuming escrow or offer quantity", async () => {
    if (!marketService || !inventoryService || !moneyService) {
      throw new Error("Missing database services");
    }
    const setup = await setupMarket(2, 5);
    await expect(
      marketService.purchaseSellOffer({
        offerId: setup.offer.id,
        buyerInventoryId: setup.buyerInventoryId,
        quantity: 1,
        actor: setup.buyer,
        idempotencyKey: "market-poor-" + randomUUID(),
      }),
    ).rejects.toMatchObject({ code: "INSUFFICIENT_FUNDS" });
    expect((await inventoryService.get(setup.buyerInventoryId, setup.buyer)).stacks).toEqual([]);
    expect((await moneyService.getAccount(setup.buyerAccount.id)).balanceMinorUnits).toBe("5");
    expect(await marketService.listOffers(setup.stationId)).toHaveLength(1);
  });

  it("serializes concurrent purchases of the last available item", async () => {
    if (!marketService || !inventoryService || !moneyService || !raw) {
      throw new Error("Missing database services");
    }
    const setup = await setupMarket(1, 100);
    const secondBuyer: MarketActor = { type: "player", id: randomUUID() };
    const secondInventoryId = await inventoryService.createContainer({
      ownerType: "player",
      ownerId: secondBuyer.id,
      capacityWeightGrams: 100_000,
      capacityVolumeCm3: 100_000,
    });
    const secondAccount = await moneyService.createAccount("player", secondBuyer.id, "GALACTIC");
    await raw`UPDATE currency_accounts SET balance_minor_units = 100 WHERE id = ${secondAccount.id}::uuid`;
    const results = await Promise.allSettled([
      marketService.purchaseSellOffer({
        offerId: setup.offer.id,
        buyerInventoryId: setup.buyerInventoryId,
        quantity: 1,
        actor: setup.buyer,
        idempotencyKey: "market-race-one-" + randomUUID(),
      }),
      marketService.purchaseSellOffer({
        offerId: setup.offer.id,
        buyerInventoryId: secondInventoryId,
        quantity: 1,
        actor: secondBuyer,
        idempotencyKey: "market-race-two-" + randomUUID(),
      }),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((result) => result.status === "rejected")).toHaveLength(1);
    const deliveredOne = (await inventoryService.get(setup.buyerInventoryId, setup.buyer)).stacks
      .length;
    const deliveredTwo = (await inventoryService.get(secondInventoryId, secondBuyer)).stacks.length;
    expect(deliveredOne + deliveredTwo).toBe(1);
    expect((await moneyService.getAccount(setup.sellerAccount.id)).balanceMinorUnits).toBe("10");
    const remaining = await moneyService.getAccount(setup.buyerAccount.id);
    const secondRemaining = await moneyService.getAccount(secondAccount.id);
    expect([remaining.balanceMinorUnits, secondRemaining.balanceMinorUnits].sort()).toEqual([
      "100",
      "90",
    ]);
  });
});
