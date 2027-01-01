import { randomUUID } from "node:crypto";
import type { Sql, TransactionSql } from "postgres";
import type { AccountRole, AccountStatus } from "../accounts/service.js";
import type { AuditLogger } from "../audit.js";
import { systemClock } from "../clock.js";
import type { RegionService } from "../economy/regions.js";
import type { MoneyService } from "../economy/service.js";
import type { CrisisKind } from "../economy/simulation.js";
import { AppError } from "../errors.js";
import { factionById, factions } from "../factions/factions.js";
import type { IncidentService } from "../factions/incidents.js";
import { relationKey, type IncidentKind, type Relations } from "../factions/politics.js";
import { tradeConfig } from "../market/trade.js";
import type { ServerMonitor } from "../monitor.js";
import { recordWithin } from "../persistence/audit.js";
import { inspectDatabase } from "../persistence/diagnostics.js";
import type { SectorCoordinates } from "../world/generator.js";

export const crisisKinds = ["strike", "energy", "water", "blockade", "epidemic"] as const;
export const reportReasons = ["harassment", "cheating", "name", "other"] as const;
export type ReportReason = (typeof reportReasons)[number];
export type TriggerKind = Exclude<IncidentKind, "aid"> | CrisisKind;

export const adminConfig = {
  pageSize: 50,
  /** Reports by one player within a day. */
  reportsPerDay: 5,
  /** Feedback on the game by one player within a day. */
  feedbackPerDay: 10,
  maxCorrectionMinorUnits: 100_000_000_000n,
} as const;

const iso = (value: Date | string) => new Date(value).toISOString();
const isoOrNull = (value: Date | string | null) => (value === null ? null : iso(value));
const { code: currencyCode } = tradeConfig.currency;

/**
 * Tools for moderators and administrators. Every change needs a reason and is written to the
 * audit log within the same transaction. The routes check the permissions.
 */
export class AdminService {
  constructor(
    private readonly sql: Sql,
    private readonly money: MoneyService,
    private readonly incidents: IncidentService,
    private readonly regions: RegionService,
    private readonly monitor: ServerMonitor,
    private readonly connections: () => number,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Finds by a part of the name, by id, or by the exact address if that is allowed. */
  async players(search: string, byEmail: boolean) {
    const text = search.trim().toLowerCase();
    const rows = await this.sql<
      Array<{
        id: string;
        player_name: string;
        status: AccountStatus;
        roles: AccountRole[];
        open_reports: number;
      }>
    >`SELECT account.id, account.player_name, account.status,
        ARRAY(SELECT role FROM account_roles role WHERE role.account_id = account.id ORDER BY 1)
          AS roles,
        (SELECT count(*)::int FROM abuse_reports report
          WHERE report.player_id = account.id AND report.handled_at IS NULL) AS open_reports
      FROM accounts account
      WHERE strpos(lower(account.player_name), ${text}) > 0 OR account.id::text = ${text}
        OR (${byEmail} AND lower(account.email) = ${text})
      ORDER BY lower(account.player_name) LIMIT ${adminConfig.pageSize}`;
    return rows.map((row) => ({
      id: row.id,
      playerName: row.player_name,
      status: row.status,
      roles: row.roles,
      openReports: row.open_reports,
    }));
  }

  async player(id: string) {
    const [row] = await this.sql<
      Array<{
        player_name: string;
        status: AccountStatus;
        roles: AccountRole[];
        created_at: Date | string;
        last_seen_at: Date | string | null;
        two_factor: boolean;
        due_at: Date | string | null;
        crew_name: string | null;
        ships: number;
        balance: string;
      }>
    >`SELECT account.player_name, account.status, account.created_at,
        account.totp_enabled_at IS NOT NULL AS two_factor, deletion.due_at, crew.name AS crew_name,
        ARRAY(SELECT role FROM account_roles role WHERE role.account_id = account.id ORDER BY 1)
          AS roles,
        (SELECT max(last_seen_at) FROM account_sessions session
          WHERE session.account_id = account.id) AS last_seen_at,
        (SELECT count(*)::int FROM ship_positions WHERE player_id = account.id::text) AS ships,
        COALESCE((SELECT balance_minor_units::text FROM currency_accounts
          WHERE owner_type = 'player' AND owner_id = account.id::text
            AND currency_code = ${currencyCode}), '0') AS balance
      FROM accounts account
      LEFT JOIN account_deletions deletion ON deletion.account_id = account.id
      LEFT JOIN crew_members member ON member.player_id = account.id
      LEFT JOIN crews crew ON crew.id = member.crew_id
      WHERE account.id = ${id}::uuid`;
    if (!row) throw new AppError("Player not found", 404, "PLAYER_NOT_FOUND");
    return {
      id,
      playerName: row.player_name,
      status: row.status,
      roles: row.roles,
      createdAt: iso(row.created_at),
      lastSeenAt: isoOrNull(row.last_seen_at),
      twoFactorEnabled: row.two_factor,
      deletionDueAt: isoOrNull(row.due_at),
      crewName: row.crew_name,
      ships: row.ships,
      balanceMinorUnits: row.balance,
    };
  }

  async report(input: {
    readonly reporterId: string;
    readonly playerId: string;
    readonly reason: ReportReason;
    readonly note: string;
  }): Promise<void> {
    const { reporterId, playerId, reason, note } = input;
    if (reporterId === playerId) {
      throw new AppError("You cannot do this with yourself", 400, "SELF_CONTACT");
    }
    const now = this.now();
    await this.sql.begin(async (tx) => {
      // One after another, so parallel requests cannot pass the limit.
      await tx`SELECT 1 FROM accounts WHERE id = ${reporterId}::uuid FOR NO KEY UPDATE`;
      const [recent] = await tx<Array<{ count: number }>>`SELECT count(*)::int AS count
        FROM abuse_reports WHERE reporter_id = ${reporterId}::uuid
          AND created_at > ${new Date(now.getTime() - 86_400_000).toISOString()}`;
      if (recent!.count >= adminConfig.reportsPerDay) {
        throw new AppError("Too many reports today", 429, "RATE_LIMITED");
      }
      const [player] = await tx`SELECT 1 FROM accounts WHERE id = ${playerId}::uuid`;
      if (!player) throw new AppError("Player not found", 404, "PLAYER_NOT_FOUND");
      const added = await tx`INSERT INTO abuse_reports
          (id, reporter_id, player_id, reason, note, created_at)
        VALUES (${randomUUID()}::uuid, ${reporterId}::uuid, ${playerId}::uuid, ${reason},
          ${note.trim()}, ${now.toISOString()})
        ON CONFLICT DO NOTHING RETURNING id`;
      if (added.length === 0) {
        throw new AppError("Your report is already being handled", 409, "ALREADY_REPORTED");
      }
    });
  }

  /** Open reports first, the oldest of them on top. */
  async reports() {
    const rows = await this.sql<
      Array<{
        id: string;
        player_id: string;
        player_name: string;
        reporter_name: string | null;
        handler_name: string | null;
        reason: ReportReason;
        note: string;
        created_at: Date | string;
        decision: string | null;
        handled_at: Date | string | null;
      }>
    >`SELECT report.id, report.player_id, player.player_name, reporter.player_name AS reporter_name,
        handler.player_name AS handler_name, report.reason, report.note, report.created_at,
        report.decision, report.handled_at
      FROM abuse_reports report JOIN accounts player ON player.id = report.player_id
      LEFT JOIN accounts reporter ON reporter.id = report.reporter_id
      LEFT JOIN accounts handler ON handler.id = report.handled_by
      ORDER BY report.handled_at IS NOT NULL, report.handled_at DESC, report.created_at
      LIMIT ${adminConfig.pageSize}`;
    return rows.map((row) => ({
      id: row.id,
      playerId: row.player_id,
      playerName: row.player_name,
      reporterName: row.reporter_name,
      reason: row.reason,
      note: row.note,
      createdAt: iso(row.created_at),
      decision: row.decision,
      handlerName: row.handler_name,
      handledAt: isoOrNull(row.handled_at),
    }));
  }

  async closeReport(actorId: string, reportId: string, decision: string): Promise<void> {
    await this.sql.begin(async (tx) => {
      const closed = await tx<Array<{ player_id: string }>>`UPDATE abuse_reports
        SET decision = ${decision}, handled_by = ${actorId}::uuid,
          handled_at = ${this.now().toISOString()}
        WHERE id = ${reportId}::uuid AND handled_at IS NULL
          AND player_id <> ${actorId}::uuid RETURNING player_id`;
      if (!closed[0]) throw new AppError("This report is not open", 409, "REPORT_CLOSED");
      await this.record(tx, actorId, "report.closed", "account", closed[0].player_id, {
        reportId,
        reason: decision,
      });
    });
  }

  async economy(playerId: string | null) {
    const supply = await this.sql<Array<{ owner_type: string; balance: string; accounts: number }>>`
      SELECT owner_type, sum(balance_minor_units)::text AS balance, count(*)::int AS accounts
      FROM currency_accounts WHERE currency_code = ${currencyCode} GROUP BY 1 ORDER BY 1`;
    const richest = await this.sql<Array<{ id: string; player_name: string; balance: string }>>`
      SELECT account.id, account.player_name, wallet.balance_minor_units::text AS balance
      FROM currency_accounts wallet JOIN accounts account ON account.id::text = wallet.owner_id
      WHERE wallet.owner_type = 'player' AND wallet.currency_code = ${currencyCode}
      ORDER BY wallet.balance_minor_units DESC, account.id LIMIT 10`;
    const [day] = await this.sql<
      Array<{ transfers: number; volume: string; player_sales: number }>
    >`
      SELECT count(*)::int AS transfers, COALESCE(sum(amount_minor_units), 0)::text AS volume,
        (SELECT count(*)::int FROM market_transactions
          WHERE seller_type = 'player' AND occurred_at > now() - interval '1 day') AS player_sales
      FROM money_ledger_entries
      WHERE entry_type = 'debit' AND occurred_at > now() - interval '1 day'`;
    const entries = await this.sql<
      Array<{
        id: string;
        operation_key: string;
        occurred_at: Date | string;
        amount: string;
        from_type: string;
        from_name: string | null;
        to_type: string;
        to_name: string | null;
      }>
    >`SELECT debit.id::text, debit.operation_key, debit.occurred_at,
        debit.amount_minor_units::text AS amount, source.owner_type AS from_type,
        COALESCE(payer.player_name, paying.name) AS from_name, target.owner_type AS to_type,
        COALESCE(payee.player_name, paid.name) AS to_name
      FROM money_ledger_entries debit
      JOIN money_ledger_entries credit ON credit.operation_key = debit.operation_key
        AND credit.entry_type = 'credit'
      JOIN currency_accounts source ON source.id = debit.account_id
      JOIN currency_accounts target ON target.id = credit.account_id
      LEFT JOIN accounts payer ON source.owner_type = 'player' AND payer.id::text = source.owner_id
      LEFT JOIN crews paying ON source.owner_type = 'crew' AND paying.id::text = source.owner_id
      LEFT JOIN accounts payee ON target.owner_type = 'player' AND payee.id::text = target.owner_id
      LEFT JOIN crews paid ON target.owner_type = 'crew' AND paid.id::text = target.owner_id
      WHERE debit.entry_type = 'debit' ${
        playerId === null
          ? this.sql``
          : this.sql`AND debit.operation_key IN (SELECT entry.operation_key
              FROM money_ledger_entries entry
              JOIN currency_accounts own ON own.id = entry.account_id
              WHERE own.owner_type = 'player' AND own.owner_id = ${playerId}
              ORDER BY entry.id DESC LIMIT ${adminConfig.pageSize})`
      }
      ORDER BY debit.id DESC LIMIT ${adminConfig.pageSize}`;
    return {
      currency: tradeConfig.currency,
      supply: supply.map((row) => ({
        ownerType: row.owner_type,
        accounts: row.accounts,
        balanceMinorUnits: row.balance,
      })),
      richest: richest.map((row) => ({
        id: row.id,
        playerName: row.player_name,
        balanceMinorUnits: row.balance,
      })),
      day: {
        transfers: day!.transfers,
        volumeMinorUnits: day!.volume,
        playerSales: day!.player_sales,
      },
      transactions: entries.map((row) => ({
        id: row.id,
        // The first part names the kind of business without ids.
        kind: row.operation_key.split(":")[0]!,
        occurredAt: iso(row.occurred_at),
        amountMinorUnits: row.amount,
        from: { type: row.from_type, name: row.from_name },
        to: { type: row.to_type, name: row.to_name },
      })),
    };
  }

  /** Books between the player and the treasury. A negative amount takes money away. */
  async correctMoney(input: {
    readonly id: string;
    readonly actorId: string;
    readonly playerId: string;
    readonly amountMinorUnits: string;
    readonly reason: string;
  }): Promise<void> {
    const { actorId, playerId, reason } = input;
    if (!/^-?[1-9]\d{0,14}$/.test(input.amountMinorUnits)) {
      throw new AppError("Invalid amount", 400, "VALIDATION_FAILED");
    }
    if (actorId === playerId) {
      throw new AppError("Nobody can correct the own account", 409, "SELF_CORRECTION");
    }
    const signed = BigInt(input.amountMinorUnits);
    const amount = signed < 0n ? -signed : signed;
    if (amount > adminConfig.maxCorrectionMinorUnits) {
      throw new AppError("Invalid amount", 400, "VALIDATION_FAILED");
    }
    await this.sql.begin(async (tx) => {
      const accounts = await tx<Array<{ id: string; owner_type: string }>>`
        SELECT id, owner_type FROM currency_accounts WHERE currency_code = ${currencyCode}
          AND ((owner_type = 'player' AND owner_id = ${playerId})
            OR (owner_type = 'treasury' AND owner_id = ${tradeConfig.treasuryId}))
        ORDER BY id FOR UPDATE`;
      const wallet = accounts.find((account) => account.owner_type === "player");
      const treasury = accounts.find((account) => account.owner_type === "treasury");
      if (!wallet || !treasury) {
        throw new AppError("The player has no money account yet", 404, "MONEY_ACCOUNT_NOT_FOUND");
      }
      const [from, to] = signed > 0n ? [treasury, wallet] : [wallet, treasury];
      const owner =
        signed > 0n
          ? ({ type: "system", id: tradeConfig.treasuryId } as const)
          : ({ type: "player", id: playerId } as const);
      const key = "admin-correction:" + input.id;
      const { replayed } = await this.money.transferWithin(
        tx,
        from.id,
        to.id,
        owner,
        amount.toString(),
        key,
      );
      if (replayed) return;
      await this.record(tx, actorId, "money.corrected", "account", playerId, {
        amountMinorUnits: input.amountMinorUnits,
        reason,
      });
    });
  }

  async world(stationSearch: string) {
    const text = stationSearch.trim().toLowerCase();
    const stations = await this.sql<
      Array<{
        id: string;
        name: string;
        status: string;
        operator_type: string;
        system_name: string | null;
        x: number;
        y: number;
        z: number;
      }>
    >`SELECT station.id, station.name, station.status, station.operator_type,
        system.state->>'name' AS system_name, system.sector_x AS x, system.sector_y AS y,
        system.sector_z AS z
      FROM stations station JOIN world_systems system ON system.system_id = station.system_id
      WHERE strpos(lower(station.name), ${text}) > 0
        OR strpos(lower(COALESCE(system.state->>'name', '')), ${text}) > 0
      ORDER BY lower(station.name), station.id LIMIT ${adminConfig.pageSize}`;
    const incidents = await this.sql<
      Array<{
        id: string;
        kind: IncidentKind;
        crisis: CrisisKind | null;
        name: string;
        x: number;
        y: number;
        z: number;
        ends_at: Date | string | null;
      }>
    >`SELECT id, kind, details->>'crisis' AS crisis, location->>'name' AS name, sector_x AS x,
        sector_y AS y, sector_z AS z, ends_at FROM world_incidents
      WHERE status = 'active' ORDER BY started_at DESC, id LIMIT ${adminConfig.pageSize}`;
    const [clock] = await this.sql<Array<{ relations: Relations }>>`
      SELECT relations FROM politics_clock WHERE id = 1`;
    return {
      stations: stations.map(({ x, y, z, ...row }) => ({
        id: row.id,
        name: row.name,
        status: row.status,
        operatorType: row.operator_type,
        systemName: row.system_name,
        sector: { x, y, z },
      })),
      incidents: incidents.map(({ x, y, z, ...row }) => ({
        id: row.id,
        kind: row.kind,
        crisis: row.crisis,
        systemName: row.name,
        sector: { x, y, z },
        endsAt: isoOrNull(row.ends_at),
      })),
      relations: Object.entries(clock?.relations ?? {}).map(([key, value]) => {
        const [a, b] = key.split("|") as [string, string];
        return {
          factions: [a, b].map((id) => ({ id, name: factionById(id).name })),
          value: Math.round(value),
        };
      }),
    };
  }

  /** The generated galaxy itself stays as it is, because it follows from the seed. */
  async editStation(input: {
    readonly actorId: string;
    readonly stationId: string;
    readonly name: string;
    readonly open: boolean;
    readonly reason: string;
  }): Promise<void> {
    const name = input.name.trim();
    if (!name || name.length > 96) {
      throw new AppError("Invalid name", 400, "VALIDATION_FAILED");
    }
    await this.sql.begin(async (tx) => {
      const [station] = await tx<Array<{ status: string }>>`SELECT status FROM stations
        WHERE id = ${input.stationId}::uuid FOR UPDATE`;
      if (!station) throw new AppError("Station not found", 404, "STATION_NOT_FOUND");
      if (station.status === "under_construction") {
        throw new AppError("The station is under construction", 409, "CONSTRUCTION_INCOMPLETE");
      }
      const status = input.open ? "operational" : "disabled";
      await tx`UPDATE stations SET name = ${name}, status = ${status}, updated_at = now()
        WHERE id = ${input.stationId}::uuid`;
      await this.record(tx, input.actorId, "station.edited", "station", input.stationId, {
        name,
        status,
        reason: input.reason,
      });
    });
  }

  async trigger(input: {
    readonly actorId: string;
    readonly kind: TriggerKind;
    readonly sector: SectorCoordinates;
    readonly reason: string;
  }): Promise<void> {
    const { actorId, kind, sector, reason } = input;
    // Both also start their clocks if the server is new.
    await this.regions.region(sector, true);
    await this.incidents.settle();
    await this.sql.begin(async (tx) => {
      const target = `${sector.x}/${sector.y}/${sector.z}`;
      if (isCrisis(kind)) {
        if (!(await this.regions.startCrisis(tx, sector, kind))) {
          throw new AppError("Such an event is already running there", 409, "INCIDENT_RUNNING");
        }
      } else await this.incidents.trigger(tx, kind, sector);
      await this.record(tx, actorId, "incident.triggered", "sector", target, { kind, reason });
    });
    // A crisis becomes visible as an aid campaign.
    await this.incidents.settle();
  }

  async stopIncident(actorId: string, id: string, reason: string): Promise<void> {
    await this.sql.begin(async (tx) => {
      await this.incidents.stop(tx, id);
      await this.record(tx, actorId, "incident.stopped", "incident", id, { reason });
    });
  }

  async setRelation(input: {
    readonly actorId: string;
    readonly factionIds: readonly [string, string];
    readonly value: number;
    readonly reason: string;
  }): Promise<void> {
    const { factionIds, value, reason } = input;
    const known = factionIds.every((id) => factions.some((faction) => faction.id === id));
    if (!known || factionIds[0] === factionIds[1] || Math.abs(value) > 100) {
      throw new AppError("Invalid relation", 400, "VALIDATION_FAILED");
    }
    const key = relationKey(...factionIds);
    await this.sql.begin(async (tx) => {
      const updated = await tx`UPDATE politics_clock
        SET relations = relations || jsonb_build_object(${key}::text, ${value}::float8)
        WHERE id = 1 RETURNING id`;
      if (updated.length === 0) {
        throw new AppError("The world has not started yet", 409, "WORLD_NOT_READY");
      }
      await this.record(tx, input.actorId, "faction.relation", "factions", key, { value, reason });
    });
  }

  /** Starts the next attempt of due work at once, also after the last automatic one. */
  async retryWork(actorId: string, job: string, itemId: string, reason: string): Promise<void> {
    await this.sql.begin(async (tx) => {
      const [row] = await tx`UPDATE failed_work SET retry_at = now(), attempts = 1
        WHERE job = ${job} AND item_id = ${itemId} RETURNING job`;
      if (!row) throw new AppError("This work is no longer waiting", 404, "WORK_NOT_FOUND");
      await this.record(tx, actorId, "work.retried", "work", `${job}:${itemId}`, { reason });
    });
  }

  async status() {
    const started = performance.now();
    const [counts] = await this.sql<
      Array<{
        players: number;
        active_players: number;
        sectors: number;
        systems: number;
        stations: number;
        generator_versions: number[];
        running_trips: number;
        database_bytes: string;
        database_connections: number;
        politics_tick: string | null;
        economy_tick: string | null;
      }>
    >`SELECT (SELECT count(*)::int FROM accounts) AS players,
        (SELECT count(DISTINCT account_id)::int FROM account_sessions
          WHERE revoked_at IS NULL AND last_seen_at > now() - interval '1 day') AS active_players,
        (SELECT count(*)::int FROM world_sectors) AS sectors,
        (SELECT count(*)::int FROM world_systems) AS systems,
        (SELECT count(*)::int FROM stations) AS stations,
        ARRAY(SELECT DISTINCT generator_version FROM world_systems ORDER BY 1)
          AS generator_versions,
        (SELECT count(*)::int FROM ship_trips WHERE status = 'running') AS running_trips,
        pg_database_size(current_database())::text AS database_bytes,
        (SELECT count(*)::int FROM pg_stat_activity WHERE datname = current_database())
          AS database_connections,
        (SELECT last_tick::text FROM politics_clock) AS politics_tick,
        (SELECT last_tick::text FROM economy_clock) AS economy_tick`;
    const databaseMs = Math.round(performance.now() - started);
    const failedWork = await this.sql<
      Array<{
        job: string;
        item_id: string;
        attempts: number;
        details: Record<string, unknown>;
        first_failed_at: Date | string;
        last_failed_at: Date | string;
        retry_at: Date | string | null;
      }>
    >`SELECT * FROM failed_work ORDER BY retry_at NULLS FIRST, job, item_id LIMIT 100`;
    const hour = Math.floor(this.now().getTime() / 3_600_000);
    const behind = (tick: string | null) => (tick === null ? null : hour - Number(tick));
    return {
      ...this.monitor.snapshot(),
      failedWork: failedWork.map((row) => ({
        job: row.job,
        itemId: row.item_id,
        attempts: row.attempts,
        details: row.details,
        firstFailedAt: new Date(row.first_failed_at).toISOString(),
        lastFailedAt: new Date(row.last_failed_at).toISOString(),
        retryAt: row.retry_at === null ? null : new Date(row.retry_at).toISOString(),
      })),
      liveConnections: this.connections(),
      databaseMs,
      databaseMegabytes: Math.round(Number(counts!.database_bytes) / 1_048_576),
      databaseConnections: counts!.database_connections,
      players: counts!.players,
      activePlayers: counts!.active_players,
      runningTrips: counts!.running_trips,
      world: {
        sectors: counts!.sectors,
        systems: counts!.systems,
        stations: counts!.stations,
        generatorVersions: counts!.generator_versions,
        politicsHoursBehind: behind(counts!.politics_tick),
        economyHoursBehind: behind(counts!.economy_tick),
      },
    };
  }

  /** Reads all inventories, so it only runs on request. */
  diagnose() {
    return inspectDatabase(this.sql);
  }

  async audit(input: { readonly targetId?: string; readonly before?: number }) {
    const rows = await this.sql<
      Array<{
        id: string;
        occurred_at: Date | string;
        actor_name: string | null;
        action: string;
        target_type: string;
        target_name: string | null;
        target_id: string;
        metadata: Record<string, string | number | boolean>;
      }>
    >`SELECT event.id::text, event.occurred_at, event.action, event.target_type, event.target_id,
        event.metadata, actor.player_name AS actor_name, target.player_name AS target_name
      FROM audit_events event
      LEFT JOIN accounts actor ON actor.id::text = event.actor_id
      LEFT JOIN accounts target ON event.target_type = 'account'
        AND target.id::text = event.target_id
      WHERE true
        ${input.targetId ? this.sql`AND (event.target_id = ${input.targetId} OR event.actor_id = ${input.targetId})` : this.sql``}
        ${input.before ? this.sql`AND event.id < ${input.before}` : this.sql``}
      ORDER BY event.id DESC LIMIT ${adminConfig.pageSize}`;
    return rows.map((row) => ({
      id: Number(row.id),
      occurredAt: iso(row.occurred_at),
      actorName: row.actor_name,
      action: row.action,
      targetName:
        row.target_name ??
        (["sector", "factions", "incident"].includes(row.target_type) ? row.target_id : null),
      metadata: row.metadata,
    }));
  }

  private record(tx: TransactionSql, ...event: Parameters<AuditLogger["record"]>): Promise<void> {
    return recordWithin(tx, systemClock, ...event);
  }
}

const isCrisis = (kind: TriggerKind): kind is CrisisKind =>
  (crisisKinds as readonly string[]).includes(kind);
