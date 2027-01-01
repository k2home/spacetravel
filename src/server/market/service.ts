import { createHash, randomUUID } from "node:crypto";
import type { Sql, TransactionSql } from "postgres";
import { MoneyService } from "../economy/service.js";
import type { CrewRight } from "../crews/service.js";
import { crewCargo, crewOfHold, hasCrewRight } from "../crews/rights.js";
import { closeBooks, openBooks } from "../crews/trading.js";
import { AppError } from "../errors.js";
import { TradeBook } from "./book.js";

export interface MarketActor {
  readonly type: "player" | "crew";
  readonly id: string;
  /** Who trades for the crew. Without a member the crew itself acts, for example on a route. */
  readonly memberId?: string | undefined;
}

export interface MarketShopView {
  readonly id: string;
  readonly stationId: string;
  readonly name: string;
}

export interface MarketOfferView {
  readonly id: string;
  readonly shopId: string;
  readonly stationId: string;
  readonly shopName: string;
  readonly itemId: string;
  readonly itemName: string;
  readonly currencyCode: string;
  readonly unitPriceMinorUnits: string;
  readonly remainingQuantity: number;
  readonly status: "open" | "closed" | "cancelled";
  readonly createdAt: string;
}

export interface MarketPurchaseResult {
  readonly transactionId: string;
  readonly offerId: string;
  readonly buyerId: string;
  readonly sellerId: string;
  readonly quantity: number;
  readonly currencyCode: string;
  readonly totalPriceMinorUnits: string;
  readonly replayed: boolean;
}

interface ShopRow {
  id: string;
  station_id: string;
  owner_type: "player" | "crew";
  owner_id: string;
  shop_name: string;
}

interface OfferRow {
  id: string;
  shop_id: string;
  station_id: string;
  owner_type: "player" | "crew";
  owner_id: string;
  shop_name: string;
  offer_side: "buy" | "sell";
  item_id: string;
  definition_version: number;
  currency_code: string;
  unit_price_minor_units: string;
  initial_quantity: number;
  remaining_quantity: number;
  status: "open" | "closed" | "cancelled";
}

interface InventoryContainerRow {
  id: string;
  owner_type: string;
  owner_id: string;
  capacity_weight_grams: string;
  capacity_volume_cm3: string;
}

interface InventoryStackRow {
  id: string;
  quantity: number;
  item_id: string;
  definition_version: number;
  attributes: Record<string, unknown>;
}

interface ItemDefinitionRow {
  item_id: string;
  version: number;
  display_name: string;
  stack_limit: number;
  unit_weight_grams: string;
  unit_volume_cm3: string;
}

interface MoneyAccountRow {
  id: string;
  owner_type: string;
  owner_id: string;
  currency_code: string;
  balance_minor_units: string;
}

interface MarketOperationRow {
  fingerprint: string;
  action: string;
  actor_type: string;
  actor_id: string;
  result: Record<string, unknown> | null;
}

const isUuid = (value: string) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);

const maxMinorUnits = 9_223_372_036_854_775_807n;

function requiredText(value: string, field: string, max = 128): string {
  const normalized = value.trim();
  if (!normalized || normalized.length > max) {
    throw new AppError("Invalid " + field, 400, "VALIDATION_FAILED");
  }
  return normalized;
}

function uuid(value: string, field: string): string {
  const normalized = requiredText(value, field, 64);
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(normalized)
  ) {
    throw new AppError("Invalid " + field, 400, "VALIDATION_FAILED");
  }
  return normalized.toLowerCase();
}

function positiveInteger(value: number, field: string, maximum = 1_000_000): number {
  if (!Number.isSafeInteger(value) || value < 1 || value > maximum) {
    throw new AppError("Invalid " + field, 400, "VALIDATION_FAILED");
  }
  return value;
}

function minorUnits(value: string): string {
  const normalized = value.trim();
  if (!/^[1-9][0-9]{0,18}$/.test(normalized) || BigInt(normalized) > maxMinorUnits) {
    throw new AppError("Invalid unit price", 400, "INVALID_MONEY_AMOUNT");
  }
  return normalized;
}

function validateActor(actor: MarketActor): MarketActor {
  if (!["player", "crew"].includes(actor.type)) {
    throw new AppError("Invalid market actor", 400, "VALIDATION_FAILED");
  }
  const { type, memberId } = actor;
  return { type, id: requiredText(actor.id, "actorId"), ...(memberId ? { memberId } : {}) };
}

/** What the station keeps of a sale between players. The seller bears it. */
export interface MarketFee {
  /** The treasury, or the account of the player or crew that operates the station. */
  readonly accountId: string;
  /** Set if that is a crew. The fee appears in its books. */
  readonly crewId?: string | undefined;
  /** Hundredths of a percent of the price. */
  readonly basisPoints: number;
}

/** Holds the money of open buy offers. */
export const marketEscrowId = "market-escrow";

export class MarketService {
  private readonly money: MoneyService;
  readonly book: TradeBook;

  constructor(private readonly sql: Sql) {
    this.money = new MoneyService(sql);
    this.book = new TradeBook(sql);
  }

  async createShop(
    stationIdInput: string,
    actorInput: MarketActor,
    nameInput: string,
    idempotencyKey: string,
  ): Promise<MarketShopView> {
    const stationId = uuid(stationIdInput, "stationId");
    const actor = validateActor(actorInput);
    const name = requiredText(nameInput, "shop name", 64);
    return this.begin(actor, "trade_offers", async (tx) => {
      const claim = await this.claimOperation(tx, idempotencyKey, "market.shop.create", actor, {
        stationId,
        name,
      });
      if (claim.replay) return claim.result as unknown as MarketShopView;

      await this.assertStationTrade(tx, stationId);
      const id = randomUUID();
      try {
        await tx`INSERT INTO market_shops (id, station_id, owner_type, owner_id, shop_name)
          VALUES (${id}::uuid, ${stationId}::uuid, ${actor.type}, ${actor.id}, ${name})`;
      } catch (error) {
        const code =
          typeof error === "object" && error !== null && "code" in error ? error.code : undefined;
        if (code === "23505") {
          throw new AppError("Shop name already exists at this station", 409, "SHOP_EXISTS");
        }
        throw error;
      }
      const result = { id, stationId, name };
      await this.saveOperation(tx, idempotencyKey, result);
      return result;
    });
  }

  async createSellOffer(input: {
    readonly shopId: string;
    readonly inventoryContainerId: string;
    readonly stackId: string;
    readonly quantity: number;
    readonly currencyCode: string;
    readonly unitPriceMinorUnits: string;
    readonly actor: MarketActor;
    readonly idempotencyKey: string;
  }): Promise<{ id: string; shopId: string; quantity: number; unitPriceMinorUnits: string }> {
    const shopId = uuid(input.shopId, "shopId");
    const containerId = uuid(input.inventoryContainerId, "inventoryContainerId");
    const stackId = uuid(input.stackId, "stackId");
    const quantity = positiveInteger(input.quantity, "quantity");
    const currencyCode = requiredText(input.currencyCode, "currencyCode", 16).toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9._-]{2,15}$/.test(currencyCode)) {
      throw new AppError("Invalid currency code", 400, "VALIDATION_FAILED");
    }
    const unitPrice = minorUnits(input.unitPriceMinorUnits);
    if (BigInt(unitPrice) * BigInt(quantity) > maxMinorUnits) {
      throw new AppError("Offer total exceeds supported range", 400, "MONEY_OVERFLOW");
    }
    const actor = validateActor(input.actor);
    return this.begin(actor, "trade_offers", async (tx) => {
      const claim = await this.claimOperation(
        tx,
        input.idempotencyKey,
        "market.sell_offer.create",
        actor,
        {
          shopId,
          containerId,
          stackId,
          quantity,
          currencyCode,
          unitPrice,
        },
      );
      if (claim.replay)
        return claim.result as unknown as {
          id: string;
          shopId: string;
          quantity: number;
          unitPriceMinorUnits: string;
        };

      const [shop] = await tx<ShopRow[]>`SELECT id, station_id, owner_type, owner_id, shop_name
        FROM market_shops WHERE id = ${shopId}::uuid FOR UPDATE`;
      if (!shop) throw new AppError("Shop not found", 404, "SHOP_NOT_FOUND");
      if (shop.owner_type !== actor.type || shop.owner_id !== actor.id) {
        throw new AppError("Only the shop owner can list items", 403, "FORBIDDEN");
      }
      await this.assertStationTrade(tx, shop.station_id);
      const [currency] = await tx<Array<{ enabled: boolean }>>`
        SELECT enabled FROM currencies WHERE currency_code = ${currencyCode} FOR SHARE
      `;
      if (!currency) throw new AppError("Currency does not exist", 404, "CURRENCY_NOT_FOUND");
      if (!currency.enabled) throw new AppError("Currency is disabled", 409, "CURRENCY_DISABLED");

      await this.authorizeInventory(tx, containerId, actor, "withdraw");
      const [stack] = await tx<
        InventoryStackRow[]
      >`SELECT id, quantity, item_id, definition_version, attributes
        FROM inventory_stacks WHERE id = ${stackId}::uuid AND container_id = ${containerId}::uuid
        FOR UPDATE`;
      if (!stack) throw new AppError("Inventory stack not found", 404, "STACK_NOT_FOUND");
      if (quantity > stack.quantity) {
        throw new AppError("Listing quantity exceeds available items", 409, "INSUFFICIENT_ITEMS");
      }
      if (/^(mission|contract)\./.test(stack.item_id)) {
        throw new AppError("Entrusted cargo cannot be sold", 409, "ENTRUSTED_CARGO");
      }
      const [account] = await tx`SELECT id FROM currency_accounts
        WHERE owner_type = ${actor.type} AND owner_id = ${actor.id} AND currency_code = ${currencyCode}`;
      if (!account)
        throw new AppError("Seller money account not found", 404, "MONEY_ACCOUNT_NOT_FOUND");

      const offerId = randomUUID();
      if (quantity === stack.quantity) {
        await tx`DELETE FROM inventory_stacks WHERE id = ${stackId}::uuid`;
      } else {
        await tx`UPDATE inventory_stacks SET quantity = quantity - ${quantity}, updated_at = now()
          WHERE id = ${stackId}::uuid`;
      }
      await tx`UPDATE inventory_containers SET revision = revision + 1, updated_at = now()
        WHERE id = ${containerId}::uuid`;
      await tx`INSERT INTO market_offers
        (id, shop_id, offer_side, item_id, definition_version, currency_code,
         unit_price_minor_units, initial_quantity, remaining_quantity, status)
        VALUES (${offerId}::uuid, ${shopId}::uuid, 'sell', ${stack.item_id},
          ${stack.definition_version}, ${currencyCode}, ${unitPrice},
          ${quantity}, ${quantity}, 'open')`;
      await tx`INSERT INTO market_offer_escrow (offer_id, attributes, quantity)
        VALUES (${offerId}::uuid, ${JSON.stringify(stack.attributes)}::text::jsonb, ${quantity})`;
      await this.recordInventoryEvent(
        tx,
        input.idempotencyKey,
        "market.sell_offer.create",
        actor,
        containerId,
        stack.item_id,
        quantity,
        { offerId },
      );
      const result = { id: offerId, shopId, quantity, unitPriceMinorUnits: unitPrice };
      await this.saveOperation(tx, input.idempotencyKey, result);
      return result;
    });
  }

  async listOffers(
    stationIdInput: string,
    side: "sell" | "buy" = "sell",
  ): Promise<MarketOfferView[]> {
    const stationId = uuid(stationIdInput, "stationId");
    const rows = await this.sql<
      Array<{
        id: string;
        shop_id: string;
        station_id: string;
        shop_name: string;
        item_id: string;
        item_name: string;
        currency_code: string;
        unit_price_minor_units: string;
        remaining_quantity: number;
        status: "open" | "closed" | "cancelled";
        created_at: Date | string;
      }>
    >`SELECT offer.id, shop.id AS shop_id, shop.station_id, shop.shop_name,
        offer.item_id, definition.display_name AS item_name, offer.currency_code,
        offer.unit_price_minor_units::text, offer.remaining_quantity, offer.status, offer.created_at
      FROM market_offers offer
      JOIN market_shops shop ON shop.id = offer.shop_id
      JOIN stations station ON station.id = shop.station_id AND station.status = 'operational'
      JOIN station_services service ON service.station_id = station.id
        AND service.service_type = 'trade' AND service.enabled = true
      JOIN item_definitions definition
        ON definition.item_id = offer.item_id AND definition.version = offer.definition_version
      WHERE shop.station_id = ${stationId}::uuid AND offer.offer_side = ${side}
        AND offer.status = 'open'
      ORDER BY offer.created_at, offer.id`;
    return rows.map((row) => ({
      id: row.id,
      shopId: row.shop_id,
      stationId: row.station_id,
      shopName: row.shop_name,
      itemId: row.item_id,
      itemName: row.item_name,
      currencyCode: row.currency_code,
      unitPriceMinorUnits: row.unit_price_minor_units,
      remainingQuantity: row.remaining_quantity,
      status: row.status,
      createdAt: new Date(row.created_at).toISOString(),
    }));
  }

  async purchaseSellOffer(input: {
    readonly offerId: string;
    readonly buyerInventoryId: string;
    readonly quantity: number;
    /** Price the buyer saw. The purchase fails if the seller has changed it since. */
    readonly expectedUnitPrice?: string | undefined;
    readonly fee?: MarketFee | undefined;
    readonly actor: MarketActor;
    readonly idempotencyKey: string;
  }): Promise<MarketPurchaseResult> {
    const offerId = uuid(input.offerId, "offerId");
    const buyerInventoryId = uuid(input.buyerInventoryId, "buyerInventoryId");
    const quantity = positiveInteger(input.quantity, "quantity");
    const actor = validateActor(input.actor);
    return this.begin(
      actor,
      "trade",
      async (tx) => {
        const claim = await this.claimOperation(
          tx,
          input.idempotencyKey,
          "market.sell_offer.purchase",
          actor,
          {
            offerId,
            buyerInventoryId,
            quantity,
          },
        );
        if (claim.replay) {
          return { ...(claim.result as unknown as MarketPurchaseResult), replayed: true };
        }

        const [offer] = await tx<OfferRow[]>`SELECT offer.id, offer.shop_id, shop.station_id,
        shop.owner_type, shop.owner_id, shop.shop_name, offer.offer_side, offer.item_id,
        offer.definition_version, offer.currency_code, offer.unit_price_minor_units::text,
        offer.initial_quantity, offer.remaining_quantity, offer.status
        FROM market_offers offer
        JOIN market_shops shop ON shop.id = offer.shop_id
        WHERE offer.id = ${offerId}::uuid
        FOR UPDATE OF offer, shop`;
        if (!offer) throw new AppError("Market offer not found", 404, "OFFER_NOT_FOUND");
        if (offer.offer_side !== "sell" || offer.status !== "open") {
          throw new AppError("Market offer is not available", 409, "OFFER_UNAVAILABLE");
        }
        if (await this.isOwn(tx, offer, actor)) {
          throw new AppError("You cannot purchase your own offer", 409, "OWN_OFFER");
        }
        if (
          input.expectedUnitPrice !== undefined &&
          input.expectedUnitPrice !== offer.unit_price_minor_units
        ) {
          throw new AppError("The price of this offer has changed", 409, "PRICE_CHANGED");
        }
        if (quantity > offer.remaining_quantity) {
          throw new AppError(
            "Purchase quantity exceeds offer quantity",
            409,
            "OFFER_QUANTITY_EXCEEDED",
          );
        }
        await this.assertStationTrade(tx, offer.station_id);
        const [escrow] = await tx<Array<{ attributes: Record<string, unknown>; quantity: number }>>`
        SELECT attributes, quantity FROM market_offer_escrow WHERE offer_id = ${offerId}::uuid FOR UPDATE
      `;
        if (!escrow || escrow.quantity !== offer.remaining_quantity || quantity > escrow.quantity) {
          throw new AppError(
            "Market item escrow is inconsistent",
            500,
            "MARKET_ESCROW_INCONSISTENT",
          );
        }
        const buyerContainer = await this.authorizeInventory(
          tx,
          buyerInventoryId,
          actor,
          "deposit",
        );
        const [definition] = await tx<ItemDefinitionRow[]>`SELECT item_id, version, display_name,
        stack_limit, unit_weight_grams::text, unit_volume_cm3::text
        FROM item_definitions WHERE item_id = ${offer.item_id} AND version = ${offer.definition_version}`;
        if (!definition)
          throw new AppError("Item definition not found", 500, "ITEM_DEFINITION_NOT_FOUND");

        const accounts = await tx<MoneyAccountRow[]>`SELECT id, owner_type, owner_id, currency_code,
        balance_minor_units::text FROM currency_accounts
        WHERE (owner_type = ${actor.type} AND owner_id = ${actor.id} AND currency_code = ${offer.currency_code})
           OR (owner_type = ${offer.owner_type} AND owner_id = ${offer.owner_id} AND currency_code = ${offer.currency_code})
           OR id = ${input.fee?.accountId ?? null}::uuid
        ORDER BY id FOR UPDATE`;
        const buyerAccount = accounts.find(
          (account) => account.owner_type === actor.type && account.owner_id === actor.id,
        );
        const sellerAccount = accounts.find(
          (account) =>
            account.owner_type === offer.owner_type && account.owner_id === offer.owner_id,
        );
        if (!buyerAccount)
          throw new AppError("Buyer money account not found", 404, "MONEY_ACCOUNT_NOT_FOUND");
        if (!sellerAccount)
          throw new AppError("Seller money account not found", 404, "MONEY_ACCOUNT_NOT_FOUND");
        const [currency] = await tx<Array<{ enabled: boolean }>>`
        SELECT enabled FROM currencies WHERE currency_code = ${offer.currency_code} FOR SHARE
      `;
        if (!currency || !currency.enabled) {
          throw new AppError("Currency is unavailable", 409, "CURRENCY_DISABLED");
        }

        const unitPrice = BigInt(offer.unit_price_minor_units);
        const total = unitPrice * BigInt(quantity);
        if (total > maxMinorUnits)
          throw new AppError("Purchase total exceeds supported range", 409, "MONEY_OVERFLOW");
        const buyerBalance = BigInt(buyerAccount.balance_minor_units);
        const sellerBalance = BigInt(sellerAccount.balance_minor_units);
        if (buyerBalance < total)
          throw new AppError("Insufficient funds", 409, "INSUFFICIENT_FUNDS");
        if (sellerBalance + total > maxMinorUnits) {
          throw new AppError("Seller balance exceeds supported range", 409, "MONEY_OVERFLOW");
        }

        await this.addInventoryItems(tx, buyerContainer, definition, escrow.attributes, quantity);
        const buyerAfter = (buyerBalance - total).toString();
        const sellerAfter = (sellerBalance + total).toString();
        await tx`UPDATE currency_accounts SET balance_minor_units = ${buyerAfter},
        revision = revision + 1, updated_at = now() WHERE id = ${buyerAccount.id}::uuid`;
        await tx`UPDATE currency_accounts SET balance_minor_units = ${sellerAfter},
        revision = revision + 1, updated_at = now() WHERE id = ${sellerAccount.id}::uuid`;
        const moneyKey = "market:" + input.idempotencyKey;
        await tx`INSERT INTO money_operations
        (idempotency_key, fingerprint, action, actor_type, actor_id)
        VALUES (${moneyKey}, ${claim.fingerprint}, 'market.sell_offer.purchase', ${actor.type}, ${actor.id})`;
        await tx`INSERT INTO money_ledger_entries
        (operation_key, account_id, currency_code, entry_type, amount_minor_units, balance_after_minor_units)
        VALUES
        (${moneyKey}, ${buyerAccount.id}::uuid, ${offer.currency_code}, 'debit', ${total.toString()}, ${buyerAfter}),
        (${moneyKey}, ${sellerAccount.id}::uuid, ${offer.currency_code}, 'credit', ${total.toString()}, ${sellerAfter})`;

        const fee = await this.chargeFee(
          tx,
          input.fee,
          sellerAccount.id,
          { type: offer.owner_type, id: offer.owner_id },
          total,
          input.idempotencyKey,
        );
        const remaining = offer.remaining_quantity - quantity;
        await tx`UPDATE market_offers SET remaining_quantity = ${remaining},
        status = ${remaining === 0 ? "closed" : "open"}, revision = revision + 1, updated_at = now()
        WHERE id = ${offerId}::uuid`;
        if (remaining === 0) {
          await tx`DELETE FROM market_offer_escrow WHERE offer_id = ${offerId}::uuid`;
        } else {
          await tx`UPDATE market_offer_escrow SET quantity = ${remaining}, updated_at = now()
          WHERE offer_id = ${offerId}::uuid`;
        }
        await this.recordInventoryEvent(
          tx,
          input.idempotencyKey,
          "market.sell_offer.purchase",
          actor,
          buyerInventoryId,
          offer.item_id,
          quantity,
          {
            offerId,
            unitPriceMinorUnits: offer.unit_price_minor_units,
            totalPriceMinorUnits: total.toString(),
          },
        );
        const transactionId = randomUUID();
        await tx`INSERT INTO market_transactions
        (id, idempotency_key, offer_id, buyer_type, buyer_id, seller_type, seller_id,
         item_id, quantity, currency_code, unit_price_minor_units, total_price_minor_units,
         fee_minor_units)
        VALUES (${transactionId}::uuid, ${input.idempotencyKey}, ${offerId}::uuid,
          ${actor.type}, ${actor.id}, ${offer.owner_type}, ${offer.owner_id},
          ${offer.item_id}, ${quantity}, ${offer.currency_code}, ${unitPrice.toString()}, ${total.toString()},
          ${fee})`;
        await this.notifyOwner(tx, offer, "market.sold", quantity, input.idempotencyKey);
        await this.book.record(tx, {
          owner: { type: offer.owner_type, id: offer.owner_id },
          side: "sell",
          stationId: offer.station_id,
          itemId: offer.item_id,
          quantity,
          totalMinorUnits: total.toString(),
        });
        await this.book.record(tx, {
          owner: actor,
          side: "buy",
          stationId: offer.station_id,
          itemId: offer.item_id,
          quantity,
          totalMinorUnits: total.toString(),
        });
        const result: MarketPurchaseResult = {
          transactionId,
          offerId,
          buyerId: actor.id,
          sellerId: offer.owner_id,
          quantity,
          currencyCode: offer.currency_code,
          totalPriceMinorUnits: total.toString(),
          replayed: false,
        };
        await this.saveOperation(tx, input.idempotencyKey, result);
        return result;
      },
      offerId,
      input.fee?.crewId,
    );
  }

  async cancelSellOffer(input: {
    readonly offerId: string;
    readonly destinationInventoryId: string;
    readonly actor: MarketActor;
    readonly idempotencyKey: string;
  }): Promise<{ offerId: string; returnedQuantity: number }> {
    const offerId = uuid(input.offerId, "offerId");
    const destinationId = uuid(input.destinationInventoryId, "destinationInventoryId");
    const actor = validateActor(input.actor);
    return this.begin(actor, "trade_offers", async (tx) => {
      const claim = await this.claimOperation(
        tx,
        input.idempotencyKey,
        "market.sell_offer.cancel",
        actor,
        {
          offerId,
          destinationId,
        },
      );
      if (claim.replay) {
        return claim.result as unknown as { offerId: string; returnedQuantity: number };
      }
      const [offer] = await tx<OfferRow[]>`SELECT offer.id, offer.shop_id, shop.station_id,
        shop.owner_type, shop.owner_id, shop.shop_name, offer.offer_side, offer.item_id,
        offer.definition_version, offer.currency_code, offer.unit_price_minor_units::text,
        offer.initial_quantity, offer.remaining_quantity, offer.status
        FROM market_offers offer
        JOIN market_shops shop ON shop.id = offer.shop_id
        WHERE offer.id = ${offerId}::uuid
        FOR UPDATE OF offer, shop`;
      if (!offer) throw new AppError("Market offer not found", 404, "OFFER_NOT_FOUND");
      if (offer.offer_side !== "sell" || offer.status !== "open") {
        throw new AppError("Market offer is not available", 409, "OFFER_UNAVAILABLE");
      }
      if (offer.owner_type !== actor.type || offer.owner_id !== actor.id) {
        throw new AppError("Only the seller can cancel this offer", 403, "FORBIDDEN");
      }
      const [escrow] = await tx<Array<{ attributes: Record<string, unknown>; quantity: number }>>`
        SELECT attributes, quantity FROM market_offer_escrow WHERE offer_id = ${offerId}::uuid FOR UPDATE
      `;
      if (!escrow || escrow.quantity !== offer.remaining_quantity) {
        throw new AppError("Market item escrow is inconsistent", 500, "MARKET_ESCROW_INCONSISTENT");
      }
      const container = await this.authorizeInventory(tx, destinationId, actor, "deposit");
      const [definition] = await tx<ItemDefinitionRow[]>`SELECT item_id, version, display_name,
        stack_limit, unit_weight_grams::text, unit_volume_cm3::text
        FROM item_definitions WHERE item_id = ${offer.item_id} AND version = ${offer.definition_version}`;
      if (!definition)
        throw new AppError("Item definition not found", 500, "ITEM_DEFINITION_NOT_FOUND");
      await this.addInventoryItems(tx, container, definition, escrow.attributes, escrow.quantity);
      await tx`DELETE FROM market_offer_escrow WHERE offer_id = ${offerId}::uuid`;
      await tx`UPDATE market_offers SET remaining_quantity = 0, status = 'cancelled',
        revision = revision + 1, updated_at = now() WHERE id = ${offerId}::uuid`;
      await this.recordInventoryEvent(
        tx,
        input.idempotencyKey,
        "market.sell_offer.cancel",
        actor,
        destinationId,
        offer.item_id,
        escrow.quantity,
        { offerId },
      );
      const result = { offerId, returnedQuantity: escrow.quantity };
      await this.saveOperation(tx, input.idempotencyKey, result);
      return result;
    });
  }

  /** Reserves the full price, so that every delivery to this offer is certain to be paid. */
  async createBuyOffer(input: {
    readonly shopId: string;
    readonly itemId: string;
    readonly quantity: number;
    readonly currencyCode: string;
    readonly unitPriceMinorUnits: string;
    readonly actor: MarketActor;
    readonly idempotencyKey: string;
  }): Promise<{ id: string }> {
    const shopId = uuid(input.shopId, "shopId");
    const itemId = requiredText(input.itemId, "itemId");
    const quantity = positiveInteger(input.quantity, "quantity");
    const unitPrice = minorUnits(input.unitPriceMinorUnits);
    const total = BigInt(unitPrice) * BigInt(quantity);
    if (total > maxMinorUnits) {
      throw new AppError("Offer total exceeds supported range", 400, "MONEY_OVERFLOW");
    }
    const { currencyCode, idempotencyKey } = input;
    const actor = validateActor(input.actor);
    const escrow = await this.money.createAccount("system", marketEscrowId, currencyCode);
    return this.begin(actor, "trade_offers", async (tx) => {
      const action = "market.buy_offer.create";
      const claim = await this.claimOperation(tx, idempotencyKey, action, actor, {
        shopId,
        itemId,
        quantity,
        currencyCode,
        unitPrice,
      });
      if (claim.replay) return claim.result as unknown as { id: string };
      const [shop] = await tx<ShopRow[]>`SELECT id, station_id, owner_type, owner_id, shop_name
        FROM market_shops WHERE id = ${shopId}::uuid FOR UPDATE`;
      if (!shop) throw new AppError("Shop not found", 404, "SHOP_NOT_FOUND");
      if (shop.owner_type !== actor.type || shop.owner_id !== actor.id) {
        throw new AppError("Only the shop owner can request items", 403, "FORBIDDEN");
      }
      await this.assertStationTrade(tx, shop.station_id);
      const [definition] = await tx<Array<{ version: number }>>`SELECT version
        FROM item_definitions WHERE item_id = ${itemId} ORDER BY version DESC LIMIT 1`;
      if (!definition) throw new AppError("Item not found", 404, "ITEM_NOT_FOUND");
      const [account] = await tx<Array<{ id: string }>>`SELECT id FROM currency_accounts
        WHERE owner_type = ${actor.type} AND owner_id = ${actor.id}
          AND currency_code = ${currencyCode}`;
      if (!account) {
        throw new AppError("Buyer money account not found", 404, "MONEY_ACCOUNT_NOT_FOUND");
      }
      const key = "market:" + idempotencyKey;
      await this.money.transferWithin(tx, account.id, escrow.id, actor, total.toString(), key);
      const result = { id: randomUUID() };
      await tx`INSERT INTO market_offers
        (id, shop_id, offer_side, item_id, definition_version, currency_code,
         unit_price_minor_units, initial_quantity, remaining_quantity, status)
        VALUES (${result.id}::uuid, ${shopId}::uuid, 'buy', ${itemId}, ${definition.version},
          ${currencyCode}, ${unitPrice}, ${quantity}, ${quantity}, 'open')`;
      await this.logForCrew(tx, actor, action, { itemId, quantity });
      await this.saveOperation(tx, idempotencyKey, result);
      return result;
    });
  }

  /** Delivers items to a buy offer. The seller is paid at once, the buyer collects the items. */
  async fulfilBuyOffer(input: {
    readonly offerId: string;
    readonly inventoryContainerId: string;
    readonly stackId: string;
    readonly quantity: number;
    readonly fee?: MarketFee | undefined;
    readonly actor: MarketActor;
    readonly idempotencyKey: string;
  }): Promise<void> {
    const offerId = uuid(input.offerId, "offerId");
    const containerId = uuid(input.inventoryContainerId, "inventoryContainerId");
    const stackId = uuid(input.stackId, "stackId");
    const quantity = positiveInteger(input.quantity, "quantity");
    const actor = validateActor(input.actor);
    const { idempotencyKey } = input;
    const action = "market.buy_offer.fulfil";
    const deliver = async (tx: TransactionSql) => {
      const claim = await this.claimOperation(tx, idempotencyKey, action, actor, {
        offerId,
        containerId,
        stackId,
        quantity,
      });
      if (claim.replay) return;
      const offer = await this.lockBuyOffer(tx, offerId);
      if (offer.status !== "open") {
        throw new AppError("Market offer is not available", 409, "OFFER_UNAVAILABLE");
      }
      if (await this.isOwn(tx, offer, actor)) {
        throw new AppError("You cannot deliver to your own offer", 409, "OWN_OFFER");
      }
      if (quantity > offer.remaining_quantity) {
        throw new AppError(
          "Delivery quantity exceeds requested quantity",
          409,
          "OFFER_QUANTITY_EXCEEDED",
        );
      }
      await this.assertStationTrade(tx, offer.station_id);
      await this.authorizeInventory(tx, containerId, actor, "withdraw");
      const [stack] = await tx<InventoryStackRow[]>`
        SELECT id, quantity, item_id, definition_version, attributes
        FROM inventory_stacks WHERE id = ${stackId}::uuid AND container_id = ${containerId}::uuid
        FOR UPDATE`;
      if (!stack) throw new AppError("Inventory stack not found", 404, "STACK_NOT_FOUND");
      // Items with individual attributes are not interchangeable and need a sell offer.
      if (
        stack.item_id !== offer.item_id ||
        stack.definition_version !== offer.definition_version ||
        Object.keys(stack.attributes).length > 0
      ) {
        throw new AppError("The offer requests a different item", 409, "ITEM_NOT_WANTED");
      }
      if (quantity > stack.quantity) {
        throw new AppError("Delivery quantity exceeds available items", 409, "INSUFFICIENT_ITEMS");
      }
      if (quantity === stack.quantity) {
        await tx`DELETE FROM inventory_stacks WHERE id = ${stackId}::uuid`;
      } else {
        await tx`UPDATE inventory_stacks SET quantity = quantity - ${quantity}, updated_at = now()
          WHERE id = ${stackId}::uuid`;
      }
      await tx`UPDATE inventory_containers SET revision = revision + 1, updated_at = now()
        WHERE id = ${containerId}::uuid`;
      const total = (BigInt(offer.unit_price_minor_units) * BigInt(quantity)).toString();
      // All accounts at once and in order, so that parallel deliveries cannot block each other.
      const accounts = await tx<Array<{ id: string; owner_type: string }>>`
        SELECT id, owner_type FROM currency_accounts WHERE currency_code = ${offer.currency_code}
          AND ((owner_type = 'system' AND owner_id = ${marketEscrowId})
            OR (owner_type = ${actor.type} AND owner_id = ${actor.id})
            OR id = ${input.fee?.accountId ?? null}::uuid)
        ORDER BY id FOR UPDATE`;
      await this.payFromEscrow(tx, offer, actor, total, idempotencyKey);
      const seller = accounts.find((account) => account.owner_type === actor.type)!;
      const fee = await this.chargeFee(
        tx,
        input.fee,
        seller.id,
        actor,
        BigInt(total),
        idempotencyKey,
      );
      const remaining = offer.remaining_quantity - quantity;
      await tx`UPDATE market_offers SET remaining_quantity = ${remaining},
        status = ${remaining === 0 ? "closed" : "open"}, revision = revision + 1, updated_at = now()
        WHERE id = ${offerId}::uuid`;
      await tx`INSERT INTO market_offer_escrow (offer_id, quantity)
        VALUES (${offerId}::uuid, ${quantity})
        ON CONFLICT (offer_id) DO UPDATE
          SET quantity = market_offer_escrow.quantity + EXCLUDED.quantity, updated_at = now()`;
      await this.recordInventoryEvent(
        tx,
        idempotencyKey,
        action,
        actor,
        containerId,
        offer.item_id,
        quantity,
        { offerId, totalPriceMinorUnits: total },
      );
      await tx`INSERT INTO market_transactions
        (id, idempotency_key, offer_id, buyer_type, buyer_id, seller_type, seller_id,
         item_id, quantity, currency_code, unit_price_minor_units, total_price_minor_units,
         fee_minor_units)
        VALUES (${randomUUID()}::uuid, ${idempotencyKey}, ${offerId}::uuid,
          ${offer.owner_type}, ${offer.owner_id}, ${actor.type}, ${actor.id},
          ${offer.item_id}, ${quantity}, ${offer.currency_code},
          ${offer.unit_price_minor_units}, ${total}, ${fee})`;
      await this.notifyOwner(tx, offer, "market.delivered", quantity, idempotencyKey);
      await this.book.record(tx, {
        owner: actor,
        side: "sell",
        stationId: offer.station_id,
        itemId: offer.item_id,
        quantity,
        totalMinorUnits: total,
      });
      await this.book.record(tx, {
        owner: { type: offer.owner_type, id: offer.owner_id },
        side: "buy",
        stationId: offer.station_id,
        itemId: offer.item_id,
        quantity,
        totalMinorUnits: total,
      });
      await this.saveOperation(tx, idempotencyKey, { offerId, quantity });
    };
    await this.begin(actor, "trade", deliver, undefined, input.fee?.crewId);
  }

  /** Hands delivered items to the owner of a buy offer, also after it was closed. */
  async collectBuyOffer(input: {
    readonly offerId: string;
    readonly destinationInventoryId: string;
    readonly quantity: number;
    readonly actor: MarketActor;
    readonly idempotencyKey: string;
  }): Promise<void> {
    const offerId = uuid(input.offerId, "offerId");
    const destinationId = uuid(input.destinationInventoryId, "destinationInventoryId");
    const quantity = positiveInteger(input.quantity, "quantity");
    const actor = validateActor(input.actor);
    const { idempotencyKey } = input;
    const action = "market.buy_offer.collect";
    await this.begin(actor, "trade_offers", async (tx) => {
      const claim = await this.claimOperation(tx, idempotencyKey, action, actor, {
        offerId,
        destinationId,
        quantity,
      });
      if (claim.replay) return;
      const offer = await this.lockBuyOffer(tx, offerId, actor);
      const [delivered] = await tx<Array<{ quantity: number }>>`
        SELECT quantity FROM market_offer_escrow WHERE offer_id = ${offerId}::uuid FOR UPDATE`;
      if (!delivered || quantity > delivered.quantity) {
        throw new AppError(
          "Collection quantity exceeds delivered items",
          409,
          "INSUFFICIENT_ITEMS",
        );
      }
      const container = await this.authorizeInventory(tx, destinationId, actor, "deposit");
      const [definition] = await tx<ItemDefinitionRow[]>`SELECT item_id, version, display_name,
        stack_limit, unit_weight_grams::text, unit_volume_cm3::text
        FROM item_definitions
        WHERE item_id = ${offer.item_id} AND version = ${offer.definition_version}`;
      if (!definition) {
        throw new AppError("Item definition not found", 500, "ITEM_DEFINITION_NOT_FOUND");
      }
      await this.addInventoryItems(tx, container, definition, {}, quantity);
      if (quantity === delivered.quantity) {
        await tx`DELETE FROM market_offer_escrow WHERE offer_id = ${offerId}::uuid`;
      } else {
        await tx`UPDATE market_offer_escrow SET quantity = quantity - ${quantity},
          updated_at = now() WHERE offer_id = ${offerId}::uuid`;
      }
      await this.recordInventoryEvent(
        tx,
        idempotencyKey,
        action,
        actor,
        destinationId,
        offer.item_id,
        quantity,
        { offerId },
      );
      await this.saveOperation(tx, idempotencyKey, { offerId, quantity });
    });
  }

  /** Refunds the money for everything not delivered yet. Delivered items stay collectable. */
  async cancelBuyOffer(input: {
    readonly offerId: string;
    readonly actor: MarketActor;
    readonly idempotencyKey: string;
  }): Promise<void> {
    const offerId = uuid(input.offerId, "offerId");
    const actor = validateActor(input.actor);
    const { idempotencyKey } = input;
    await this.begin(actor, "trade_offers", async (tx) => {
      const action = "market.buy_offer.cancel";
      const claim = await this.claimOperation(tx, idempotencyKey, action, actor, { offerId });
      if (claim.replay) return;
      const offer = await this.lockBuyOffer(tx, offerId, actor);
      if (offer.status !== "open") {
        throw new AppError("Market offer is not available", 409, "OFFER_UNAVAILABLE");
      }
      const refund = BigInt(offer.unit_price_minor_units) * BigInt(offer.remaining_quantity);
      await this.payFromEscrow(tx, offer, actor, refund.toString(), idempotencyKey);
      await tx`UPDATE market_offers SET remaining_quantity = 0, status = 'cancelled',
        revision = revision + 1, updated_at = now() WHERE id = ${offerId}::uuid`;
      const open = { itemId: offer.item_id, quantity: offer.remaining_quantity };
      await this.logForCrew(tx, actor, action, open);
      await this.saveOperation(tx, idempotencyKey, { offerId });
    });
  }

  async renameShop(shopIdInput: string, nameInput: string, actorInput: MarketActor): Promise<void> {
    const shopId = uuid(shopIdInput, "shopId");
    const name = requiredText(nameInput, "shop name", 64);
    const actor = validateActor(actorInput);
    try {
      const updated = await this.begin(
        actor,
        "trade_offers",
        (tx) => tx`UPDATE market_shops SET shop_name = ${name}, updated_at = now()
          WHERE id = ${shopId}::uuid AND owner_type = ${actor.type} AND owner_id = ${actor.id}
          RETURNING id`,
      );
      if (!updated.length) throw new AppError("Shop not found", 404, "SHOP_NOT_FOUND");
    } catch (error) {
      if (typeof error === "object" && error && "code" in error && error.code === "23505") {
        throw new AppError("Shop name already exists at this station", 409, "SHOP_EXISTS");
      }
      throw error;
    }
  }

  /** Only for sell offers. Buy offers have reserved their total price. */
  async changePrice(offerIdInput: string, price: string, actorInput: MarketActor): Promise<void> {
    const offerId = uuid(offerIdInput, "offerId");
    const unitPrice = minorUnits(price);
    const actor = validateActor(actorInput);
    await this.begin(actor, "trade_offers", async (tx) => {
      const [offer] = await tx<Array<{ remaining_quantity: number; status: string }>>`
        SELECT offer.remaining_quantity, offer.status
        FROM market_offers offer JOIN market_shops shop ON shop.id = offer.shop_id
        WHERE offer.id = ${offerId}::uuid AND offer.offer_side = 'sell'
          AND shop.owner_type = ${actor.type} AND shop.owner_id = ${actor.id}
        FOR UPDATE OF offer`;
      if (!offer) throw new AppError("Market offer not found", 404, "OFFER_NOT_FOUND");
      if (offer.status !== "open") {
        throw new AppError("Market offer is not available", 409, "OFFER_UNAVAILABLE");
      }
      if (BigInt(unitPrice) * BigInt(offer.remaining_quantity) > maxMinorUnits) {
        throw new AppError("Offer total exceeds supported range", 400, "MONEY_OVERFLOW");
      }
      await tx`UPDATE market_offers SET unit_price_minor_units = ${unitPrice},
        revision = revision + 1, updated_at = now() WHERE id = ${offerId}::uuid`;
    });
  }

  /**
   * Every trade runs here. For a crew it checks the right of the member with the crew locked and
   * books the result, so a trade never goes past the treasury and its records.
   */
  private async begin<T>(
    actor: MarketActor,
    right: CrewRight,
    run: (tx: TransactionSql) => Promise<T>,
    /** Its seller may be a crew as well. */
    offerId?: string,
    /** A crew that receives the market fee. */
    feeCrewId?: string,
  ): Promise<T> {
    const result = await this.sql.begin(async (tx) => {
      const crewIds = actor.type === "crew" && isUuid(actor.id) ? [actor.id] : [];
      if (offerId !== undefined) {
        const [seller] = await tx<Array<{ owner_id: string }>>`SELECT shop.owner_id
          FROM market_offers offer JOIN market_shops shop ON shop.id = offer.shop_id
          WHERE offer.id = ${offerId}::uuid AND shop.owner_type = 'crew'`;
        if (seller && isUuid(seller.owner_id)) crewIds.push(seller.owner_id);
      }
      if (feeCrewId) crewIds.push(feeCrewId);
      const books = await openBooks(tx, [...new Set(crewIds)]);
      if (actor.memberId && !(await hasCrewRight(tx, actor.id, actor.memberId, right))) {
        throw new AppError("Missing crew right", 403, "CREW_FORBIDDEN");
      }
      const value = await run(tx);
      const { memberId: playerId } = actor;
      await closeBooks(tx, books, playerId ? { crewId: actor.id, playerId } : undefined);
      return { value };
    });
    return result.value as T;
  }

  /** One person must not set both sides of a trade between a crew and its member. */
  private async isOwn(tx: TransactionSql, offer: OfferRow, actor: MarketActor): Promise<boolean> {
    if (offer.owner_id === actor.id) return true;
    if (offer.owner_type === "player") return offer.owner_id === actor.memberId;
    return (
      actor.type === "player" &&
      isUuid(actor.id) &&
      isUuid(offer.owner_id) &&
      hasCrewRight(tx, offer.owner_id, actor.id, "trade_offers")
    );
  }

  /** The action log of the crew. Trades of strangers with it appear under its own name. */
  private async logForCrew(
    tx: TransactionSql,
    actor: MarketActor,
    type: string,
    goods: { readonly itemId: string; readonly quantity: number },
  ): Promise<void> {
    if (actor.type !== "crew" || !isUuid(actor.id)) return;
    await tx`INSERT INTO crew_log (crew_id, kind, event_type, actor_name, subject, occurred_at)
      SELECT crew.id, 'action', ${type},
        COALESCE((SELECT player_name FROM accounts
          WHERE id = ${actor.memberId ?? null}::uuid), crew.name),
        ${goods.quantity}::integer || ' ' || (SELECT display_name FROM item_definitions
          WHERE item_id = ${goods.itemId} ORDER BY version DESC LIMIT 1), now()
      FROM crews crew WHERE crew.id = ${actor.id}::uuid`;
  }

  /** Returns the amount kept by the station. The caller has locked all accounts. */
  private async chargeFee(
    tx: TransactionSql,
    fee: MarketFee | undefined,
    sellerAccountId: string,
    seller: MarketActor,
    total: bigint,
    idempotencyKey: string,
  ): Promise<string> {
    const amount = fee ? (total * BigInt(fee.basisPoints)) / 10_000n : 0n;
    if (!fee || amount <= 0n) return "0";
    await this.money.transferWithin(
      tx,
      sellerAccountId,
      fee.accountId,
      seller,
      amount.toString(),
      "market:" + idempotencyKey + ":fee",
    );
    return amount.toString();
  }

  private async notifyOwner(
    tx: TransactionSql,
    offer: OfferRow,
    type: "market.sold" | "market.delivered",
    quantity: number,
    key: string,
  ): Promise<void> {
    if (offer.owner_type === "crew") {
      const crew = { type: "crew", id: offer.owner_id } as const;
      await this.logForCrew(tx, crew, type, { itemId: offer.item_id, quantity });
      return;
    }
    await tx`INSERT INTO world_events
      (aggregate_type, aggregate_id, event_type, payload, idempotency_key, occurred_at)
      SELECT 'player', ${offer.owner_id}, ${type}, jsonb_build_object(
          'stationName', station.name, 'itemName', definition.display_name,
          'quantity', ${quantity}::integer),
        ${type + ":" + key}, now()
      FROM stations station, item_definitions definition
      WHERE station.id = ${offer.station_id}::uuid AND definition.item_id = ${offer.item_id}
        AND definition.version = ${offer.definition_version}`;
  }

  private async lockBuyOffer(
    tx: TransactionSql,
    offerId: string,
    owner?: MarketActor,
  ): Promise<OfferRow> {
    const [offer] = await tx<OfferRow[]>`SELECT offer.id, offer.shop_id, shop.station_id,
      shop.owner_type, shop.owner_id, shop.shop_name, offer.offer_side, offer.item_id,
      offer.definition_version, offer.currency_code, offer.unit_price_minor_units::text,
      offer.initial_quantity, offer.remaining_quantity, offer.status
      FROM market_offers offer
      JOIN market_shops shop ON shop.id = offer.shop_id
      WHERE offer.id = ${offerId}::uuid AND offer.offer_side = 'buy'
      FOR UPDATE OF offer, shop`;
    if (!offer) throw new AppError("Market offer not found", 404, "OFFER_NOT_FOUND");
    if (owner && (offer.owner_type !== owner.type || offer.owner_id !== owner.id)) {
      throw new AppError("Only the buyer can manage this offer", 403, "FORBIDDEN");
    }
    return offer;
  }

  private async payFromEscrow(
    tx: TransactionSql,
    offer: OfferRow,
    recipient: MarketActor,
    amount: string,
    idempotencyKey: string,
  ): Promise<void> {
    const accounts = await tx<Array<{ id: string; owner_type: string }>>`
      SELECT id, owner_type FROM currency_accounts WHERE currency_code = ${offer.currency_code}
        AND ((owner_type = 'system' AND owner_id = ${marketEscrowId})
          OR (owner_type = ${recipient.type} AND owner_id = ${recipient.id}))`;
    const escrow = accounts.find((account) => account.owner_type === "system");
    const target = accounts.find((account) => account.owner_type !== "system");
    if (!escrow || !target) {
      throw new AppError("Money account not found", 404, "MONEY_ACCOUNT_NOT_FOUND");
    }
    await this.money.transferWithin(
      tx,
      escrow.id,
      target.id,
      { type: "system", id: marketEscrowId },
      amount,
      "market:" + idempotencyKey,
    );
  }

  /**
   * Sells items to the station operator. The price must come from server-side rules, and the
   * treasury account pays, so that every credit stays accounted for in the ledger.
   */
  async sellToStation(input: {
    readonly stationId: string;
    readonly inventoryContainerId: string;
    readonly stackId: string;
    readonly quantity: number;
    readonly currencyCode: string;
    readonly treasuryAccountId: string;
    /** Null if the station does not buy the item. Runs once, within the transaction. */
    readonly unitPrice: (
      tx: TransactionSql,
      itemId: string,
      quantity: number,
    ) => Promise<string | null>;
    /** Runs in the same transaction, once per completed sale. */
    readonly onSold?: (tx: TransactionSql, totalMinorUnits: string) => Promise<void>;
    readonly actor: MarketActor;
    readonly idempotencyKey: string;
  }): Promise<{ itemId: string; quantity: number; totalPriceMinorUnits: string }> {
    const stationId = uuid(input.stationId, "stationId");
    const containerId = uuid(input.inventoryContainerId, "inventoryContainerId");
    const stackId = uuid(input.stackId, "stackId");
    const quantity = positiveInteger(input.quantity, "quantity");
    const actor = validateActor(input.actor);
    const action = "market.station.sell";
    return this.begin(actor, "trade", async (tx) => {
      const claim = await this.claimOperation(tx, input.idempotencyKey, action, actor, {
        stationId,
        containerId,
        stackId,
        quantity,
      });
      if (claim.replay) {
        return claim.result as unknown as {
          itemId: string;
          quantity: number;
          totalPriceMinorUnits: string;
        };
      }
      await this.assertStationTrade(tx, stationId);
      await this.authorizeInventory(tx, containerId, actor, "withdraw");
      const [stack] = await tx<
        InventoryStackRow[]
      >`SELECT id, quantity, item_id, definition_version, attributes
        FROM inventory_stacks WHERE id = ${stackId}::uuid AND container_id = ${containerId}::uuid
        FOR UPDATE`;
      if (!stack) throw new AppError("Inventory stack not found", 404, "STACK_NOT_FOUND");
      if (quantity > stack.quantity) {
        throw new AppError("Sale quantity exceeds available items", 409, "INSUFFICIENT_ITEMS");
      }
      const unitPrice = await input.unitPrice(tx, stack.item_id, quantity);
      if (unitPrice === null) {
        throw new AppError("The station does not buy this item", 409, "ITEM_NOT_WANTED");
      }
      const total = BigInt(minorUnits(unitPrice)) * BigInt(quantity);
      const accounts = await tx<MoneyAccountRow[]>`SELECT id, owner_type, owner_id, currency_code,
        balance_minor_units::text FROM currency_accounts
        WHERE currency_code = ${input.currencyCode}
          AND (id = ${input.treasuryAccountId}::uuid
            OR (owner_type = ${actor.type} AND owner_id = ${actor.id}))
        ORDER BY id FOR UPDATE`;
      const treasury = accounts.find((account) => account.id === input.treasuryAccountId);
      const seller = accounts.find((account) => account.id !== input.treasuryAccountId);
      if (!treasury || !seller) {
        throw new AppError("Money account not found", 404, "MONEY_ACCOUNT_NOT_FOUND");
      }
      const treasuryAfter = BigInt(treasury.balance_minor_units) - total;
      const sellerAfter = BigInt(seller.balance_minor_units) + total;
      if (treasuryAfter < 0n || sellerAfter > maxMinorUnits) {
        throw new AppError("The station cannot pay this amount", 409, "INSUFFICIENT_FUNDS");
      }

      if (quantity === stack.quantity) {
        await tx`DELETE FROM inventory_stacks WHERE id = ${stackId}::uuid`;
      } else {
        await tx`UPDATE inventory_stacks SET quantity = quantity - ${quantity}, updated_at = now()
          WHERE id = ${stackId}::uuid`;
      }
      await tx`UPDATE inventory_containers SET revision = revision + 1, updated_at = now()
        WHERE id = ${containerId}::uuid`;
      for (const [account, balance] of [
        [treasury, treasuryAfter],
        [seller, sellerAfter],
      ] as const) {
        await tx`UPDATE currency_accounts SET balance_minor_units = ${balance.toString()},
          revision = revision + 1, updated_at = now() WHERE id = ${account.id}::uuid`;
      }
      const moneyKey = "market:" + input.idempotencyKey;
      await tx`INSERT INTO money_operations
        (idempotency_key, fingerprint, action, actor_type, actor_id)
        VALUES (${moneyKey}, ${claim.fingerprint}, ${action}, ${actor.type}, ${actor.id})`;
      await tx`INSERT INTO money_ledger_entries
        (operation_key, account_id, currency_code, entry_type, amount_minor_units, balance_after_minor_units)
        VALUES
        (${moneyKey}, ${treasury.id}::uuid, ${input.currencyCode}, 'debit', ${total.toString()}, ${treasuryAfter.toString()}),
        (${moneyKey}, ${seller.id}::uuid, ${input.currencyCode}, 'credit', ${total.toString()}, ${sellerAfter.toString()})`;
      await this.recordInventoryEvent(
        tx,
        input.idempotencyKey,
        action,
        actor,
        containerId,
        stack.item_id,
        quantity,
        { stationId, unitPriceMinorUnits: unitPrice, totalPriceMinorUnits: total.toString() },
      );
      const result = {
        itemId: stack.item_id,
        quantity,
        totalPriceMinorUnits: total.toString(),
      };
      await input.onSold?.(tx, result.totalPriceMinorUnits);
      await this.book.record(tx, {
        owner: actor,
        side: "sell",
        stationId: stationId,
        itemId: stack.item_id,
        quantity,
        totalMinorUnits: result.totalPriceMinorUnits,
      });
      await this.saveOperation(tx, input.idempotencyKey, result);
      return result;
    });
  }

  /** Buys goods from the station operator. The price must come from server-side rules. */
  async buyFromStation(input: {
    readonly stationId: string;
    readonly inventoryContainerId: string;
    readonly itemId: string;
    readonly quantity: number;
    readonly buyerAccountId: string;
    readonly treasuryAccountId: string;
    /** Null if the station does not sell the item. Runs once, within the transaction. */
    readonly unitPrice: (
      tx: TransactionSql,
      itemId: string,
      quantity: number,
    ) => Promise<string | null>;
    readonly actor: MarketActor;
    readonly idempotencyKey: string;
  }): Promise<void> {
    const stationId = uuid(input.stationId, "stationId");
    const containerId = uuid(input.inventoryContainerId, "inventoryContainerId");
    const quantity = positiveInteger(input.quantity, "quantity");
    const actor = validateActor(input.actor);
    const { itemId, idempotencyKey } = input;
    const action = "market.station.buy";
    await this.begin(actor, "trade", async (tx) => {
      const claim = await this.claimOperation(tx, idempotencyKey, action, actor, {
        stationId,
        containerId,
        itemId,
        quantity,
      });
      if (claim.replay) return;
      await this.assertStationTrade(tx, stationId);
      const container = await this.authorizeInventory(tx, containerId, actor, "deposit");
      const [definition] = await tx<ItemDefinitionRow[]>`SELECT item_id, version, display_name,
        stack_limit, unit_weight_grams::text, unit_volume_cm3::text
        FROM item_definitions WHERE item_id = ${itemId} AND active`;
      if (!definition) throw new AppError("Item not found", 404, "ITEM_NOT_FOUND");
      const unitPrice = await input.unitPrice(tx, itemId, quantity);
      if (unitPrice === null) {
        throw new AppError("The station does not sell this item", 409, "ITEM_NOT_SOLD");
      }
      await this.addInventoryItems(tx, container, definition, {}, quantity);
      const total = (BigInt(minorUnits(unitPrice)) * BigInt(quantity)).toString();
      await this.money.transferWithin(
        tx,
        input.buyerAccountId,
        input.treasuryAccountId,
        actor,
        total,
        "market:" + idempotencyKey,
      );
      await this.recordInventoryEvent(
        tx,
        idempotencyKey,
        action,
        actor,
        containerId,
        itemId,
        quantity,
        { stationId, unitPriceMinorUnits: unitPrice, totalPriceMinorUnits: total },
      );
      await this.book.record(tx, {
        owner: actor,
        side: "buy",
        stationId: stationId,
        itemId: itemId,
        quantity,
        totalMinorUnits: total,
      });
      await this.saveOperation(tx, idempotencyKey, { itemId, quantity });
    });
  }

  private async assertStationTrade(tx: TransactionSql, stationId: string): Promise<void> {
    const [station] = await tx<Array<{ status: string }>>`
      SELECT status FROM stations WHERE id = ${stationId}::uuid FOR SHARE
    `;
    if (!station) throw new AppError("Station not found", 404, "STATION_NOT_FOUND");
    if (station.status !== "operational") {
      throw new AppError("Station is not operational", 409, "STATION_UNAVAILABLE");
    }
    const [service] = await tx<Array<{ enabled: boolean }>>`
      SELECT enabled FROM station_services
      WHERE station_id = ${stationId}::uuid AND service_type = 'trade'
      FOR SHARE
    `;
    if (!service?.enabled) {
      throw new AppError(
        "Station trading service is unavailable",
        409,
        "STATION_SERVICE_UNAVAILABLE",
      );
    }
  }

  private async authorizeInventory(
    tx: TransactionSql,
    containerId: string,
    actor: MarketActor,
    action: "deposit" | "withdraw",
  ): Promise<InventoryContainerRow> {
    const [container] = await tx<InventoryContainerRow[]>`
      SELECT id, owner_type, owner_id, capacity_weight_grams::text, capacity_volume_cm3::text
      FROM inventory_containers WHERE id = ${containerId}::uuid FOR UPDATE
    `;
    if (!container) throw new AppError("Inventory not found", 404, "INVENTORY_NOT_FOUND");
    if (container.owner_type === actor.type && container.owner_id === actor.id) return container;
    if (container.owner_type === "ship") {
      const crewId = await crewOfHold(tx, containerId);
      // The cargo of a crew ship is traded for the crew only.
      if (crewId && (actor.type !== "crew" || crewId !== actor.id)) throw crewCargo();
      if (crewId) {
        const [own] = await tx`SELECT 1 FROM crew_ships WHERE ship_id = ${container.owner_id}
          AND (pilot_id = ${actor.memberId ?? null}::uuid OR ${!actor.memberId})`;
        if (own) return container;
      }
    }
    const access =
      action === "deposit"
        ? await tx`SELECT 1 FROM inventory_access
            WHERE container_id = ${containerId}::uuid AND principal_type = ${actor.type}
              AND principal_id = ${actor.id} AND can_deposit = true`
        : await tx`SELECT 1 FROM inventory_access
            WHERE container_id = ${containerId}::uuid AND principal_type = ${actor.type}
              AND principal_id = ${actor.id} AND can_withdraw = true`;
    if (!access.length) throw new AppError("Inventory access denied", 403, "FORBIDDEN");
    return container;
  }

  private async addInventoryItems(
    tx: TransactionSql,
    container: InventoryContainerRow,
    definition: ItemDefinitionRow,
    attributes: Record<string, unknown>,
    quantity: number,
  ): Promise<void> {
    const [used] = await tx`SELECT
      COALESCE(SUM(stack.quantity::numeric * item.unit_weight_grams::numeric), 0)::text AS weight,
      COALESCE(SUM(stack.quantity::numeric * item.unit_volume_cm3::numeric), 0)::text AS volume
      FROM inventory_stacks stack
      JOIN item_definitions item ON item.item_id = stack.item_id AND item.version = stack.definition_version
      WHERE stack.container_id = ${container.id}::uuid`;
    const weight =
      BigInt(String(used?.weight ?? "0")) + BigInt(definition.unit_weight_grams) * BigInt(quantity);
    const volume =
      BigInt(String(used?.volume ?? "0")) + BigInt(definition.unit_volume_cm3) * BigInt(quantity);
    if (
      weight > BigInt(container.capacity_weight_grams) ||
      volume > BigInt(container.capacity_volume_cm3)
    ) {
      throw new AppError("Inventory capacity exceeded", 409, "CAPACITY_EXCEEDED");
    }

    let remaining = quantity;
    const matches = await tx<Array<{ id: string; quantity: number }>>`
      SELECT id, quantity FROM inventory_stacks
      WHERE container_id = ${container.id}::uuid AND item_id = ${definition.item_id}
        AND definition_version = ${definition.version}
        AND attributes = ${JSON.stringify(attributes)}::text::jsonb
      ORDER BY created_at, id FOR UPDATE
    `;
    for (const stack of matches) {
      if (remaining === 0) break;
      const add = Math.min(remaining, definition.stack_limit - stack.quantity);
      if (add > 0) {
        await tx`UPDATE inventory_stacks SET quantity = quantity + ${add}, updated_at = now()
          WHERE id = ${stack.id}::uuid`;
        remaining -= add;
      }
    }
    while (remaining > 0) {
      const add = Math.min(remaining, definition.stack_limit);
      await tx`INSERT INTO inventory_stacks
        (id, container_id, item_id, definition_version, quantity, attributes)
        VALUES (${randomUUID()}::uuid, ${container.id}::uuid, ${definition.item_id},
          ${definition.version}, ${add}, ${JSON.stringify(attributes)}::text::jsonb)`;
      remaining -= add;
    }
    await tx`UPDATE inventory_containers SET revision = revision + 1, updated_at = now()
      WHERE id = ${container.id}::uuid`;
  }

  private async recordInventoryEvent(
    tx: TransactionSql,
    idempotencyKey: string,
    action: string,
    actor: MarketActor,
    containerId: string,
    itemId: string,
    quantity: number,
    metadata: Record<string, unknown>,
  ): Promise<void> {
    await this.logForCrew(tx, actor, action, { itemId, quantity });
    const operationKey = "market:" + idempotencyKey + ":inventory";
    const fingerprint = createHash("sha256")
      .update(JSON.stringify({ action, actor, containerId, itemId, quantity, metadata }))
      .digest("hex");
    await tx`INSERT INTO inventory_operations
      (idempotency_key, fingerprint, action, actor_type, actor_id)
      VALUES (${operationKey}, ${fingerprint}, ${action}, ${actor.type}, ${actor.id})`;
    await tx`INSERT INTO inventory_events
      (event_key, operation_key, container_id, actor_type, actor_id, event_type, item_id, quantity, metadata)
      VALUES (${operationKey + ":event"}, ${operationKey}, ${containerId}::uuid,
        ${actor.type}, ${actor.id}, ${action}, ${itemId}, ${quantity}, ${JSON.stringify(metadata)}::text::jsonb)`;
  }

  private async claimOperation(
    tx: TransactionSql,
    key: string,
    action: string,
    actor: MarketActor,
    input: unknown,
  ): Promise<{ replay: boolean; fingerprint: string; result: Record<string, unknown> | null }> {
    if (!/^[A-Za-z0-9._:-]{8,80}$/.test(key)) {
      throw new AppError("A valid idempotency key is required", 400, "INVALID_IDEMPOTENCY_KEY");
    }
    const fingerprint = createHash("sha256")
      .update(JSON.stringify({ action, actor, input }))
      .digest("hex");
    const inserted = await tx`INSERT INTO market_operations
      (idempotency_key, fingerprint, action, actor_type, actor_id)
      VALUES (${key}, ${fingerprint}, ${action}, ${actor.type}, ${actor.id})
      ON CONFLICT (idempotency_key) DO NOTHING RETURNING idempotency_key`;
    if (inserted.length) return { replay: false, fingerprint, result: null };
    const [existing] = await tx<
      MarketOperationRow[]
    >`SELECT fingerprint, action, actor_type, actor_id, result
      FROM market_operations WHERE idempotency_key = ${key}`;
    if (
      !existing ||
      existing.fingerprint !== fingerprint ||
      existing.action !== action ||
      existing.actor_type !== actor.type ||
      existing.actor_id !== actor.id
    ) {
      throw new AppError(
        "Idempotency key was already used for a different market operation",
        409,
        "IDEMPOTENCY_CONFLICT",
      );
    }
    if (!existing.result) {
      throw new AppError("Market operation result is missing", 500, "MARKET_OPERATION_INCOMPLETE");
    }
    return { replay: true, fingerprint, result: existing.result };
  }

  private async saveOperation(tx: TransactionSql, key: string, result: unknown): Promise<void> {
    await tx`UPDATE market_operations SET result = ${JSON.stringify(result)}::text::jsonb
      WHERE idempotency_key = ${key}`;
  }
}
