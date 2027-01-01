import type { Sql } from "postgres";
import { AppError } from "../errors.js";
import { tradeConfig, type TradeService } from "../market/trade.js";
import type { TravelService } from "../navigation/travel.js";
import { shipModules, type PersonalShipService } from "../ships/service.js";

export const guideSteps = ["mine", "sell", "module", "travel", "scan"] as const;
export type GuideStep = (typeof guideSteps)[number];

/** Provisional rewards of the introduction in credits. */
export const guideConfig = {
  rewards: { mine: 50, sell: 50, module: 100, travel: 100, scan: 150 } satisfies Record<
    GuideStep,
    number
  >,
} as const;

const iso = (value: Date | string) => new Date(value).toISOString();
const minorUnits = (credits: number) =>
  String(Math.round(credits * 10 ** tradeConfig.currency.fractionDigits));

export interface Activity {
  readonly kind: "mining" | "crafting" | "research";
  /** Null for research, which belongs to the player. */
  readonly shipId: string | null;
  readonly subject: string;
  readonly quantity: number;
  readonly startedAt: string;
  /** Null while nobody can tell, for example during mining. */
  readonly endsAt: string | null;
}

/** What a player sees first: ships, running work, money and the introduction. */
export class GuideService {
  constructor(
    private readonly sql: Sql,
    private readonly ships: PersonalShipService,
    private readonly travel: TravelService,
    private readonly trade: TradeService,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async overview(playerId: string) {
    const [{ ships }, summary, steps] = await Promise.all([
      this.travel.overview(playerId),
      this.summary(playerId),
      this.steps(playerId),
    ]);
    const activities = await this.sql<
      Array<{
        kind: Activity["kind"];
        ship_id: string | null;
        subject: string;
        quantity: number;
        started_at: Date | string;
        ends_at: Date | string | null;
      }>
    >`SELECT 'mining' AS kind, operation.ship_id, resource.display_name AS subject,
        operation.mined_units::int AS quantity, operation.started_at, NULL::timestamptz AS ends_at
      FROM mining_operations operation
      JOIN LATERAL (SELECT definition.display_name FROM resource_definitions source
        JOIN item_definitions definition ON definition.item_id = source.item_id
        WHERE source.resource_id = operation.resource_id
        ORDER BY definition.version DESC LIMIT 1) resource ON true
      WHERE operation.player_id = ${playerId} AND operation.status = 'running'
      UNION ALL
      SELECT 'crafting', job.ship_id, item.display_name, COALESCE(job.units, job.quantity), job.started_at, job.finishes_at
      FROM crafting_jobs job
      JOIN LATERAL (SELECT display_name FROM item_definitions
        WHERE item_id = job.item_id ORDER BY version DESC LIMIT 1) item ON true
      WHERE job.player_id = ${playerId} AND job.status = 'running'
      UNION ALL
      SELECT 'research', NULL, technology, level, started_at, finishes_at
      FROM player_research WHERE player_id = ${playerId}::uuid AND NOT completed
      ORDER BY started_at`;
    return {
      ...summary,
      ships: ships.map(({ shipId, name, hull, maxHull, fuel, maxFuel, location, trip }) => ({
        shipId,
        name,
        hull,
        maxHull,
        fuel,
        maxFuel,
        location,
        trip,
      })),
      activities: activities.map((row): Activity => ({
        kind: row.kind,
        shipId: row.ship_id,
        subject: row.subject,
        quantity: row.quantity,
        startedAt: iso(row.started_at),
        endsAt: row.ends_at === null ? null : iso(row.ends_at),
      })),
      guide: steps,
    };
  }

  /** The few values that the header shows on every page. */
  async summary(playerId: string) {
    await this.trade.openWallet(playerId);
    const [row] = await this.sql<
      Array<{
        balance: string;
        unread: number;
        missions: number;
        attacks: number;
        arrival: { shipName: string; name: string; at: string } | null;
      }>
    >`SELECT
        (SELECT balance_minor_units::text FROM currency_accounts WHERE owner_type = 'player'
          AND owner_id = ${playerId} AND currency_code = ${tradeConfig.currency.code}) AS balance,
        (SELECT count(*)::int FROM chat_messages WHERE recipient_id = ${playerId}::uuid
          AND read_at IS NULL AND expires_at > ${this.now().toISOString()}) AS unread,
        (SELECT count(*)::int FROM missions
          WHERE player_id = ${playerId} AND status = 'active') AS missions,
        (SELECT count(*)::int FROM ship_encounters
          WHERE player_id = ${playerId} AND status = 'waiting') AS attacks,
        (SELECT jsonb_build_object('name', trip.destination->>'name', 'at', trip.arrives_at,
            'shipName', (SELECT ship->>'name' FROM player_states player,
              jsonb_array_elements(player.state->'ships') AS ship
              WHERE player.player_id = ${playerId}::uuid AND ship->>'id' = trip.ship_id))
          FROM ship_trips trip WHERE trip.player_id = ${playerId} AND trip.status = 'running'
          ORDER BY trip.arrives_at LIMIT 1) AS arrival`;
    return {
      serverTime: this.now().toISOString(),
      currency: tradeConfig.currency,
      balanceMinorUnits: row!.balance,
      unreadMessages: row!.unread,
      activeMissions: row!.missions,
      waitingAttacks: row!.attacks,
      /** The next ship to arrive somewhere. */
      nextArrival: row!.arrival && {
        shipName: row!.arrival.shipName,
        name: row!.arrival.name,
        at: iso(row!.arrival.at),
      },
    };
  }

  /** Pays the reward of a finished step once. */
  async claim(playerId: string, step: string): Promise<void> {
    if (!isStep(step)) throw new AppError("Unknown step", 404, "STEP_NOT_FOUND");
    await this.trade.openWallet(playerId);
    await this.steps(playerId);
    await this.sql.begin(async (tx) => {
      const claimed = await tx`UPDATE player_guide SET claimed_at = ${this.now().toISOString()}
        WHERE player_id = ${playerId}::uuid AND step = ${step} AND claimed_at IS NULL
        RETURNING step`;
      if (claimed.length === 0) {
        const [done] = await tx`SELECT 1 FROM player_guide
          WHERE player_id = ${playerId}::uuid AND step = ${step}`;
        // A repeated request has already been paid.
        if (done) return;
        throw new AppError("This step is not finished yet", 409, "STEP_NOT_FINISHED");
      }
      await this.trade.payReward(
        tx,
        playerId,
        minorUnits(guideConfig.rewards[step]),
        `guide:${playerId}:${step}`,
      );
    });
  }

  /** Follows from what the player really did. A finished step stays finished. */
  private async steps(playerId: string) {
    const saved = await this.sql<Array<{ step: GuideStep; claimed_at: Date | null }>>`
      SELECT step, claimed_at FROM player_guide WHERE player_id = ${playerId}::uuid`;
    const known = new Map(saved.map((row) => [row.step, row.claimed_at !== null]));
    if (guideSteps.some((step) => !known.has(step))) {
      const [facts] = await this.sql<Array<Record<Exclude<GuideStep, "module">, boolean>>>`SELECT
        EXISTS (SELECT 1 FROM mining_operations
          WHERE player_id = ${playerId} AND mined_units > 0) AS mine,
        EXISTS (SELECT 1 FROM money_ledger_entries entry
          JOIN currency_accounts account ON account.id = entry.account_id
          WHERE account.owner_type = 'player' AND account.owner_id = ${playerId}
            AND entry.entry_type = 'credit' AND starts_with(entry.operation_key, 'market:')) AS sell,
        EXISTS (SELECT 1 FROM ship_trips
          WHERE player_id = ${playerId} AND status = 'completed') AS travel,
        EXISTS (SELECT 1 FROM system_surveys
          WHERE player_id = ${playerId} AND own_level > 0) AS scan`;
      const { ships } = await this.ships.overview(playerId);
      const module = ships.some((ship) =>
        Object.values(ship.modules).some((id) =>
          shipModules.some((entry) => entry.id === id && entry.cost > 0),
        ),
      );
      const done = { ...facts!, module };
      for (const step of guideSteps) {
        if (!done[step] || known.has(step)) continue;
        await this.sql`INSERT INTO player_guide (player_id, step, completed_at)
          VALUES (${playerId}::uuid, ${step}, ${this.now().toISOString()})
          ON CONFLICT DO NOTHING`;
        known.set(step, false);
      }
    }
    return guideSteps.map((step) => ({
      step,
      done: known.has(step),
      claimed: known.get(step) === true,
      rewardMinorUnits: minorUnits(guideConfig.rewards[step]),
    }));
  }
}

const isStep = (value: string): value is GuideStep =>
  (guideSteps as readonly string[]).includes(value);
