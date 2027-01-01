import type { PendingQuery, Row, Sql } from "postgres";
import { tradeConfig } from "../market/trade.js";
import { titleOf, toPlayer, type PlayerRow, type PlayerView } from "./service.js";

/** What players collect. Every deed stays in the books, so nothing has to be counted twice. */
export const deeds = [
  "scans",
  "discoveries",
  "trips",
  "missions",
  "victories",
  "mined",
  "crafted",
  "sales",
  "help",
] as const;
export type Deed = (typeof deeds)[number];

/** Provisional values (roadmap section 23). */
export const achievementConfig = {
  /** What the three tiers of every achievement need. */
  tiers: {
    scans: [10, 50, 250],
    discoveries: [1, 10, 50],
    trips: [10, 100, 500],
    missions: [5, 50, 250],
    victories: [1, 10, 50],
    mined: [500, 10_000, 100_000],
    crafted: [10, 100, 1_000],
    /** In credits. */
    sales: [1_000, 25_000, 250_000],
    help: [1, 10, 50],
  } satisfies Record<Deed, readonly [number, number, number]>,
  /** Places that a leaderboard shows. */
  places: 10,
  weekDays: 7,
  sweepMs: 60_000,
} as const;

/** New tiers are only looked for while somebody plays. Sessions record their use rarely. */
const activeMs = 10 * 60_000;
const creditUnits = 10 ** tradeConfig.currency.fractionDigits;

export interface AchievementView {
  readonly id: Deed;
  readonly value: number;
  readonly tiers: ReadonlyArray<{ readonly needed: number; readonly reachedAt: string | null }>;
}

export interface LeaderboardEntry {
  readonly rank: number;
  readonly player: PlayerView;
  readonly value: number;
}

export interface LeaderboardView {
  readonly id: Deed;
  readonly entries: readonly LeaderboardEntry[];
  /** The own place if it is not among the shown ones. */
  readonly own: LeaderboardEntry | null;
}

export const leaderboardPeriods = ["week", "all"] as const;
export const leaderboardScopes = ["all", "friends"] as const;

/** Achievements that stay, and leaderboards without the players who do not want to be listed. */
export class AchievementService {
  constructor(
    private readonly sql: Sql,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async overview(playerId: string): Promise<{ achievements: AchievementView[] }> {
    const values = await this.settlePlayer(playerId);
    const rows = await this.sql<
      Array<{ achievement: string; tier: number; reached_at: Date | string }>
    >`SELECT achievement, tier, reached_at FROM player_achievements
      WHERE player_id = ${playerId}::uuid`;
    return {
      achievements: deeds.map((id) => ({
        id,
        value: values[id],
        tiers: achievementConfig.tiers[id].map((needed, index) => {
          const row = rows.find((entry) => entry.achievement === id && entry.tier === index + 1);
          return { needed, reachedAt: row ? new Date(row.reached_at).toISOString() : null };
        }),
      })),
    };
  }

  async leaderboards(
    playerId: string,
    period: (typeof leaderboardPeriods)[number],
    scope: (typeof leaderboardScopes)[number],
  ): Promise<{ listed: boolean; boards: LeaderboardView[] }> {
    const { sql } = this;
    const [self] = await sql<Array<{ unlisted: boolean }>>`SELECT unlisted FROM player_profiles
      WHERE account_id = ${playerId}::uuid`;
    const since =
      period === "week"
        ? new Date(this.now().getTime() - achievementConfig.weekDays * 86_400_000)
        : new Date(0);
    const boards = await Promise.all(
      deeds.map(async (id): Promise<LeaderboardView> => {
        const rows = await sql<Array<PlayerRow & { value: number; rank: number }>>`
          SELECT * FROM (
            SELECT account.id, account.player_name, profile.avatar, ${titleOf(sql)}, total.value,
              (rank() OVER (ORDER BY total.value DESC))::int AS rank
            FROM (SELECT player, floor(sum(amount))::float8 AS value
              FROM (${this.deed(id)}) deed WHERE at > ${since.toISOString()} GROUP BY player) total
            JOIN accounts account ON account.id::text = total.player AND account.status = 'active'
            LEFT JOIN player_profiles profile ON profile.account_id = account.id
            WHERE total.value > 0 AND NOT COALESCE(profile.unlisted, false)
              ${
                scope === "friends"
                  ? sql`AND (account.id = ${playerId}::uuid OR EXISTS (SELECT 1 FROM friendships
                      WHERE accepted_at IS NOT NULL AND account.id IN (requester_id, addressee_id)
                        AND ${playerId}::uuid IN (requester_id, addressee_id)))`
                  : sql``
              }) ranked
          WHERE rank <= ${achievementConfig.places} OR id = ${playerId}::uuid
          ORDER BY rank, lower(player_name)`;
        const entries = rows.map((row) => ({
          rank: row.rank,
          player: toPlayer(row),
          value: row.value,
        }));
        const shown = entries.slice(0, achievementConfig.places);
        return {
          id,
          entries: shown,
          own:
            entries.find((entry) => entry.player.id === playerId && !shown.includes(entry)) ?? null,
        };
      }),
    );
    return { listed: !self?.unlisted, boards };
  }

  /** Records new tiers of everybody who has played lately. */
  async sweep(): Promise<void> {
    const since = new Date(this.now().getTime() - activeMs).toISOString();
    const players = await this.sql<Array<{ id: string }>>`SELECT DISTINCT account_id AS id
      FROM account_sessions WHERE revoked_at IS NULL AND last_seen_at > ${since}`;
    for (const { id } of players) await this.settlePlayer(id);
  }

  /** A reached tier stays, also if the limits change or a book gets shorter. */
  private async settlePlayer(playerId: string): Promise<Record<Deed, number>> {
    const { sql } = this;
    const rows = await sql<Array<{ id: Deed; value: number }>>`${deeds
      .map(
        (id) => sql`SELECT ${id}::text AS id, COALESCE(floor(sum(amount)), 0)::float8 AS value
          FROM (${this.deed(id)}) deed WHERE player = ${playerId}`,
      )
      .reduce((all, part) => sql`${all} UNION ALL ${part}`)}`;
    const values = Object.fromEntries(rows.map((row) => [row.id, row.value])) as Record<
      Deed,
      number
    >;
    const reached = deeds.flatMap((id) =>
      achievementConfig.tiers[id].flatMap((needed, index) =>
        values[id] >= needed ? [{ achievement: id, tier: index + 1 }] : [],
      ),
    );
    if (reached.length === 0) return values;
    const now = this.now().toISOString();
    await sql.begin(async (tx) => {
      const added = await tx<Array<{ achievement: string; tier: number }>>`
        INSERT INTO player_achievements (player_id, achievement, tier, reached_at)
        SELECT ${playerId}::uuid, entry.achievement, entry.tier, ${now}
        FROM jsonb_to_recordset(${JSON.stringify(reached)}::text::jsonb)
          AS entry(achievement text, tier integer)
        ON CONFLICT DO NOTHING RETURNING achievement, tier`;
      // One message for each achievement, even if somebody reaches several tiers at once.
      for (const id of new Set(added.map((row) => row.achievement))) {
        const tier = Math.max(
          ...added.filter((row) => row.achievement === id).map((row) => row.tier),
        );
        await tx`INSERT INTO world_events
          (aggregate_type, aggregate_id, event_type, payload, idempotency_key, occurred_at)
          VALUES ('player', ${playerId}, 'achievement.reached',
            jsonb_build_object('achievement', ${id}::text, 'tier', ${tier}::int),
            ${`achievement:${playerId}:${id}:${tier}`}, ${now})
          ON CONFLICT (idempotency_key) DO NOTHING`;
      }
    });
    return values;
  }

  /** Who did how much of something, and when. Ships on routes of a crew count for nobody. */
  private deed(id: Deed): PendingQuery<Row[]> {
    const { sql } = this;
    switch (id) {
      case "scans":
        return sql`SELECT player_id AS player, 1 AS amount, scanned_at AS at
          FROM system_surveys WHERE own_level > 0`;
      case "discoveries":
        return sql`SELECT discoverer_id AS player, 1 AS amount, discovered_at AS at
          FROM system_discoveries WHERE first_discoverer`;
      case "trips":
        return sql`SELECT player_id AS player, 1 AS amount, finished_at AS at
          FROM ship_trips WHERE status = 'completed'`;
      case "missions":
        return sql`SELECT player_id AS player, 1 AS amount, finished_at AS at
          FROM missions WHERE status = 'completed'`;
      case "victories":
        return sql`SELECT player_id AS player, 1 AS amount, finished_at AS at
          FROM ship_encounters WHERE status = 'won'`;
      case "mined":
        return sql`SELECT player_id AS player, mined_units AS amount, settled_at AS at
          FROM mining_operations`;
      case "crafted":
        return sql`SELECT player_id AS player, delivered AS amount,
            LEAST(finishes_at, now()) AS at FROM crafting_jobs`;
      case "sales":
        // Sales to players stand in the book of the market, sales to stations in the ledger. Money
        // that comes back from a withdrawn offer is no sale.
        return sql`SELECT seller_id AS player, total_price_minor_units / ${creditUnits}::numeric AS amount,
            occurred_at AS at FROM market_transactions WHERE seller_type = 'player'
          UNION ALL
          SELECT account.owner_id, entry.amount_minor_units / ${creditUnits}::numeric,
            entry.occurred_at
          FROM money_ledger_entries entry
          JOIN currency_accounts account ON account.id = entry.account_id
          WHERE account.owner_type = 'player' AND entry.entry_type = 'credit'
            AND starts_with(entry.operation_key, 'market:')
            AND EXISTS (SELECT 1 FROM money_ledger_entries payment
              JOIN currency_accounts payer ON payer.id = payment.account_id
              WHERE payment.operation_key = entry.operation_key
                AND payment.entry_type = 'debit' AND payer.owner_type = 'treasury')`;
      case "help":
        return sql`SELECT player_id AS player, 1 AS amount, max(last_at) AS at
          FROM incident_contributions GROUP BY player_id, incident_id`;
    }
  }
}
