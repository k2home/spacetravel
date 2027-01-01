import type { Sql, TransactionSql } from "postgres";
import { marketPrice } from "../../shared/pricing.js";
import { distanceBetween } from "../navigation/space.js";
import type { SystemLocation } from "../navigation/travel.js";
import type { RegionView } from "./advice.js";

export const tradeBookConfig = {
  /** Shown on one page. */
  shownTrades: 50,
  keepDays: 90,
  /** Prices are noted again after this time at the earliest. */
  noteMinutes: 5,
} as const;

interface Owner {
  readonly type: "player" | "crew";
  readonly id: string;
}

/** What a station paid and asked for one unit. */
export interface NotedPrice {
  readonly purchase: string;
  readonly sale: string | null;
}

export interface TradeBookView {
  readonly stations: ReadonlyArray<{
    readonly stationId: string;
    readonly stationName: string;
    readonly location: SystemLocation;
    /** Light units to the closest own ship. */
    readonly distance: number | null;
    readonly seenAt: string;
    readonly prices: Readonly<Record<string, NotedPrice>>;
  }>;
  readonly trades: ReadonlyArray<{
    readonly id: string;
    readonly side: "buy" | "sell";
    readonly crew: boolean;
    readonly itemName: string;
    readonly quantity: number;
    readonly totalMinorUnits: string;
    readonly profitMinorUnits: string | null;
    readonly stationName: string;
    readonly occurredAt: string;
  }>;
  readonly items: ReadonlyArray<{ readonly id: string; readonly name: string }>;
}

/** Average cost of the goods that an owner has bought and still has. */
export type GoodsCosts = Readonly<Record<string, { quantity: number; costMinorUnits: string }>>;

/** Units of a kind that belong to an owner, wherever they are stored or offered. */
async function owned(sql: Sql | TransactionSql, owner: Owner, itemId?: string) {
  const rows = await sql<Array<{ item_id: string; quantity: number }>>`
    SELECT item_id, sum(quantity)::int AS quantity FROM (
      SELECT stack.item_id, stack.quantity FROM inventory_stacks stack
        JOIN inventory_containers container ON container.id = stack.container_id
        LEFT JOIN crew_ships crew_ship
          ON container.owner_type = 'ship' AND crew_ship.ship_id = container.owner_id
        WHERE (container.owner_type = ${owner.type} AND container.owner_id = ${owner.id})
          OR (${owner.type} = 'crew' AND crew_ship.crew_id::text = ${owner.id})
          OR (${owner.type} = 'player' AND crew_ship.ship_id IS NULL AND (
            container.id IN (SELECT container_id FROM station_storages
              WHERE player_id = ${owner.id})
            OR (container.owner_type = 'ship' AND container.owner_id IN (
              SELECT ship->>'id' FROM player_states, jsonb_array_elements(state->'ships') ship
              WHERE player_id::text = ${owner.id}))))
      UNION ALL
      SELECT offer.item_id, escrow.quantity FROM market_offer_escrow escrow
        JOIN market_offers offer ON offer.id = escrow.offer_id
        JOIN market_shops shop ON shop.id = offer.shop_id
        WHERE shop.owner_type = ${owner.type} AND shop.owner_id = ${owner.id}) goods
    ${itemId === undefined ? sql`` : sql`WHERE item_id = ${itemId}`}
    GROUP BY item_id`;
  return new Map(rows.map((row) => [row.item_id, row.quantity]));
}

/** Remembers for every trader what goods have cost and where they were worth what. */
export class TradeBook {
  constructor(
    private readonly sql: Sql,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Notes the prices of a station that the player sees right now. */
  async note(
    playerId: string,
    stationId: string,
    location: SystemLocation,
    region: RegionView,
  ): Promise<void> {
    const prices: Record<string, NotedPrice> = Object.fromEntries(
      region.goods.map((good) => [
        good.itemId,
        {
          purchase: marketPrice(good.purchaseBase, good.stock + 1, good.target),
          sale:
            good.saleBase !== null && good.available > 0
              ? marketPrice(good.saleBase, good.stock - 1, good.target)
              : null,
        },
      ]),
    );
    const now = this.now();
    const due = new Date(now.getTime() - tradeBookConfig.noteMinutes * 60_000);
    await this.sql`INSERT INTO trade_book (player_id, station_id, location, prices, seen_at)
      SELECT ${playerId}, ${stationId}::uuid, ${JSON.stringify(location)}::text::jsonb,
        ${JSON.stringify(prices)}::text::jsonb, ${now.toISOString()}
      -- A crew on a route trades without a player.
      WHERE EXISTS (SELECT 1 FROM player_states WHERE player_id::text = ${playerId})
      ON CONFLICT (player_id, station_id) DO UPDATE SET location = EXCLUDED.location,
        prices = EXCLUDED.prices, seen_at = EXCLUDED.seen_at
      WHERE trade_book.seen_at <= ${due.toISOString()}`;
  }

  /** What the goods of an owner have cost, as far as they still exist. */
  async costs(owner: Owner): Promise<GoodsCosts> {
    const rows = await this.sql<Array<{ item_id: string; quantity: number; cost: string }>>`
      SELECT item_id, quantity, cost_minor_units::text AS cost FROM goods_costs
      WHERE owner_type = ${owner.type} AND owner_id = ${owner.id}`;
    if (rows.length === 0) return {};
    const present = await owned(this.sql, owner);
    return Object.fromEntries(
      rows.flatMap((row) => {
        const quantity = Math.min(row.quantity, present.get(row.item_id) ?? 0);
        if (quantity === 0) return [];
        const cost = (BigInt(row.cost) * BigInt(quantity)) / BigInt(row.quantity);
        return [[row.item_id, { quantity, costMinorUnits: String(cost) }]];
      }),
    );
  }

  /**
   * Books one side of a finished trade, within its transaction and after the goods have moved.
   * Mined and crafted goods have no price, so only bought ones count for the profit.
   */
  async record(
    tx: TransactionSql,
    trade: {
      readonly owner: Owner;
      readonly side: "buy" | "sell";
      readonly stationId: string;
      readonly itemId: string;
      readonly quantity: number;
      readonly totalMinorUnits: string;
    },
  ): Promise<void> {
    const { owner, side, itemId, quantity } = trade;
    const total = BigInt(trade.totalMinorUnits);
    const [known] = await tx<Array<{ quantity: number; cost: string }>>`
      SELECT quantity, cost_minor_units::text AS cost FROM goods_costs
      WHERE owner_type = ${owner.type} AND owner_id = ${owner.id} AND item_id = ${itemId}
      FOR UPDATE`;
    const present = (await owned(tx, owner, itemId)).get(itemId) ?? 0;
    const before = side === "sell" ? present + quantity : present - quantity;
    // Used up goods no longer count.
    const units = Math.min(known?.quantity ?? 0, Math.max(0, before));
    const cost = known ? (BigInt(known.cost) * BigInt(units)) / BigInt(known.quantity) : 0n;
    let profit: bigint | null = null;
    let next = { units: units + quantity, cost: cost + total };
    if (side === "sell") {
      const bought = Math.min(units, quantity);
      const share = units > 0 ? (cost * BigInt(bought)) / BigInt(units) : 0n;
      if (bought > 0) profit = (total * BigInt(bought)) / BigInt(quantity) - share;
      next = { units: units - bought, cost: cost - share };
    }
    if (next.units > 0) {
      await tx`INSERT INTO goods_costs
        (owner_type, owner_id, item_id, quantity, cost_minor_units)
        VALUES (${owner.type}, ${owner.id}, ${itemId}, ${next.units}, ${String(next.cost)})
        ON CONFLICT (owner_type, owner_id, item_id) DO UPDATE SET quantity = EXCLUDED.quantity,
          cost_minor_units = EXCLUDED.cost_minor_units`;
    } else if (known) {
      await tx`DELETE FROM goods_costs WHERE owner_type = ${owner.type}
        AND owner_id = ${owner.id} AND item_id = ${itemId}`;
    }
    await tx`INSERT INTO trade_log (owner_type, owner_id, side, item_id, quantity,
        total_minor_units, profit_minor_units, station_name, occurred_at)
      SELECT ${owner.type}, ${owner.id}, ${side}, ${itemId}, ${quantity}, ${String(total)},
        ${profit === null ? null : String(profit)}, station.name, ${this.now().toISOString()}
      FROM stations station WHERE station.id = ${trade.stationId}::uuid`;
  }

  /** Visited stations with the last known prices, and the latest trades. */
  async view(
    playerId: string,
    crewId: string | null,
    places: readonly SystemLocation[],
  ): Promise<TradeBookView> {
    const stations = await this.sql<
      Array<{
        id: string;
        name: string;
        location: SystemLocation;
        prices: Record<string, NotedPrice>;
        seen_at: Date | string;
      }>
    >`SELECT station.id, station.name, note.location, note.prices, note.seen_at
      FROM trade_book note JOIN stations station ON station.id = note.station_id
      WHERE note.player_id = ${playerId} ORDER BY note.seen_at DESC, station.id`;
    const trades = await this.sql<
      Array<{
        id: string;
        owner_type: string;
        side: "buy" | "sell";
        item_name: string;
        quantity: number;
        total: string;
        profit: string | null;
        station_name: string;
        occurred_at: Date | string;
      }>
    >`SELECT log.id::text, log.owner_type, log.side, log.quantity, log.station_name,
        log.total_minor_units::text AS total, log.profit_minor_units::text AS profit,
        log.occurred_at, COALESCE((SELECT display_name FROM item_definitions
          WHERE item_id = log.item_id AND active), log.item_id) AS item_name
      FROM trade_log log
      WHERE (log.owner_type = 'player' AND log.owner_id = ${playerId})
        OR (log.owner_type = 'crew' AND log.owner_id = ${crewId})
      ORDER BY log.occurred_at DESC, log.id DESC LIMIT ${tradeBookConfig.shownTrades}`;
    const itemIds = [...new Set(stations.flatMap((entry) => Object.keys(entry.prices)))];
    const items = await this.sql<Array<{ id: string; name: string }>>`
      SELECT item_id AS id, display_name AS name FROM item_definitions
      WHERE active AND item_id = ANY(${itemIds}::text[]) ORDER BY display_name`;
    return {
      stations: stations.map(({ id, name, location, prices, seen_at }) => ({
        stationId: id,
        stationName: name,
        location,
        distance: places.length
          ? Math.round(Math.min(...places.map((at) => distanceBetween(at, location))) * 10) / 10
          : null,
        seenAt: new Date(seen_at).toISOString(),
        prices,
      })),
      trades: trades.map((row) => ({
        id: row.id,
        side: row.side,
        crew: row.owner_type === "crew",
        itemName: row.item_name,
        quantity: row.quantity,
        totalMinorUnits: row.total,
        profitMinorUnits: row.profit,
        stationName: row.station_name,
        occurredAt: new Date(row.occurred_at).toISOString(),
      })),
      items: [...items],
    };
  }
}
