import { createHash, randomUUID } from "node:crypto";
import type { Sql, TransactionSql } from "postgres";
import { AppError } from "../errors.js";

export type CurrencyKind = "galactic" | "regional" | "faction";
export type MoneyOwnerType = "player" | "crew" | "faction" | "npc" | "system" | "treasury";
export type MoneyActorType = "player" | "crew" | "system";

export interface CurrencyInput {
  readonly code: string;
  readonly name: string;
  readonly kind: CurrencyKind;
  readonly scopeId?: string;
  readonly fractionDigits?: number;
}

export interface MoneyActor {
  readonly type: MoneyActorType;
  readonly id: string;
}

export interface MoneyAccountView {
  readonly id: string;
  readonly ownerType: MoneyOwnerType;
  readonly ownerId: string;
  readonly currencyCode: string;
  readonly balanceMinorUnits: string;
  readonly revision: string;
}

export interface MoneyTransferResult {
  readonly operationKey: string;
  readonly fromAccountId: string;
  readonly toAccountId: string;
  readonly amountMinorUnits: string;
  readonly currencyCode: string;
  readonly fromBalanceMinorUnits: string;
  readonly toBalanceMinorUnits: string;
  readonly replayed: boolean;
}

export interface ExchangeRateInput {
  readonly sourceCurrencyCode: string;
  readonly targetCurrencyCode: string;
  readonly numerator: string;
  readonly denominator: string;
  readonly effectiveFrom: Date | string;
  readonly createdBy: string;
}

export interface ExchangeRateView {
  readonly sourceCurrencyCode: string;
  readonly targetCurrencyCode: string;
  readonly numerator: string;
  readonly denominator: string;
  readonly effectiveFrom: string;
}

interface CurrencyRow {
  currency_code: string;
  display_name: string;
  currency_kind: CurrencyKind;
  scope_id: string | null;
  fraction_digits: number;
}

interface AccountRow {
  id: string;
  owner_type: MoneyOwnerType;
  owner_id: string;
  currency_code: string;
  balance_minor_units: string;
  revision: string;
}

interface LedgerEntryRow {
  account_id: string;
  entry_type: "debit" | "credit";
  amount_minor_units: string;
  currency_code: string;
  balance_after_minor_units: string;
}

interface ExchangeRateRow {
  source_currency_code: string;
  target_currency_code: string;
  numerator: string;
  denominator: string;
  effective_from: Date | string;
}

const maxMinorUnits = 9_223_372_036_854_775_807n;
const currencyKinds = new Set<CurrencyKind>(["galactic", "regional", "faction"]);
const ownerTypes = new Set<MoneyOwnerType>([
  "player",
  "crew",
  "faction",
  "npc",
  "system",
  "treasury",
]);

function requiredText(value: string, field: string, max = 128): string {
  const normalized = value.trim();
  if (!normalized || normalized.length > max) {
    throw new AppError("Invalid " + field, 400, "VALIDATION_FAILED");
  }
  return normalized;
}

function currencyCode(value: string): string {
  const code = value.trim().toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9._-]{2,15}$/.test(code)) {
    throw new AppError("Invalid currency code", 400, "VALIDATION_FAILED");
  }
  return code;
}

function minorUnits(value: string, field = "amount"): string {
  const normalized = value.trim();
  if (!/^[1-9][0-9]{0,18}$/.test(normalized)) {
    throw new AppError("Invalid " + field, 400, "INVALID_MONEY_AMOUNT");
  }
  const parsed = BigInt(normalized);
  if (parsed > maxMinorUnits) {
    throw new AppError(field + " exceeds the supported range", 400, "INVALID_MONEY_AMOUNT");
  }
  return parsed.toString();
}

function accountId(value: string, field: string): string {
  const id = requiredText(value, field, 64);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
    throw new AppError("Invalid " + field, 400, "VALIDATION_FAILED");
  }
  return id;
}

function accountView(row: AccountRow): MoneyAccountView {
  return {
    id: row.id,
    ownerType: row.owner_type,
    ownerId: row.owner_id,
    currencyCode: row.currency_code,
    balanceMinorUnits: row.balance_minor_units,
    revision: row.revision,
  };
}

export class MoneyService {
  constructor(private readonly sql: Sql) {}

  async defineCurrency(input: CurrencyInput): Promise<void> {
    const code = currencyCode(input.code);
    const name = requiredText(input.name, "currency name", 64);
    if (!currencyKinds.has(input.kind)) {
      throw new AppError("Invalid currency kind", 400, "VALIDATION_FAILED");
    }
    const scopeId =
      input.kind === "galactic" ? null : requiredText(input.scopeId ?? "", "scopeId", 128);
    if (input.kind === "galactic" && input.scopeId !== undefined) {
      throw new AppError("Galactic currency cannot have a scope", 400, "VALIDATION_FAILED");
    }
    const fractionDigits = input.fractionDigits ?? 2;
    if (!Number.isSafeInteger(fractionDigits) || fractionDigits < 0 || fractionDigits > 6) {
      throw new AppError("Invalid currency precision", 400, "VALIDATION_FAILED");
    }

    // Without a conflict target, because parallel first requests can also collide on the index
    // that allows only one galactic currency.
    await this.sql`INSERT INTO currencies
      (currency_code, display_name, currency_kind, scope_id, fraction_digits)
      VALUES (${code}, ${name}, ${input.kind}, ${scopeId}, ${fractionDigits})
      ON CONFLICT DO NOTHING`;
    const [existing] = await this.sql<CurrencyRow[]>`SELECT currency_code, display_name,
      currency_kind, scope_id, fraction_digits FROM currencies WHERE currency_code = ${code}`;
    if (
      !existing ||
      existing.display_name !== name ||
      existing.currency_kind !== input.kind ||
      existing.scope_id !== scopeId ||
      existing.fraction_digits !== fractionDigits
    ) {
      throw new AppError("Currency code is already defined differently", 409, "CURRENCY_EXISTS");
    }
  }

  async createAccount(
    ownerTypeInput: MoneyOwnerType,
    ownerIdInput: string,
    currencyCodeInput: string,
  ): Promise<MoneyAccountView> {
    if (!ownerTypes.has(ownerTypeInput)) {
      throw new AppError("Invalid account owner type", 400, "VALIDATION_FAILED");
    }
    const ownerId = requiredText(ownerIdInput, "ownerId");
    const code = currencyCode(currencyCodeInput);
    const [currency] = await this.sql<Array<{ enabled: boolean }>>`
      SELECT enabled FROM currencies WHERE currency_code = ${code}
    `;
    if (!currency) throw new AppError("Currency does not exist", 404, "CURRENCY_NOT_FOUND");
    if (!currency.enabled) throw new AppError("Currency is disabled", 409, "CURRENCY_DISABLED");
    await this.sql`INSERT INTO currency_accounts
      (id, owner_type, owner_id, currency_code)
      VALUES (${randomUUID()}::uuid, ${ownerTypeInput}, ${ownerId}, ${code})
      ON CONFLICT (owner_type, owner_id, currency_code) DO NOTHING`;
    const [row] = await this.sql<AccountRow[]>`SELECT id, owner_type, owner_id, currency_code,
      balance_minor_units::text, revision::text FROM currency_accounts
      WHERE owner_type = ${ownerTypeInput} AND owner_id = ${ownerId} AND currency_code = ${code}`;
    if (!row) {
      throw new AppError("Currency does not exist", 404, "CURRENCY_NOT_FOUND");
    }
    return accountView(row);
  }

  async getAccount(idInput: string): Promise<MoneyAccountView> {
    const id = accountId(idInput, "accountId");
    const [row] = await this.sql<AccountRow[]>`SELECT id, owner_type, owner_id, currency_code,
      balance_minor_units::text, revision::text FROM currency_accounts WHERE id = ${id}::uuid`;
    if (!row) throw new AppError("Money account not found", 404, "MONEY_ACCOUNT_NOT_FOUND");
    return accountView(row);
  }

  async transfer(
    sourceId: string,
    targetId: string,
    actor: MoneyActor,
    amount: string,
    idempotencyKey: string,
  ): Promise<MoneyTransferResult> {
    return this.sql.begin((tx) =>
      this.transferWithin(tx, sourceId, targetId, actor, amount, idempotencyKey),
    );
  }

  /** Like `transfer`, as part of the caller's transaction. Check `replayed` before acting on it. */
  async transferWithin(
    tx: TransactionSql,
    sourceIdInput: string,
    targetIdInput: string,
    actor: MoneyActor,
    amountInput: string,
    idempotencyKey: string,
  ): Promise<MoneyTransferResult> {
    const sourceId = accountId(sourceIdInput, "sourceAccountId");
    const targetId = accountId(targetIdInput, "targetAccountId");
    if (sourceId === targetId) {
      throw new AppError("Source and target accounts must differ", 400, "INVALID_TRANSFER");
    }
    const actorId = requiredText(actor.id, "actorId");
    if (!["player", "crew", "system"].includes(actor.type)) {
      throw new AppError("Invalid money actor", 400, "VALIDATION_FAILED");
    }
    const amount = minorUnits(amountInput);
    if (!/^[A-Za-z0-9._:-]{8,128}$/.test(idempotencyKey)) {
      throw new AppError("A valid idempotency key is required", 400, "INVALID_IDEMPOTENCY_KEY");
    }
    const fingerprint = createHash("sha256")
      .update(
        JSON.stringify({
          action: "money.transfer",
          actor: { type: actor.type, id: actorId },
          sourceId,
          targetId,
          amount,
        }),
      )
      .digest("hex");

    const inserted = await tx`INSERT INTO money_operations
        (idempotency_key, fingerprint, action, actor_type, actor_id)
        VALUES (${idempotencyKey}, ${fingerprint}, 'money.transfer', ${actor.type}, ${actorId})
        ON CONFLICT (idempotency_key) DO NOTHING RETURNING idempotency_key`;
    if (inserted.length === 0) {
      const [existing] = await tx`SELECT fingerprint, action, actor_type, actor_id
          FROM money_operations WHERE idempotency_key = ${idempotencyKey}`;
      if (
        !existing ||
        existing.fingerprint !== fingerprint ||
        existing.action !== "money.transfer" ||
        existing.actor_type !== actor.type ||
        existing.actor_id !== actorId
      ) {
        throw new AppError(
          "Idempotency key was already used for a different operation",
          409,
          "IDEMPOTENCY_CONFLICT",
        );
      }
      const entries = await tx<LedgerEntryRow[]>`SELECT account_id, entry_type,
          amount_minor_units::text, currency_code, balance_after_minor_units::text
          FROM money_ledger_entries WHERE operation_key = ${idempotencyKey}`;
      const debit = entries.find(
        (entry) => entry.account_id === sourceId && entry.entry_type === "debit",
      );
      const credit = entries.find(
        (entry) => entry.account_id === targetId && entry.entry_type === "credit",
      );
      if (!debit || !credit) {
        throw new AppError("Money operation is incomplete", 500, "MONEY_LEDGER_INCONSISTENT");
      }
      return {
        operationKey: idempotencyKey,
        fromAccountId: sourceId,
        toAccountId: targetId,
        amountMinorUnits: debit.amount_minor_units,
        currencyCode: debit.currency_code,
        fromBalanceMinorUnits: debit.balance_after_minor_units,
        toBalanceMinorUnits: credit.balance_after_minor_units,
        replayed: true,
      };
    }

    const rows = await tx<AccountRow[]>`SELECT id, owner_type, owner_id, currency_code,
        balance_minor_units::text, revision::text FROM currency_accounts
        WHERE id IN (${sourceId}::uuid, ${targetId}::uuid)
        ORDER BY id FOR UPDATE`;
    const source = rows.find((row) => row.id === sourceId);
    const target = rows.find((row) => row.id === targetId);
    if (!source || !target) {
      throw new AppError("Money account not found", 404, "MONEY_ACCOUNT_NOT_FOUND");
    }
    const authorized =
      (actor.type === "player" || actor.type === "crew") &&
      source.owner_type === actor.type &&
      source.owner_id === actorId;
    const systemAuthorized =
      actor.type === "system" &&
      (source.owner_type === "system" || source.owner_type === "treasury") &&
      source.owner_id === actorId;
    if (!authorized && !systemAuthorized) {
      throw new AppError("Only the source account owner can transfer funds", 403, "FORBIDDEN");
    }
    if (source.currency_code !== target.currency_code) {
      throw new AppError("Currency conversion is required", 409, "CURRENCY_MISMATCH");
    }
    const [currency] = await tx<Array<{ enabled: boolean }>>`
        SELECT enabled FROM currencies WHERE currency_code = ${source.currency_code} FOR SHARE
      `;
    if (!currency || !currency.enabled) {
      throw new AppError("Currency is unavailable", 409, "CURRENCY_DISABLED");
    }

    const sourceBalance = BigInt(source.balance_minor_units);
    const targetBalance = BigInt(target.balance_minor_units);
    const amountValue = BigInt(amount);
    if (sourceBalance < amountValue) {
      throw new AppError("Insufficient funds", 409, "INSUFFICIENT_FUNDS");
    }
    if (targetBalance + amountValue > maxMinorUnits) {
      throw new AppError("Target balance exceeds supported range", 409, "MONEY_OVERFLOW");
    }
    const fromBalance = (sourceBalance - amountValue).toString();
    const toBalance = (targetBalance + amountValue).toString();

    await tx`UPDATE currency_accounts SET balance_minor_units = ${fromBalance},
        revision = revision + 1, updated_at = now() WHERE id = ${sourceId}::uuid`;
    await tx`UPDATE currency_accounts SET balance_minor_units = ${toBalance},
        revision = revision + 1, updated_at = now() WHERE id = ${targetId}::uuid`;
    await tx`INSERT INTO money_ledger_entries
        (operation_key, account_id, currency_code, entry_type, amount_minor_units, balance_after_minor_units)
        VALUES
        (${idempotencyKey}, ${sourceId}::uuid, ${source.currency_code}, 'debit', ${amount}, ${fromBalance}),
        (${idempotencyKey}, ${targetId}::uuid, ${target.currency_code}, 'credit', ${amount}, ${toBalance})`;

    return {
      operationKey: idempotencyKey,
      fromAccountId: sourceId,
      toAccountId: targetId,
      amountMinorUnits: amount,
      currencyCode: source.currency_code,
      fromBalanceMinorUnits: fromBalance,
      toBalanceMinorUnits: toBalance,
      replayed: false,
    };
  }

  async setExchangeRate(input: ExchangeRateInput): Promise<ExchangeRateView> {
    const source = currencyCode(input.sourceCurrencyCode);
    const target = currencyCode(input.targetCurrencyCode);
    if (source === target) {
      throw new AppError("Exchange currencies must differ", 400, "VALIDATION_FAILED");
    }
    const numerator = minorUnits(input.numerator, "rate numerator");
    const denominator = minorUnits(input.denominator, "rate denominator");
    const createdBy = requiredText(input.createdBy, "createdBy");
    const effectiveFrom = new Date(input.effectiveFrom);
    if (!Number.isFinite(effectiveFrom.getTime())) {
      throw new AppError("Invalid exchange effective date", 400, "VALIDATION_FAILED");
    }
    const currencies = await this.sql`
      SELECT currency_code FROM currencies
      WHERE currency_code IN (${source}, ${target})
    `;
    if (currencies.length !== 2) {
      throw new AppError("Currency does not exist", 404, "CURRENCY_NOT_FOUND");
    }
    await this.sql`INSERT INTO currency_exchange_rates
      (source_currency_code, target_currency_code, numerator, denominator, effective_from, created_by)
      VALUES (${source}, ${target}, ${numerator}, ${denominator}, ${effectiveFrom}, ${createdBy})
      ON CONFLICT (source_currency_code, target_currency_code, effective_from) DO NOTHING`;
    const [row] = await this.sql<
      ExchangeRateRow[]
    >`SELECT source_currency_code, target_currency_code,
      numerator::text, denominator::text, effective_from FROM currency_exchange_rates
      WHERE source_currency_code = ${source} AND target_currency_code = ${target}
        AND effective_from = ${effectiveFrom}`;
    if (!row || row.numerator !== numerator || row.denominator !== denominator) {
      throw new AppError(
        "An exchange rate already exists for that effective date",
        409,
        "EXCHANGE_RATE_EXISTS",
      );
    }
    return {
      sourceCurrencyCode: row.source_currency_code,
      targetCurrencyCode: row.target_currency_code,
      numerator: row.numerator,
      denominator: row.denominator,
      effectiveFrom: new Date(row.effective_from).toISOString(),
    };
  }

  async getExchangeRate(
    sourceInput: string,
    targetInput: string,
    at = new Date(),
  ): Promise<ExchangeRateView> {
    const source = currencyCode(sourceInput);
    const target = currencyCode(targetInput);
    if (!Number.isFinite(at.getTime())) {
      throw new AppError("Invalid exchange lookup date", 400, "VALIDATION_FAILED");
    }
    const [row] = await this.sql<
      ExchangeRateRow[]
    >`SELECT source_currency_code, target_currency_code,
      numerator::text, denominator::text, effective_from FROM currency_exchange_rates
      WHERE source_currency_code = ${source} AND target_currency_code = ${target}
        AND effective_from <= ${at}
      ORDER BY effective_from DESC LIMIT 1`;
    if (!row) throw new AppError("Exchange rate not found", 404, "EXCHANGE_RATE_NOT_FOUND");
    return {
      sourceCurrencyCode: row.source_currency_code,
      targetCurrencyCode: row.target_currency_code,
      numerator: row.numerator,
      denominator: row.denominator,
      effectiveFrom: new Date(row.effective_from).toISOString(),
    };
  }
}
