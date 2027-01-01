import { randomUUID } from "node:crypto";
import type { Sql, TransactionSql } from "postgres";
import type { MoneyService } from "../economy/service.js";
import { crewCargo, crewOfHold } from "../crews/rights.js";
import { AppError } from "../errors.js";
import type { InventoryService } from "../inventory/service.js";
import type { TravelService } from "../navigation/travel.js";
import { tradeConfig, type TradeService } from "./trade.js";

/** Provisional values (roadmap section 23). */
export const directTradeConfig = {
  validMinutes: 60,
  maxOpenProposals: 10,
  /** Closed proposals stay visible for a while. */
  historyDays: 7,
  maxPartners: 200,
} as const;

interface Goods {
  readonly itemId: string;
  readonly quantity: number;
}

/** What one side hands over: one kind of goods, money or both. */
export interface TradeSide {
  readonly item: (Goods & { readonly itemName: string }) | null;
  readonly minorUnits: string;
}

export interface DirectTradeView {
  readonly id: string;
  readonly own: boolean;
  readonly partnerId: string;
  readonly partnerName: string;
  readonly systemId: string;
  readonly systemName: string;
  /** From the point of view of the player who asks. */
  readonly gives: TradeSide;
  readonly receives: TradeSide;
  readonly status: "open" | "accepted" | "declined" | "cancelled" | "expired";
  readonly expiresAt: string;
}

export interface DirectTradeOverview {
  readonly places: ReadonlyArray<{
    readonly systemId: string;
    readonly systemName: string;
    /** Storages aboard ships docked here. */
    readonly containerIds: readonly string[];
    readonly partners: ReadonlyArray<{ readonly id: string; readonly name: string }>;
  }>;
  readonly trades: readonly DirectTradeView[];
}

interface TradeRow {
  id: string;
  proposer_id: string;
  partner_id: string;
  container_id: string;
  system_id: string;
  system_name: string;
  give_item_id: string | null;
  give_quantity: number | null;
  give_minor_units: string;
  want_item_id: string | null;
  want_quantity: number | null;
  want_minor_units: string;
  status: "open" | "accepted" | "declined" | "cancelled";
  expires_at: Date | string;
}

const notHere = () =>
  new AppError("Both players need a ship in the same system", 409, "PARTNER_NOT_HERE");

/** Trade between two players whose ships are in the same system. */
export class DirectTradeService {
  constructor(
    private readonly sql: Sql,
    private readonly travel: TravelService,
    private readonly inventory: InventoryService,
    private readonly money: MoneyService,
    private readonly trade: TradeService,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async overview(playerId: string): Promise<DirectTradeOverview> {
    const docked = await this.trade.dockedStorages(playerId);
    const partners = await this.sql<Array<{ system_id: string; id: string; name: string }>>`
      SELECT position.location->>'systemId' AS system_id, account.id::text, account.player_name AS name
      FROM ship_positions position
      JOIN accounts account ON account.id::text = position.player_id AND account.status = 'active'
      JOIN player_states player ON player.player_id = account.id
      LEFT JOIN friendships friend ON friend.accepted_at IS NOT NULL
        AND ((friend.requester_id = account.id AND friend.addressee_id = ${playerId}::uuid)
          OR (friend.addressee_id = account.id AND friend.requester_id = ${playerId}::uuid))
      WHERE position.location->>'systemId' = ANY(${docked.map((entry) => entry.location.systemId)}::text[])
        AND account.id <> ${playerId}::uuid
        AND EXISTS (SELECT 1 FROM jsonb_array_elements(player.state->'ships') AS ship
          WHERE ship->>'id' = position.ship_id)
        AND NOT EXISTS (SELECT 1 FROM ship_trips trip
          WHERE trip.ship_id = position.ship_id AND trip.status IN ('running', 'paused'))
        AND NOT EXISTS (SELECT 1 FROM player_blocks
          WHERE (blocker_id = account.id AND blocked_id = ${playerId}::uuid)
            OR (blocked_id = account.id AND blocker_id = ${playerId}::uuid))
      GROUP BY 1, account.id, account.player_name
      ORDER BY bool_or(friend.requester_id IS NOT NULL) DESC, account.player_name
      LIMIT ${directTradeConfig.maxPartners}`;
    const since = new Date(this.now().getTime() - directTradeConfig.historyDays * 86_400_000);
    const rows = await this.sql<
      Array<TradeRow & { partner_name: string; give_name: string | null; want_name: string | null }>
    >`SELECT trade.id, trade.proposer_id, trade.partner_id, trade.container_id, trade.system_id,
        trade.system_name, trade.give_item_id, trade.give_quantity, trade.give_minor_units::text,
        trade.want_item_id, trade.want_quantity, trade.want_minor_units::text, trade.status,
        trade.expires_at, account.player_name AS partner_name,
        (SELECT display_name FROM item_definitions
          WHERE item_id = trade.give_item_id AND active) AS give_name,
        (SELECT display_name FROM item_definitions
          WHERE item_id = trade.want_item_id AND active) AS want_name
      FROM direct_trades trade
      JOIN accounts account ON account.id::text =
        CASE WHEN trade.proposer_id = ${playerId} THEN trade.partner_id ELSE trade.proposer_id END
      WHERE (trade.proposer_id = ${playerId} OR trade.partner_id = ${playerId})
        AND trade.created_at > ${since.toISOString()}
      ORDER BY (trade.status = 'open' AND trade.expires_at > ${this.now().toISOString()}) DESC,
        trade.created_at DESC, trade.id
      LIMIT 50`;
    return {
      places: docked.map(({ location, containerIds }) => ({
        systemId: location.systemId,
        systemName: location.name,
        containerIds,
        partners: partners
          .filter((partner) => partner.system_id === location.systemId)
          .map(({ id, name }) => ({ id, name })),
      })),
      trades: rows.map((row) => {
        const own = row.proposer_id === playerId;
        const side = (
          itemId: string | null,
          itemName: string | null,
          quantity: number | null,
          minorUnits: string,
        ): TradeSide => ({
          item: itemId && quantity ? { itemId, itemName: itemName ?? itemId, quantity } : null,
          minorUnits,
        });
        const give = side(row.give_item_id, row.give_name, row.give_quantity, row.give_minor_units);
        const want = side(row.want_item_id, row.want_name, row.want_quantity, row.want_minor_units);
        const expiresAt = new Date(row.expires_at);
        return {
          id: row.id,
          own,
          partnerId: own ? row.partner_id : row.proposer_id,
          partnerName: row.partner_name,
          systemId: row.system_id,
          systemName: row.system_name,
          gives: own ? give : want,
          receives: own ? want : give,
          status: row.status === "open" && expiresAt <= this.now() ? "expired" : row.status,
          expiresAt: expiresAt.toISOString(),
        };
      }),
    };
  }

  /** Nothing is reserved until the partner accepts. */
  async propose(input: {
    readonly playerId: string;
    readonly partnerId: string;
    readonly containerId: string;
    readonly give: Goods | null;
    readonly giveMinorUnits: string;
    readonly want: Goods | null;
    readonly wantMinorUnits: string;
    readonly idempotencyKey: string;
  }): Promise<void> {
    const { playerId, partnerId, containerId, give, want, idempotencyKey } = input;
    const [giveMoney, wantMoney] = [input.giveMinorUnits, input.wantMinorUnits];
    if (
      partnerId === playerId ||
      (!give && !want) ||
      [giveMoney, wantMoney].some((amount) => !/^(0|[1-9][0-9]{0,15})$/.test(amount)) ||
      (giveMoney !== "0" && wantMoney !== "0")
    ) {
      throw new AppError("Invalid trade", 400, "VALIDATION_FAILED");
    }
    await this.settle(playerId, partnerId);
    await this.sql.begin(async (tx) => {
      await this.lockPlayers(tx, playerId, partnerId);
      const [known] = await tx<Array<{ proposer_id: string }>>`SELECT proposer_id
        FROM direct_trades WHERE idempotency_key = ${idempotencyKey}`;
      if (known) return;
      const [partner] = await tx`SELECT 1 FROM accounts account
        WHERE account.id = ${partnerId}::uuid AND account.status = 'active'
          AND NOT EXISTS (SELECT 1 FROM player_blocks
            WHERE (blocker_id = account.id AND blocked_id = ${playerId}::uuid)
              OR (blocked_id = account.id AND blocker_id = ${playerId}::uuid))`;
      if (!partner) throw new AppError("Player not found", 404, "PLAYER_NOT_FOUND");
      const place = await this.place(tx, playerId, containerId);
      if (!place || !(await this.travel.shipsInSystem(tx, partnerId, place.systemId)).length) {
        throw notHere();
      }
      if (await crewOfHold(tx, containerId)) throw crewCargo();
      const now = this.now();
      const [open] = await tx<Array<{ count: number }>>`SELECT count(*)::integer AS count
        FROM direct_trades WHERE proposer_id = ${playerId} AND status = 'open'
          AND expires_at > ${now.toISOString()}`;
      if (open!.count >= directTradeConfig.maxOpenProposals) {
        throw new AppError("Too many open trades", 409, "TOO_MANY_TRADES");
      }
      for (const goods of [give, want]) {
        if (!goods) continue;
        const [item] = await tx`SELECT 1 FROM item_definitions
          WHERE item_id = ${goods.itemId} AND active AND item_id NOT LIKE 'mission.%'
            AND item_id NOT LIKE 'contract.%'`;
        if (!item) throw new AppError("Item not found", 404, "ITEM_NOT_FOUND");
      }
      if (give) {
        const [stock] = await tx<Array<{ total: number }>>`
          SELECT COALESCE(SUM(quantity), 0)::integer AS total FROM inventory_stacks
          WHERE container_id = ${containerId}::uuid AND item_id = ${give.itemId}
            AND attributes = '{}'::jsonb`;
        if (stock!.total < give.quantity) throw missingGoods();
      }
      const id = randomUUID();
      const expires = new Date(now.getTime() + directTradeConfig.validMinutes * 60_000);
      await tx`INSERT INTO direct_trades (id, idempotency_key, proposer_id, partner_id,
          container_id, system_id, system_name, give_item_id, give_quantity, give_minor_units,
          want_item_id, want_quantity, want_minor_units, created_at, expires_at)
        VALUES (${id}::uuid, ${idempotencyKey}, ${playerId}, ${partnerId}, ${containerId}::uuid,
          ${place.systemId}, ${place.name}, ${give?.itemId ?? null}, ${give?.quantity ?? null},
          ${giveMoney}, ${want?.itemId ?? null}, ${want?.quantity ?? null}, ${wantMoney},
          ${now.toISOString()}, ${expires.toISOString()})`;
      await this.notify(tx, "trade.proposed", playerId, partnerId, id);
    });
  }

  /** Exchanges both sides at once or changes nothing. */
  async accept(input: {
    readonly playerId: string;
    readonly tradeId: string;
    readonly containerId: string;
  }): Promise<void> {
    const { playerId, tradeId, containerId } = input;
    const { proposer_id: proposerId } = await this.find(this.sql, tradeId, playerId);
    await this.settle(playerId, proposerId);
    await this.sql.begin(async (tx) => {
      await this.lockPlayers(tx, playerId, proposerId);
      const trade = await this.find(tx, tradeId, playerId);
      if (trade.partner_id !== playerId) {
        throw new AppError("Only the partner can accept a trade", 403, "FORBIDDEN");
      }
      if (trade.status === "accepted") return;
      if (trade.status !== "open" || new Date(trade.expires_at) <= this.now()) throw closed();
      const places = [
        await this.place(tx, proposerId, trade.container_id),
        await this.place(tx, playerId, containerId),
      ];
      if (places.some((place) => place?.systemId !== trade.system_id)) throw notHere();
      await tx`SELECT id FROM inventory_containers
        WHERE id IN (${trade.container_id}::uuid, ${containerId}::uuid) ORDER BY id FOR UPDATE`;
      const proposer = { playerId: proposerId, containerId: trade.container_id };
      const partner = { playerId, containerId };
      const deliveries = [
        { from: proposer, to: partner, itemId: trade.give_item_id, quantity: trade.give_quantity },
        { from: partner, to: proposer, itemId: trade.want_item_id, quantity: trade.want_quantity },
      ].flatMap(({ itemId, quantity, ...sides }) =>
        itemId && quantity ? [{ ...sides, itemId, quantity }] : [],
      );
      // Both sides hand over first, so that full holds can still swap goods.
      for (const { from, to, itemId, quantity } of deliveries) {
        const taken = await this.inventory.take(tx, {
          containerId: from.containerId,
          actor: { type: "player", id: from.playerId },
          itemId,
          quantity,
          operationKey: `trade:${tradeId}:${from.playerId}:out`,
          eventType: "trade.direct.out",
          personal: true,
          metadata: { tradeId, partnerId: to.playerId },
        });
        if (!taken) throw missingGoods();
      }
      for (const { from, to, itemId, quantity } of deliveries) {
        const added = await this.inventory.addFitting(tx, {
          containerId: to.containerId,
          actor: { type: "player", id: to.playerId },
          itemId,
          quantity,
          operationKey: `trade:${tradeId}:${to.playerId}:in`,
          eventType: "trade.direct.in",
          metadata: { tradeId, partnerId: from.playerId },
        });
        if (added < quantity) {
          throw new AppError("Inventory capacity exceeded", 409, "CAPACITY_EXCEEDED");
        }
      }
      if (trade.give_minor_units !== "0") {
        await this.pay(tx, proposerId, playerId, trade.give_minor_units, tradeId);
      }
      if (trade.want_minor_units !== "0") {
        await this.pay(tx, playerId, proposerId, trade.want_minor_units, tradeId);
      }
      await this.close(tx, tradeId, "accepted");
      await this.notify(tx, "trade.accepted", playerId, proposerId, tradeId);
    });
  }

  /** The proposer withdraws, the partner declines. */
  async refuse(input: { readonly playerId: string; readonly tradeId: string }): Promise<void> {
    const { playerId, tradeId } = input;
    await this.sql.begin(async (tx) => {
      const trade = await this.find(tx, tradeId, playerId);
      const status = trade.proposer_id === playerId ? "cancelled" : "declined";
      if (trade.status === status) return;
      if (trade.status !== "open") throw closed();
      await this.close(tx, tradeId, status);
      if (status === "declined") {
        await this.notify(tx, "trade.declined", playerId, trade.proposer_id, tradeId);
      }
    });
  }

  /** Arrivals and accounts of both players must be up to date before the check. */
  private async settle(playerId: string, partnerId: string): Promise<void> {
    const [partner] = await this.sql`SELECT 1 FROM accounts WHERE id = ${partnerId}::uuid`;
    if (!partner) throw new AppError("Player not found", 404, "PLAYER_NOT_FOUND");
    for (const id of [playerId, partnerId]) {
      await this.trade.openWallet(id);
      await this.travel.settleArrivals(id);
    }
  }

  private async lockPlayers(tx: TransactionSql, first: string, second: string): Promise<void> {
    await tx`SELECT player_id FROM player_states
      WHERE player_id IN (${first}::uuid, ${second}::uuid) ORDER BY player_id FOR UPDATE`;
  }

  private async find(
    sql: Sql | TransactionSql,
    tradeId: string,
    playerId: string,
  ): Promise<TradeRow> {
    const [trade] = await sql<TradeRow[]>`SELECT id, proposer_id, partner_id, container_id,
        system_id, system_name, give_item_id, give_quantity, give_minor_units::text,
        want_item_id, want_quantity, want_minor_units::text, status, expires_at
      FROM direct_trades WHERE id = ${tradeId}::uuid
        AND (proposer_id = ${playerId} OR partner_id = ${playerId}) FOR UPDATE`;
    if (!trade) throw new AppError("Trade not found", 404, "TRADE_NOT_FOUND");
    return trade;
  }

  /** The system in which the ship that carries this storage is docked. */
  private async place(
    tx: TransactionSql,
    playerId: string,
    containerId: string,
  ): Promise<{ systemId: string; name: string } | undefined> {
    const [place] = await tx<Array<{ systemId: string; name: string }>>`
      SELECT position.location->>'systemId' AS "systemId", position.location->>'name' AS name
      FROM inventory_containers container
      JOIN player_states player ON player.player_id = ${playerId}::uuid
      JOIN ship_positions position ON position.player_id = ${playerId}
        AND position.ship_id = CASE
          WHEN container.owner_type = 'ship' THEN container.owner_id
          -- The personal inventory is carried aboard the player's first ship.
          WHEN container.owner_type = 'player' AND container.owner_id = ${playerId}
            THEN player.state->'ships'->0->>'id'
        END
      WHERE container.id = ${containerId}::uuid
        AND EXISTS (SELECT 1 FROM jsonb_array_elements(player.state->'ships') AS ship
          WHERE ship->>'id' = position.ship_id)
        AND NOT EXISTS (SELECT 1 FROM ship_trips trip
          WHERE trip.ship_id = position.ship_id AND trip.status IN ('running', 'paused'))`;
    return place;
  }

  private async pay(
    tx: TransactionSql,
    fromId: string,
    toId: string,
    amount: string,
    tradeId: string,
  ): Promise<void> {
    const accounts = await tx<Array<{ id: string; owner_id: string }>>`
      SELECT id, owner_id FROM currency_accounts
      WHERE currency_code = ${tradeConfig.currency.code} AND owner_type = 'player'
        AND owner_id IN (${fromId}, ${toId})`;
    const account = (ownerId: string) => accounts.find((entry) => entry.owner_id === ownerId)!.id;
    const payer = { type: "player", id: fromId } as const;
    const key = "direct-trade:" + tradeId;
    await this.money.transferWithin(tx, account(fromId), account(toId), payer, amount, key);
  }

  private async close(
    tx: TransactionSql,
    tradeId: string,
    status: "accepted" | "declined" | "cancelled",
  ): Promise<void> {
    await tx`UPDATE direct_trades SET status = ${status}, closed_at = ${this.now().toISOString()}
      WHERE id = ${tradeId}::uuid`;
  }

  private async notify(
    tx: TransactionSql,
    type: "trade.proposed" | "trade.accepted" | "trade.declined",
    fromId: string,
    toId: string,
    tradeId: string,
  ): Promise<void> {
    await tx`INSERT INTO world_events
      (aggregate_type, aggregate_id, event_type, payload, idempotency_key, occurred_at)
      VALUES ('player', ${toId}, ${type},
        jsonb_build_object('playerId', ${fromId}::text, 'playerName',
          (SELECT player_name FROM accounts WHERE id = ${fromId}::uuid)),
        ${`${type}:${tradeId}`}, ${this.now().toISOString()})
      ON CONFLICT (idempotency_key) DO NOTHING`;
  }
}

const closed = () => new AppError("This trade is no longer open", 409, "TRADE_CLOSED");
const missingGoods = () =>
  new AppError("The goods for this trade are missing", 409, "INSUFFICIENT_ITEMS");
