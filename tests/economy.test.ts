import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import postgres from "postgres";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { createPersistenceConnection } from "../src/server/persistence/client.js";
import { MoneyService, type MoneyActor } from "../src/server/economy/service.js";

const databaseUrl = process.env.DATABASE_URL;
const integration = databaseUrl ? describe : describe.skip;

integration("money ledger domain", () => {
  const connection = databaseUrl ? createPersistenceConnection(databaseUrl, 4) : null;
  const raw = databaseUrl ? postgres(databaseUrl, { max: 4, prepare: false }) : null;

  beforeAll(async () => {
    if (!connection) throw new Error("DATABASE_URL is required");
    await migrate(connection.db, { migrationsFolder: "migrations" });
  });

  afterAll(async () => {
    await Promise.all([connection?.close(), raw?.end({ timeout: 5 })]);
  });

  it("defines currencies, opens accounts and transfers funds idempotently", async () => {
    if (!raw) throw new Error("Missing database");
    const service = new MoneyService(raw);
    await service.defineCurrency({
      code: "GALACTIC",
      name: "Galactic Credit",
      kind: "galactic",
      fractionDigits: 2,
    });
    await service.defineCurrency({
      code: "GALACTIC",
      name: "Galactic Credit",
      kind: "galactic",
      fractionDigits: 2,
    });

    const actor: MoneyActor = { type: "player", id: randomUUID() };
    const recipient: MoneyActor = { type: "player", id: randomUUID() };
    const source = await service.createAccount("player", actor.id, "GALACTIC");
    const target = await service.createAccount("player", recipient.id, "GALACTIC");
    expect(await service.createAccount("player", actor.id, "GALACTIC")).toEqual(source);
    await raw`UPDATE currency_accounts SET balance_minor_units = 500 WHERE id = ${source.id}::uuid`;

    const key = "money-transfer-" + randomUUID();
    const result = await service.transfer(source.id, target.id, actor, "125", key);
    expect(result).toMatchObject({
      amountMinorUnits: "125",
      currencyCode: "GALACTIC",
      fromBalanceMinorUnits: "375",
      toBalanceMinorUnits: "125",
      replayed: false,
    });
    expect(await service.transfer(source.id, target.id, actor, "125", key)).toMatchObject({
      ...result,
      replayed: true,
    });
    await expect(service.transfer(source.id, target.id, actor, "126", key)).rejects.toMatchObject({
      code: "IDEMPOTENCY_CONFLICT",
    });
    await expect(
      service.transfer(
        source.id,
        target.id,
        { type: "player", id: randomUUID() },
        "1",
        key + "-unauth",
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      service.transfer(source.id, target.id, actor, "400", key + "-insufficient"),
    ).rejects.toMatchObject({ code: "INSUFFICIENT_FUNDS" });

    expect((await service.getAccount(source.id)).balanceMinorUnits).toBe("375");
    expect((await service.getAccount(target.id)).balanceMinorUnits).toBe("125");
    const entries = await raw`SELECT entry_type, amount_minor_units::text AS amount
      FROM money_ledger_entries WHERE operation_key = ${key} ORDER BY entry_type`;
    expect(entries).toEqual([
      { entry_type: "credit", amount: "125" },
      { entry_type: "debit", amount: "125" },
    ]);
    await expect(
      raw`UPDATE money_ledger_entries SET amount_minor_units = 126 WHERE operation_key = ${key}`,
    ).rejects.toThrow(/append-only/);
  });

  it("serializes concurrent debits so an account cannot be overdrawn", async () => {
    if (!raw) throw new Error("Missing database");
    const service = new MoneyService(raw);
    await service.defineCurrency({
      code: "GALACTIC",
      name: "Galactic Credit",
      kind: "galactic",
      fractionDigits: 2,
    });
    const actor: MoneyActor = { type: "player", id: randomUUID() };
    const source = await service.createAccount("player", actor.id, "GALACTIC");
    const targetOne = await service.createAccount("player", randomUUID(), "GALACTIC");
    const targetTwo = await service.createAccount("player", randomUUID(), "GALACTIC");
    await raw`UPDATE currency_accounts SET balance_minor_units = 100 WHERE id = ${source.id}::uuid`;

    const results = await Promise.allSettled([
      service.transfer(source.id, targetOne.id, actor, "80", "money-concurrent-" + randomUUID()),
      service.transfer(source.id, targetTwo.id, actor, "80", "money-concurrent-" + randomUUID()),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((result) => result.status === "rejected")).toHaveLength(1);
    expect((await service.getAccount(source.id)).balanceMinorUnits).toBe("20");
    const targetBalances = await Promise.all([
      service.getAccount(targetOne.id),
      service.getAccount(targetTwo.id),
    ]);
    expect(
      targetBalances.reduce((sum, account) => sum + BigInt(account.balanceMinorUnits), 0n),
    ).toBe(80n);
  });

  it("stores versioned exchange rates as exact rational values", async () => {
    if (!raw) throw new Error("Missing database");
    const service = new MoneyService(raw);
    await service.defineCurrency({
      code: "GALACTIC",
      name: "Galactic Credit",
      kind: "galactic",
      fractionDigits: 2,
    });
    const regionalCode = "R" + randomUUID().replaceAll("-", "").slice(0, 7).toUpperCase();
    await service.defineCurrency({
      code: regionalCode,
      name: "Regional Credit",
      kind: "regional",
      scopeId: "region-" + randomUUID(),
      fractionDigits: 2,
    });
    const effectiveFrom = new Date("2026-01-01T00:00:00.000Z");
    const input = {
      sourceCurrencyCode: "GALACTIC",
      targetCurrencyCode: regionalCode,
      numerator: "3",
      denominator: "2",
      effectiveFrom,
      createdBy: "test-admin",
    };
    expect(await service.setExchangeRate(input)).toMatchObject({
      sourceCurrencyCode: "GALACTIC",
      targetCurrencyCode: regionalCode,
      numerator: "3",
      denominator: "2",
    });
    expect(
      await service.getExchangeRate("GALACTIC", regionalCode, new Date("2026-02-01T00:00:00.000Z")),
    ).toMatchObject({ numerator: "3", denominator: "2" });
    await expect(service.setExchangeRate({ ...input, numerator: "4" })).rejects.toMatchObject({
      code: "EXCHANGE_RATE_EXISTS",
    });
    await expect(
      service.getExchangeRate("GALACTIC", regionalCode, new Date("2025-01-01T00:00:00.000Z")),
    ).rejects.toMatchObject({ code: "EXCHANGE_RATE_NOT_FOUND" });
  });
});
