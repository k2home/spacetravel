import type { Sql } from "postgres";
import { goods, targetStock } from "../economy/simulation.js";
import type { MissionType } from "../missions/offers.js";
import { tradeConfig } from "../market/trade.js";
import { scarcityFactor } from "../../shared/pricing.js";

export const balancePeriods = [7, 30, 90] as const;

/** What players earn money with or spend it on. */
export const activities = [
  "missions",
  "market",
  "exploration",
  "ships",
  "travel",
  "bases",
  "storage",
  "research",
  "crews",
  "events",
  "start",
  "administration",
  "other",
] as const;
export type Activity = (typeof activities)[number];

/** The first parts of the keys under which money moves. */
const keysOf: Readonly<Partial<Record<Activity, readonly string[]>>> = {
  missions: ["mission"],
  market: ["market"],
  exploration: ["survey", "first-discovery", "relic"],
  ships: [
    ...["ship", "ship-sale", "module", "repair", "emergency", "rebuild", "rebuild-refund"],
    ...["crew-ship", "crew-ship-sale", "crew-ship-repair", "encounter", "salvage"],
  ],
  travel: ["fuel", "upkeep", "supply", "restock"],
  bases: [
    ...["base", "base-job", "base-guards", "base-protection", "base-raid", "raid-guards"],
    ...["construction", "claim"],
  ],
  storage: ["personal-storage", "station-storage"],
  research: ["research", "blueprint", "crew-research"],
  crews: ["crew", "crew-staff", "crew-project", "crew-delivery", "crew-operation"],
  events: ["incident", "incident-bonus", "trip-event", "visit"],
  start: ["starting-balance", "guide"],
  administration: ["admin-correction", "account-deleted"],
};
const activityByKey = new Map(
  Object.entries(keysOf).flatMap(([activity, keys]) =>
    keys.map((key) => [key, activity as Activity] as const),
  ),
);

export function activityOf(key: string): Activity {
  // A relic pays under the id of the thing that was found.
  return activityByKey.get(key) ?? (key.includes(".") ? "exploration" : "other");
}

const { code: currencyCode, fractionDigits } = tradeConfig.currency;
const unit = 10 ** fractionDigits;
/** Upper ends of the groups in which fortunes are counted, in credits. */
const fortunes = [1_000, 5_000, 20_000, 100_000, 500_000];
/** Upper ends of the groups in which players are counted, in days since they joined. */
const ages = [1, 7, 30];

const whole = (value: number | null) => String(Math.round(value ?? 0));

/** Figures that show whether the values of the game fit together. They name no player. */
export class BalanceService {
  constructor(
    private readonly sql: Sql,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async overview(days: (typeof balancePeriods)[number]) {
    const now = this.now();
    const since = new Date(now.getTime() - days * 86_400_000).toISOString();
    const [money, wallets, players, missions, fights, raids, trade, stocks, names] =
      await Promise.all([
        this.money(since),
        this.wallets(),
        this.players(now, since),
        this.missions(since),
        this.fights(since),
        this.raids(since),
        this.trade(since),
        this.stocks(),
        this.sql<Array<{ item_id: string; display_name: string }>>`
          SELECT item_id, display_name FROM item_definitions WHERE active`,
      ]);
    const nameOf = new Map(names.map((row) => [row.item_id, row.display_name]));
    return {
      currency: tradeConfig.currency,
      days,
      ...players,
      money,
      wallets,
      missions,
      fights,
      raids,
      goods: Object.keys(goods).map((itemId) => {
        const traded = trade.get(itemId);
        return {
          itemId,
          name: nameOf.get(itemId) ?? itemId,
          sold: traded?.sold ?? 0,
          bought: traded?.bought ?? 0,
          earnedMinorUnits: traded?.earned ?? "0",
          ...priceRange(itemId, stocks),
        };
      }),
    };
  }

  /** Money that players and crews got from the game or gave to it. Their own trade is no change. */
  private async money(since: string) {
    const rows = await this.sql<
      Array<{ key: string; day: string; income: string; spent: string; count: number }>
    >`WITH moves AS (
        SELECT debit.operation_key, debit.occurred_at, debit.amount_minor_units AS amount,
          source.owner_type IN ('player', 'crew', 'system') AS from_inside,
          target.owner_type IN ('player', 'crew', 'system') AS to_inside
        FROM money_ledger_entries debit
        JOIN money_ledger_entries credit ON credit.operation_key = debit.operation_key
          AND credit.entry_type = 'credit'
        JOIN currency_accounts source ON source.id = debit.account_id
        JOIN currency_accounts target ON target.id = credit.account_id
        WHERE debit.entry_type = 'debit' AND debit.occurred_at > ${since}
          AND debit.currency_code = ${currencyCode}
      )
      SELECT CASE WHEN starts_with(operation_key, 'player:')
          THEN COALESCE(substring(operation_key FROM
            ':((crew-)?ship(-sale|-repair)?|module|repair|emergency|rebuild):'), 'player')
          ELSE split_part(operation_key, ':', 1) END AS key,
        to_char(occurred_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day,
        COALESCE(sum(amount) FILTER (WHERE to_inside), 0)::text AS income,
        COALESCE(sum(amount) FILTER (WHERE from_inside), 0)::text AS spent,
        count(*)::int AS count
      FROM moves WHERE from_inside <> to_inside GROUP BY 1, 2`;
    const byActivity = new Map<Activity, { income: bigint; spent: bigint; count: number }>();
    const byDay = new Map<string, bigint>();
    // Days on which nothing happened belong to the picture as well.
    for (let at = Date.parse(since) + 86_400_000; at <= this.now().getTime(); at += 86_400_000) {
      byDay.set(new Date(at).toISOString().slice(0, 10), 0n);
    }
    for (const row of rows) {
      const activity = activityOf(row.key);
      const sum = byActivity.get(activity) ?? { income: 0n, spent: 0n, count: 0 };
      const [income, spent] = [BigInt(row.income), BigInt(row.spent)];
      byActivity.set(activity, {
        income: sum.income + income,
        spent: sum.spent + spent,
        count: sum.count + row.count,
      });
      byDay.set(row.day, (byDay.get(row.day) ?? 0n) + income - spent);
    }
    return {
      activities: activities.flatMap((activity) => {
        const sum = byActivity.get(activity);
        return sum
          ? [
              {
                activity,
                incomeMinorUnits: String(sum.income),
                spentMinorUnits: String(sum.spent),
                count: sum.count,
              },
            ]
          : [];
      }),
      daily: [...byDay]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([day, change]) => ({ day, changeMinorUnits: String(change) })),
    };
  }

  private async wallets() {
    const rows = await this.sql<Array<{ balance: string }>>`
      SELECT balance_minor_units::text AS balance FROM currency_accounts
      WHERE owner_type = 'player' AND currency_code = ${currencyCode}
      ORDER BY balance_minor_units`;
    const balances = rows.map((row) => Number(row.balance));
    const total = balances.reduce((sum, value) => sum + value, 0);
    const richest = balances.slice(-Math.max(1, Math.round(balances.length / 10)));
    const middle = Math.floor(balances.length / 2);
    const median =
      balances.length % 2 === 1
        ? balances[middle]!
        : ((balances[middle - 1] ?? 0) + (balances[middle] ?? 0)) / 2;
    return {
      players: balances.length,
      totalMinorUnits: whole(total),
      medianMinorUnits: whole(median),
      averageMinorUnits: whole(balances.length ? total / balances.length : 0),
      /** Share of all money that the richest tenth of the players owns. */
      richestTenth: total > 0 ? richest.reduce((sum, value) => sum + value, 0) / total : 0,
      groups: [...fortunes, null].map((limit, index) => {
        const from = index === 0 ? 0 : fortunes[index - 1]!;
        return {
          from,
          below: limit,
          players: balances.filter(
            (value) => value >= from * unit && (limit === null || value < limit * unit),
          ).length,
        };
      }),
    };
  }

  private async players(now: Date, since: string) {
    const [counts] = await this.sql<Array<{ active: number; joined: number }>>`
      SELECT (SELECT count(DISTINCT account_id)::int FROM account_sessions
          WHERE last_seen_at > ${since}) AS active,
        (SELECT count(*)::int FROM accounts WHERE created_at > ${since}) AS joined`;
    const rows = await this.sql<
      Array<{
        age: number;
        players: number;
        balance: number | null;
        ships: number;
        missions: number;
        with_base: number;
        with_crew: number;
      }>
    >`SELECT width_bucket(EXTRACT(epoch FROM ${now.toISOString()}::timestamptz - account.created_at)
            / 86400, ${ages}::float8[])::int AS age,
        count(*)::int AS players, avg(wallet.balance_minor_units)::float8 AS balance,
        avg((SELECT count(*) FROM ship_positions ship
          WHERE ship.player_id = account.id::text))::float8 AS ships,
        avg((SELECT count(*) FROM missions mission
          WHERE mission.player_id = account.id::text AND mission.status = 'completed'))::float8
          AS missions,
        count(*) FILTER (WHERE EXISTS (SELECT 1 FROM planet_claims base
          WHERE base.status = 'owned' AND base.owner_type = 'player'
            AND base.owner_id = account.id::text))::int AS with_base,
        count(*) FILTER (WHERE EXISTS (SELECT 1 FROM crew_members member
          WHERE member.player_id = account.id))::int AS with_crew
      FROM accounts account LEFT JOIN currency_accounts wallet
        ON wallet.owner_type = 'player' AND wallet.owner_id = account.id::text
          AND wallet.currency_code = ${currencyCode}
      GROUP BY 1 ORDER BY 1`;
    return {
      activePlayers: counts!.active,
      newPlayers: counts!.joined,
      progress: rows.map((row) => ({
        fromDays: row.age === 0 ? 0 : ages[row.age - 1]!,
        belowDays: ages[row.age] ?? null,
        players: row.players,
        averageMinorUnits: whole(row.balance),
        ships: row.ships,
        missions: row.missions,
        withBase: row.with_base / row.players,
        withCrew: row.with_crew / row.players,
      })),
    };
  }

  private async missions(since: string) {
    const rows = await this.sql<
      Array<{
        mission_type: MissionType;
        accepted: number;
        completed: number;
        cancelled: number;
        reward: number | null;
        hours: number | null;
      }>
    >`SELECT mission_type, count(*) FILTER (WHERE accepted_at > ${since})::int AS accepted,
        count(*) FILTER (WHERE status = 'completed' AND finished_at > ${since})::int AS completed,
        count(*) FILTER (WHERE status = 'cancelled' AND finished_at > ${since})::int AS cancelled,
        avg(reward_minor_units) FILTER (WHERE status = 'completed' AND finished_at > ${since})
          ::float8 AS reward,
        avg(EXTRACT(epoch FROM finished_at - accepted_at) / 3600)
          FILTER (WHERE status = 'completed' AND finished_at > ${since})::float8 AS hours
      FROM missions WHERE accepted_at > ${since} OR finished_at > ${since}
      GROUP BY 1 ORDER BY 1`;
    return rows.map((row) => ({
      type: row.mission_type,
      accepted: row.accepted,
      completed: row.completed,
      cancelled: row.cancelled,
      averageRewardMinorUnits: row.reward === null ? null : whole(row.reward),
      averageHours: row.hours,
    }));
  }

  private async fights(since: string) {
    const rows = await this.sql<
      Array<{
        danger: "secure" | "guarded" | "dangerous";
        total: number;
        won: number;
        escaped: number;
        surrendered: number;
        defeated: number;
        ships_lost: number;
      }>
    >`SELECT danger, count(*)::int AS total,
        count(*) FILTER (WHERE status = 'won')::int AS won,
        count(*) FILTER (WHERE status IN ('escaped', 'rescued'))::int AS escaped,
        count(*) FILTER (WHERE status = 'surrendered')::int AS surrendered,
        count(*) FILTER (WHERE status = 'defeated')::int AS defeated,
        count(*) FILTER (WHERE state ? 'lostShipName')::int AS ships_lost
      FROM ship_encounters WHERE finished_at > ${since} GROUP BY 1
      ORDER BY array_position(ARRAY['secure', 'guarded', 'dangerous'], danger)`;
    return rows.map(({ ships_lost: shipsLost, ...row }) => ({ ...row, shipsLost }));
  }

  private async raids(since: string) {
    const [row] = await this.sql<Array<{ won: number; lost: number }>>`
      SELECT count(*) FILTER (WHERE status = 'won')::int AS won,
        count(*) FILTER (WHERE status = 'lost')::int AS lost
      FROM base_raids WHERE status <> 'announced' AND strikes_at > ${since}`;
    return row!;
  }

  /** What players and crews sold and bought at stations, from and to each other as well. */
  private async trade(since: string) {
    const rows = await this.sql<
      Array<{ item_id: string; sold: number; bought: number; earned: string }>
    >`SELECT item_id,
        COALESCE(sum(quantity) FILTER (WHERE side = 'sell'), 0)::int AS sold,
        COALESCE(sum(quantity) FILTER (WHERE side = 'buy'), 0)::int AS bought,
        COALESCE(sum(total_minor_units) FILTER (WHERE side = 'sell'), 0)::text AS earned
      FROM trade_log WHERE occurred_at > ${since} GROUP BY 1`;
    return new Map(rows.map(({ item_id: itemId, ...row }) => [itemId, row]));
  }

  private async stocks(): Promise<ReadonlyArray<Readonly<Record<string, number>>>> {
    const rows = await this.sql<Array<{ stocks: Record<string, number> }>>`
      SELECT stocks FROM market_regions`;
    return rows.map((row) => row.stocks);
  }
}

/** Current prices of all visited regions, compared to the base price. */
function priceRange(itemId: string, regions: ReadonlyArray<Readonly<Record<string, number>>>) {
  const target = targetStock(itemId);
  const factors = regions.map((stocks) => scarcityFactor(stocks[itemId] ?? target, target));
  return factors.length === 0
    ? { lowestPrice: 1, averagePrice: 1, highestPrice: 1 }
    : {
        lowestPrice: Math.min(...factors),
        averagePrice: factors.reduce((sum, factor) => sum + factor, 0) / factors.length,
        highestPrice: Math.max(...factors),
      };
}
