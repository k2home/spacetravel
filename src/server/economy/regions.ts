import type { Sql, TransactionSql } from "postgres";
import { AppError } from "../errors.js";
import type { SectorCoordinates } from "../world/generator.js";
import {
  advanceEconomy,
  economyConfig,
  initialRegion,
  targetStock,
  type CrisisKind,
  type Region,
} from "./simulation.js";

/** So long a gap is worked off in several transactions, which keeps the server responsive. */
const ticksPerStep = 24;

type RegionRow = Pick<Region, "stocks" | "crises" | "shipments"> & {
  sector_x: number;
  sector_y: number;
  sector_z: number;
};

const toRegion = (row: RegionRow): Region => ({
  sector: { x: row.sector_x, y: row.sector_y, z: row.sector_z },
  stocks: row.stocks,
  crises: row.crises,
  shipments: row.shipments,
});

/** Keeps the regional economy. It goes on hour by hour, also while nobody is online. */
export class RegionService {
  constructor(
    private readonly sql: Sql,
    private readonly seed: string,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Lives through all hours that have passed. Safe to run in several processes. */
  async settle(): Promise<void> {
    while ((await this.step()) === ticksPerStep);
  }

  /** State of a region. Only `keep` stores one that has not been needed before. */
  async region(
    sector: SectorCoordinates,
    keep: boolean,
  ): Promise<{ readonly region: Region; readonly tick: number }> {
    const { x, y, z } = sector;
    const find = async (sql: Sql | TransactionSql) => {
      const [row] = await sql<RegionRow[]>`SELECT sector_x, sector_y, sector_z, stocks, crises,
        shipments FROM market_regions
        WHERE sector_x = ${x} AND sector_y = ${y} AND sector_z = ${z}`;
      return row;
    };
    const known = await find(this.sql);
    if (known) return { region: toRegion(known), tick: await this.lastTick(this.sql) };
    return this.sql.begin(async (tx) => {
      // The clock must not move on between the calculation and the insert.
      const tick = await this.lastTick(tx);
      const region = initialRegion(this.seed, sector, tick);
      if (!keep) return { region, tick };
      await tx`INSERT INTO market_regions (sector_x, sector_y, sector_z, stocks, crises, shipments)
        VALUES (${x}, ${y}, ${z}, ${JSON.stringify(region.stocks)}::text::jsonb,
          ${JSON.stringify(region.crises)}::text::jsonb,
          ${JSON.stringify(region.shipments)}::text::jsonb)
        ON CONFLICT DO NOTHING`;
      return { region: toRegion((await find(tx))!), tick };
    });
  }

  /** Earlier stocks of a region, the oldest first. */
  async history(
    sector: SectorCoordinates,
  ): Promise<Array<{ readonly at: string; readonly stocks: Readonly<Record<string, number>> }>> {
    const rows = await this.sql<Array<{ tick: string; stocks: Record<string, number> }>>`
      SELECT tick::text, stocks FROM market_price_history
      WHERE sector_x = ${sector.x} AND sector_y = ${sector.y} AND sector_z = ${sector.z}
      ORDER BY market_price_history.tick`;
    return rows.map(({ tick, stocks }) => ({
      at: new Date(Number(tick) * economyConfig.tickMs).toISOString(),
      stocks,
    }));
  }

  /**
   * Adds goods to the stock of a region or removes them, and returns the new stock. The region
   * must be stored. The row stays locked, so that trades get their prices one after another.
   */
  async change(
    tx: TransactionSql,
    sector: SectorCoordinates,
    itemId: string,
    quantity: number,
    minimum = 0,
  ): Promise<number> {
    const { x, y, z } = sector;
    const [row] = await tx<Array<{ stocks: Record<string, number> }>>`SELECT stocks
      FROM market_regions WHERE sector_x = ${x} AND sector_y = ${y} AND sector_z = ${z}
      FOR UPDATE`;
    if (!row) throw new Error("Region is missing");
    const stock = (row.stocks[itemId] ?? targetStock(itemId)) + quantity;
    if (quantity < 0 && stock < minimum) {
      throw new AppError("The station has too few of these goods", 409, "OUT_OF_STOCK");
    }
    await tx`UPDATE market_regions SET updated_at = now(),
        stocks = stocks || jsonb_build_object(${itemId}::text, ${stock}::float8)
      WHERE sector_x = ${x} AND sector_y = ${y} AND sector_z = ${z}`;
    return stock;
  }

  /** Donated goods reach the market. `crisis` ends if enough have arrived. */
  async relieve(
    tx: TransactionSql,
    sector: SectorCoordinates,
    itemId: string,
    quantity: number,
    crisis: string | null,
  ): Promise<void> {
    await this.change(tx, sector, itemId, quantity);
    if (crisis !== null) await this.endCrisis(tx, sector, crisis);
  }

  /** The region must be stored. Returns whether the crisis is new there. */
  async startCrisis(
    tx: TransactionSql,
    sector: SectorCoordinates,
    kind: CrisisKind,
  ): Promise<boolean> {
    const { x, y, z } = sector;
    const startedTick = await this.lastTick(tx);
    const { minimumTicks, maximumTicks, maximum } = economyConfig.crisis;
    const endsTick = startedTick + Math.round((minimumTicks + maximumTicks) / 2);
    const updated = await tx`UPDATE market_regions SET updated_at = now(),
        crises = crises || ${JSON.stringify([{ kind, startedTick, endsTick }])}::text::jsonb
      WHERE sector_x = ${x} AND sector_y = ${y} AND sector_z = ${z}
        AND jsonb_array_length(crises) < ${maximum}
        AND NOT crises @> ${JSON.stringify([{ kind }])}::text::jsonb
      RETURNING sector_x`;
    return updated.length === 1;
  }

  async endCrisis(tx: TransactionSql, sector: SectorCoordinates, crisis: string): Promise<void> {
    const { x, y, z } = sector;
    await tx`UPDATE market_regions SET crises = (
        SELECT COALESCE(jsonb_agg(entry), '[]'::jsonb) FROM jsonb_array_elements(crises) AS entry
        WHERE entry->>'kind' <> ${crisis})
      WHERE sector_x = ${x} AND sector_y = ${y} AND sector_z = ${z}`;
  }

  private currentTick(): number {
    return Math.floor(this.now().getTime() / economyConfig.tickMs);
  }

  private async lastTick(sql: Sql | TransactionSql): Promise<number> {
    await sql`INSERT INTO economy_clock (id, last_tick) VALUES (1, ${this.currentTick()})
      ON CONFLICT (id) DO NOTHING`;
    const [clock] = await sql<Array<{ last_tick: string }>>`SELECT last_tick::text
      FROM economy_clock WHERE id = 1 FOR SHARE`;
    return Number(clock!.last_tick);
  }

  private async step(): Promise<number> {
    return this.sql.begin(async (tx) => {
      const [clock] = await tx<Array<{ last_tick: string }>>`SELECT last_tick::text
        FROM economy_clock WHERE id = 1 FOR UPDATE`;
      if (!clock) return 0;
      const current = this.currentTick();
      const last = Math.max(Number(clock.last_tick), current - economyConfig.maxCatchUpTicks);
      const tick = Math.min(current, last + ticksPerStep);
      if (tick <= last) return 0;
      const rows = await tx<RegionRow[]>`SELECT sector_x, sector_y, sector_z, stocks, crises,
        shipments FROM market_regions ORDER BY sector_x, sector_y, sector_z FOR UPDATE`;
      const regions = advanceEconomy(this.seed, rows.map(toRegion), last, tick);
      const values = regions.map(({ sector, ...state }) => ({ ...sector, ...state }));
      await tx`UPDATE market_regions region SET stocks = next.stocks, crises = next.crises,
          shipments = next.shipments, updated_at = now()
        FROM jsonb_to_recordset(${JSON.stringify(values)}::text::jsonb)
          AS next(x integer, y integer, z integer, stocks jsonb, crises jsonb, shipments jsonb)
        WHERE region.sector_x = next.x AND region.sector_y = next.y AND region.sector_z = next.z`;
      await tx`UPDATE economy_clock SET last_tick = ${tick} WHERE id = 1`;
      const { ticks, days } = economyConfig.history;
      if (Math.floor(tick / ticks) > Math.floor(last / ticks)) {
        await tx`INSERT INTO market_price_history (sector_x, sector_y, sector_z, tick, stocks)
          SELECT sector_x, sector_y, sector_z, ${tick}, stocks FROM market_regions
          ON CONFLICT DO NOTHING`;
        await tx`DELETE FROM market_price_history
          WHERE tick < ${tick - Math.round((days * 86_400_000) / economyConfig.tickMs)}`;
      }
      return tick - last;
    });
  }
}
