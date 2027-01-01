import type { Sql, TransactionSql } from "postgres";
import type { AuditLogger } from "../audit.js";
import type { CrewService } from "../crews/service.js";
import type { MoneyService } from "../economy/service.js";
import { AppError } from "../errors.js";
import { marketEscrowId } from "../market/service.js";
import { tradeConfig } from "../market/trade.js";
import type { AccountService } from "./service.js";

/** Provisional: the roadmap asks for a waiting period but leaves its length open. */
export const deletionConfig = {
  waitDays: 14,
  sweepMs: 10 * 60_000,
} as const;

export interface DeletionView {
  readonly waitDays: number;
  /** Null while no deletion is requested. */
  readonly dueAt: string | null;
}

/**
 * Deletes accounts after a waiting period, with everything that belongs to the player. Books that
 * must stay complete, such as the money ledger, only keep the random id of the account.
 */
export class AccountDeletionService {
  /** Settles transports before their goods and money disappear. */
  releaseContracts: ((tx: TransactionSql, playerId: string) => Promise<void>) | null = null;

  constructor(
    private readonly sql: Sql,
    private readonly accounts: AccountService,
    private readonly crews: CrewService,
    private readonly money: MoneyService,
    private readonly audit: AuditLogger,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async status(accountId: string): Promise<DeletionView> {
    const [row] = await this.sql<Array<{ due_at: Date | string }>>`SELECT due_at
      FROM account_deletions WHERE account_id = ${accountId}::uuid`;
    return {
      waitDays: deletionConfig.waitDays,
      dueAt: row ? new Date(row.due_at).toISOString() : null,
    };
  }

  /** Until the period ends the account works as usual and the request can be withdrawn. */
  async request(input: {
    readonly accountId: string;
    readonly playerName: string;
    readonly password: string;
    readonly code?: string;
  }): Promise<DeletionView> {
    const { accountId } = input;
    const profile = await this.accounts.getProfile(accountId);
    if (input.playerName.trim() !== profile.playerName) {
      throw new AppError("The player name does not match", 400, "CONFIRMATION_REQUIRED");
    }
    await this.accounts.confirmIdentity(accountId, input.password, input.code);
    const now = this.now();
    const due = new Date(now.getTime() + deletionConfig.waitDays * 86_400_000);
    const added = await this.sql.begin(async (tx) => {
      await this.assertAdminRemains(tx, accountId);
      return tx`INSERT INTO account_deletions (account_id, requested_at, due_at)
        VALUES (${accountId}::uuid, ${now.toISOString()}, ${due.toISOString()})
        ON CONFLICT (account_id) DO NOTHING RETURNING account_id`;
    });
    if (added.length === 1) {
      await this.audit.record(accountId, "account.deletion.requested", "account", accountId, {});
    }
    return this.status(accountId);
  }

  async cancel(accountId: string): Promise<void> {
    const removed = await this.sql`DELETE FROM account_deletions
      WHERE account_id = ${accountId}::uuid AND completed_at IS NULL
        AND due_at > ${this.now().toISOString()} RETURNING account_id`;
    if (removed.length === 0) {
      throw new AppError("There is no request to withdraw", 409, "DELETION_NOT_REQUESTED");
    }
    await this.audit.record(accountId, "account.deletion.withdrawn", "account", accountId, {});
  }

  /**
   * Deletes every account whose period is over. This includes accounts that came back with a
   * backup, because their entry in the list stays.
   */
  async settle(): Promise<void> {
    const due = await this.sql<Array<{ id: string }>>`SELECT account.id
      FROM account_deletions deletion JOIN accounts account ON account.id = deletion.account_id
      WHERE deletion.due_at <= ${this.now().toISOString()} ORDER BY deletion.due_at, account.id`;
    const failures: unknown[] = [];
    for (const { id } of due) {
      try {
        await this.erase(id);
      } catch (error) {
        // One account must not keep the others waiting.
        failures.push(error);
      }
    }
    if (failures.length > 0) throw failures[0];
  }

  private async erase(id: string): Promise<void> {
    const closed = await this.sql.begin(async (tx) => {
      const [request] = await tx`SELECT 1 FROM account_deletions WHERE account_id = ${id}::uuid
        AND due_at <= ${this.now().toISOString()} FOR UPDATE`;
      if (!request) return false;
      await this.assertAdminRemains(tx, id);
      // From here on nobody can use the account any more.
      await tx`UPDATE accounts SET status = 'disabled' WHERE id = ${id}::uuid`;
      await tx`UPDATE account_sessions SET revoked_at = ${this.now().toISOString()}
        WHERE account_id = ${id}::uuid AND revoked_at IS NULL`;
      return true;
    });
    if (!closed) return;
    await this.crews.releaseMember(id);
    await this.sql.begin(async (tx) => {
      await tx`SELECT 1 FROM player_states WHERE player_id = ${id}::uuid FOR UPDATE`;
      const [member] = await tx`SELECT 1 FROM crew_members WHERE player_id = ${id}::uuid`;
      if (member) throw new Error("The account still belongs to a crew");
      await this.releaseContracts?.(tx, id);
      const shipIds = await this.eraseJourneys(tx, id);
      const refund = await this.eraseShops(tx, id);
      await this.erasePossessions(tx, id, shipIds);
      await this.returnMoney(tx, id, refund);
      await this.eraseTraces(tx, id);
      const [account] = await tx<Array<{ email: string }>>`DELETE FROM accounts
        WHERE id = ${id}::uuid RETURNING email`;
      await tx`DELETE FROM account_invites WHERE lower(email) = lower(${account!.email})`;
      await tx`UPDATE account_deletions SET completed_at = ${this.now().toISOString()}
        WHERE account_id = ${id}::uuid`;
    });
    await this.audit.record("system", "account.deleted", "account", id, {});
  }

  private async assertAdminRemains(tx: TransactionSql, id: string): Promise<void> {
    await tx`SELECT pg_advisory_xact_lock(hashtext('spacetravel-last-admin'))`;
    const [last] = await tx`SELECT 1 FROM account_roles
      WHERE account_id = ${id}::uuid AND role = 'admin' AND NOT EXISTS (
        SELECT 1 FROM account_roles other JOIN accounts account ON account.id = other.account_id
        WHERE other.role = 'admin' AND other.account_id <> ${id}::uuid
          AND account.status = 'active' AND NOT EXISTS (SELECT 1 FROM account_deletions deletion
            WHERE deletion.account_id = other.account_id))`;
    if (last) {
      throw new AppError("The last administrator cannot be deleted", 409, "LAST_ADMIN");
    }
  }

  private async eraseJourneys(tx: TransactionSql, id: string): Promise<string[]> {
    const ships = await tx<Array<{ id: string }>>`
      SELECT ship_id AS id FROM ship_positions WHERE player_id = ${id}
      UNION SELECT ship->>'id' FROM player_states, jsonb_array_elements(state->'ships') ship
        WHERE player_id = ${id}::uuid AND jsonb_typeof(state->'ships') = 'array'`;
    const shipIds = ships.map((ship) => ship.id);
    // Attacks and events of a journey go with it.
    await tx`DELETE FROM ship_trips
      WHERE player_id = ${id} OR ship_id = ANY(${shipIds}::text[])`;
    await tx`DELETE FROM ship_configurations WHERE ship_id = ANY(${shipIds}::text[])`;
    await tx`DELETE FROM failed_work WHERE strpos(item_id, ${id}) > 0`;
    await tx`DELETE FROM mining_operations WHERE player_id = ${id}`;
    await tx`DELETE FROM crafting_jobs WHERE player_id = ${id}`;
    await tx`DELETE FROM ship_orders WHERE player_id = ${id}::uuid`;
    await tx`DELETE FROM ship_costs WHERE payer_type = 'player' AND payer_id = ${id}::uuid`;
    await tx`DELETE FROM lost_ships WHERE player_id = ${id}::uuid`;
    await tx`DELETE FROM lost_cargo WHERE owner_type = 'player' AND owner_id = ${id}`;
    // Whatever the player has found is free again.
    await tx`UPDATE lost_cargo SET salvager_id = NULL, custody_until = NULL
      WHERE salvager_id = ${id}`;
    await tx`DELETE FROM lost_ship_payments WHERE player_id = ${id}::uuid`;
    await tx`DELETE FROM player_blueprints WHERE player_id = ${id}::uuid`;
    await tx`DELETE FROM player_research WHERE player_id = ${id}::uuid`;
    await tx`DELETE FROM player_research_focus WHERE player_id = ${id}::uuid`;
    await tx`DELETE FROM crew_operation_members WHERE player_id = ${id}::uuid`;
    await tx`DELETE FROM missions WHERE player_id = ${id}`;
    await tx`DELETE FROM ship_loadouts WHERE player_id = ${id}`;
    await tx`DELETE FROM trade_book WHERE player_id = ${id}`;
    await tx`DELETE FROM goods_costs WHERE owner_type = 'player' AND owner_id = ${id}`;
    await tx`DELETE FROM trade_log WHERE owner_type = 'player' AND owner_id = ${id}`;
    // What others can see stays, but without the name.
    await tx`UPDATE published_surveys SET player_id = NULL WHERE player_id = ${id}`;
    await tx`UPDATE unique_discoveries SET player_id = NULL WHERE player_id = ${id}`;
    await tx`UPDATE system_surveys SET source_id = NULL WHERE source_id = ${id}`;
    await tx`DELETE FROM location_visits WHERE player_id = ${id}`;
    await tx`DELETE FROM system_surveys WHERE player_id = ${id}`;
    // A given name stays. The right to choose one passes to the next founder.
    await tx`DELETE FROM system_names WHERE founder_id = ${id} AND name IS NULL`;
    await tx`UPDATE system_names SET founder_id = NULL WHERE founder_id = ${id}`;
    await tx`DELETE FROM trip_event_sequels WHERE player_id = ${id}`;
    await tx`DELETE FROM player_reputations WHERE player_id = ${id}`;
    await tx`DELETE FROM incident_contributions WHERE player_id = ${id}`;
    await tx`DELETE FROM ship_positions WHERE ship_id = ANY(${shipIds}::text[])`;
    return shipIds;
  }

  /** Ends all offers. Returns the money that was set aside for purchases. */
  private async eraseShops(tx: TransactionSql, id: string): Promise<Map<string, bigint>> {
    await tx`DELETE FROM direct_trades WHERE ${id} IN (proposer_id, partner_id)`;
    const shops = await tx<Array<{ id: string }>>`SELECT id FROM market_shops
      WHERE owner_type = 'player' AND owner_id = ${id}`;
    const shopIds = shops.map((shop) => shop.id);
    const offers = await tx<
      Array<{ side: string; currency_code: string; status: string; reserved: string }>
    >`SELECT offer_side AS side, currency_code, status,
        (unit_price_minor_units * remaining_quantity)::text AS reserved
      FROM market_offers WHERE shop_id = ANY(${shopIds}::uuid[]) ORDER BY id FOR UPDATE`;
    const refund = new Map<string, bigint>();
    for (const offer of offers) {
      if (offer.side !== "buy" || offer.status !== "open") continue;
      const sum = (refund.get(offer.currency_code) ?? 0n) + BigInt(offer.reserved);
      refund.set(offer.currency_code, sum);
    }
    await tx`DELETE FROM market_offer_escrow WHERE offer_id IN
      (SELECT id FROM market_offers WHERE shop_id = ANY(${shopIds}::uuid[]))`;
    // Offers with sales stay, because the books of the buyers refer to them.
    await tx`DELETE FROM market_offers offer WHERE shop_id = ANY(${shopIds}::uuid[])
      AND NOT EXISTS (SELECT 1 FROM market_transactions sale WHERE sale.offer_id = offer.id)`;
    await tx`UPDATE market_offers SET remaining_quantity = 0, status = 'cancelled',
        revision = revision + 1, updated_at = now()
      WHERE shop_id = ANY(${shopIds}::uuid[]) AND status = 'open'`;
    await tx`DELETE FROM market_shops shop WHERE id = ANY(${shopIds}::uuid[])
      AND NOT EXISTS (SELECT 1 FROM market_offers offer WHERE offer.shop_id = shop.id)`;
    await tx`UPDATE market_shops SET shop_name = '–' WHERE id = ANY(${shopIds}::uuid[])`;
    return refund;
  }

  private async erasePossessions(
    tx: TransactionSql,
    id: string,
    shipIds: readonly string[],
  ): Promise<void> {
    // The planets are free again.
    const claims = await tx<Array<{ planet_id: string }>>`SELECT planet_id FROM planet_claims
      WHERE owner_type = 'player' AND owner_id = ${id} ORDER BY planet_id FOR UPDATE`;
    const planets = claims.map((claim) => claim.planet_id);
    const bases = await tx<Array<{ id: string }>>`DELETE FROM bases
      WHERE planet_id = ANY(${planets}::text[]) RETURNING id`;
    await tx`DELETE FROM planet_claims WHERE planet_id = ANY(${planets}::text[])`;
    const containers = await tx<Array<{ id: string }>>`SELECT id FROM inventory_containers
      WHERE (owner_type = 'player' AND owner_id = ${id})
        OR (owner_type = 'ship' AND owner_id = ANY(${[...shipIds]}::text[]))
        OR (owner_type = 'base' AND owner_id = ANY(${bases.map((base) => base.id)}::text[]))
        OR id IN (SELECT container_id FROM station_storages WHERE player_id = ${id})
      ORDER BY id FOR UPDATE`;
    const ids = containers.map((container) => container.id);
    await tx`DELETE FROM station_storages WHERE player_id = ${id}`;
    await tx`DELETE FROM inventory_stacks WHERE container_id = ANY(${ids}::uuid[])`;
    await tx`DELETE FROM inventory_containers WHERE id = ANY(${ids}::uuid[])`;
    await tx`DELETE FROM inventory_access
      WHERE principal_type = 'player' AND principal_id = ${id}`;
    await tx`DELETE FROM entity_ownership WHERE owner_type = 'player' AND owner_id = ${id}`;
    await tx`DELETE FROM player_states WHERE player_id = ${id}::uuid`;
  }

  /** The money supply stays constant, so everything goes back to where it came from. */
  private async returnMoney(
    tx: TransactionSql,
    id: string,
    refund: ReadonlyMap<string, bigint>,
  ): Promise<void> {
    const accounts = await tx<
      Array<{ id: string; owner_type: string; currency_code: string; balance: string }>
    >`SELECT id, owner_type, currency_code, balance_minor_units::text AS balance
      FROM currency_accounts
      WHERE (owner_type = 'player' AND owner_id = ${id})
        OR (owner_type = 'system' AND owner_id = ${marketEscrowId})
        OR (owner_type = 'treasury' AND owner_id = ${tradeConfig.treasuryId})
      ORDER BY id FOR UPDATE`;
    const find = (type: string, currency: string) =>
      accounts.find((entry) => entry.owner_type === type && entry.currency_code === currency);
    for (const wallet of accounts.filter((entry) => entry.owner_type === "player")) {
      const treasury = find("treasury", wallet.currency_code);
      if (wallet.balance === "0") continue;
      if (!treasury) throw new Error("The treasury has no account in this currency");
      const actor = { type: "player", id } as const;
      const key = `account-deleted:${id}:${wallet.id}`;
      await this.money.transferWithin(tx, wallet.id, treasury.id, actor, wallet.balance, key);
    }
    for (const [currency, amount] of refund) {
      const escrow = find("system", currency);
      const treasury = find("treasury", currency);
      if (!escrow || !treasury) throw new Error("Money accounts are missing");
      const actor = { type: "system", id: marketEscrowId } as const;
      const key = `account-deleted:${id}:${escrow.id}`;
      await this.money.transferWithin(tx, escrow.id, treasury.id, actor, String(amount), key);
    }
  }

  /** Removes the name wherever other players would still see it. */
  private async eraseTraces(tx: TransactionSql, id: string): Promise<void> {
    await tx`DELETE FROM world_events WHERE aggregate_type = 'player'
      AND (aggregate_id = ${id} OR payload->>'playerId' = ${id})`;
    await tx`DELETE FROM idempotency_records
      WHERE starts_with(idempotency_key, ${"player:" + id + ":"})`;
    await tx`UPDATE crew_settlements SET payouts = (
        SELECT jsonb_agg(CASE WHEN payout->>'playerId' = ${id}
          THEN payout || '{"playerName": ""}' ELSE payout END ORDER BY position)
        FROM jsonb_array_elements(payouts) WITH ORDINALITY entry(payout, position))
      WHERE payouts @> jsonb_build_array(jsonb_build_object('playerId', ${id}::text))`;
    const [account] = await tx<Array<{ player_name: string }>>`SELECT player_name FROM accounts
      WHERE id = ${id}::uuid FOR UPDATE`;
    const name = account!.player_name;
    await tx`UPDATE crew_polls SET creator_name = '' WHERE creator_name = ${name}`;
    await tx`SELECT set_config('spacetravel.erase_names', 'on', true)`;
    await tx`UPDATE crew_log SET actor_name = '' WHERE actor_name = ${name}`;
    await tx`UPDATE crew_log SET subject = CASE WHEN subject = ${name} THEN ''
          ELSE '–' || substr(subject, length(${name}::text) + 1) END
      WHERE event_type = ANY(${namedEvents}::text[])
        AND (subject = ${name} OR starts_with(subject, ${name + ", "}))`;
    await tx`SELECT set_config('spacetravel.erase_names', 'off', true)`;
  }
}

/** Entries of the crew log whose subject is a member. */
const namedEvents = [
  "appeal.accepted",
  "appeal.rejected",
  "deputy.appointed",
  "deputy.dismissed",
  "leader.changed",
  "member.assigned",
  "member.excluded",
  "member.invited",
  "member.joined",
  "request.rejected",
];
