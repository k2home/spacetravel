import { randomUUID } from "node:crypto";
import type { Sql, TransactionSql } from "postgres";
import type { MoneyService } from "../economy/service.js";
import { AppError } from "../errors.js";
import type { InventoryService } from "../inventory/service.js";
import { storageConfig, usedCargoUnits } from "../inventory/storage.js";
import { marketEscrowId } from "../market/service.js";
import { tradeConfig, type TradeService } from "../market/trade.js";
import { sellBases } from "../bases/sale.js";
import { refundPayments } from "../ships/losses.js";
import { reclaimShips, sellShips } from "./fleet.js";
import { announceExpense } from "./notices.js";
import { clearStock } from "./salvage.js";
import { developmentConfig, facilityLevel } from "./technology.js";
import { closeOffers } from "./trading.js";
import { cancelDevelopment } from "./windup.js";

/** Rights are granted by ranks and additional roles. The leader always has all of them. */
/** Reasons for a booking on the crew account, as allowed by the database. */
type CrewTransactionKind =
  "cash" | "storage" | "base" | "ship" | "research" | "staff" | "project" | "trade" | "operation";

export const crewRights = [
  "members",
  "exclude",
  "assign",
  "deputy",
  "treasury_withdraw",
  "treasury_view",
  "storage_goods",
  "storage_capacity",
  "storage_log",
  "bases_build",
  "bases_operate",
  "ships_use",
  "ships_trade",
  "trade",
  "trade_offers",
  "trade_routes",
  "fleets",
  "operations",
  "defense",
  "defense_rules",
  "calendar",
  "polls",
  "research",
  "staff_hire",
  "staff_dismiss",
  "staff_assign",
  "projects_start",
  "projects_tasks",
  "description",
  "rules",
  "announce",
  "pin",
  "log",
] as const;
export type CrewRight = (typeof crewRights)[number];

/** Provisional values (roadmap section 23). All tuning of crews belongs here. */
export const crewConfig = {
  emblems: ["star", "comet", "planet", "rocket", "shield", "anchor", "crystal", "compass"],
  /** Withdrawals count against the personal limit for this long. */
  limitWindowMs: 24 * 60 * 60_000,
  actionLogMs: 30 * 24 * 60 * 60_000,
  maxPositions: 20,
  maxPinned: 10,
  directorySize: 20,
  logSize: 100,
  sweepMs: 60 * 60_000,
  /**
   * The central storage, in cargo units. Each extension adds `stepUnits` and costs
   * `stepCostMinorUnits` times its number. New crews start like migration 0019 says.
   */
  storage: { startUnits: 20, stepUnits: 20, maxUnits: 200, stepCostMinorUnits: 50_000 },
} as const;

export interface CrewPositionInput {
  readonly name: string;
  readonly rights: readonly string[];
  readonly dailyLimitMinorUnits: string;
  /** What one member may spend on research within a day. */
  readonly researchLimitMinorUnits?: string;
  readonly share: number;
}

export interface CrewGoodsInput {
  /** Chosen by the client. A repetition with the same id moves nothing twice. */
  readonly id: string;
  /** Own inventory or hold of an own ship. */
  readonly containerId: string;
  readonly stackId: string;
  readonly quantity: number;
}

interface PositionRow {
  id: string;
  kind: "rank" | "role";
  name: string;
  sort_order: number;
  rights: CrewRight[];
  daily_limit: string;
  research_limit: string;
  share: number;
}
export interface CrewRow {
  id: string;
  name: string;
  emblem: string;
  description: string;
  leader_id: string;
  /** Only members see them. */
  internal_rules: string;
  accepts_applications: boolean;
}
interface MemberRow {
  player_id: string;
  player_name: string;
  account_status: string;
  rank_id: string;
  role_ids: string[];
  status_text: string;
  joined_at: Date | string;
}
/** A member inside a transaction, with the crew row locked. */
export interface CrewActor {
  readonly id: string;
  readonly name: string;
  readonly crew: CrewRow;
  readonly leader: boolean;
  /** Including the rights of a temporary deputy. */
  readonly rights: ReadonlySet<CrewRight>;
  /** Only these can be passed on, or a deputy could make them last. */
  readonly permanentRights: ReadonlySet<CrewRight>;
  readonly rankOrder: number;
  readonly dailyLimit: bigint;
  readonly researchLimit: bigint;
}

export class CrewService {
  constructor(
    private readonly sql: Sql,
    private readonly money: MoneyService,
    private readonly trade: TradeService,
    private readonly inventory: InventoryService,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Everything the player may see about the own crew, invitations and former crews. */
  async overview(playerId: string) {
    const [membership] = await this.sql<Array<{ crew_id: string }>>`SELECT crew_id
      FROM crew_members WHERE player_id = ${playerId}::uuid`;
    const requests = await this.sql<
      Array<{ crew_id: string; name: string; emblem: string; kind: "invitation" | "application" }>
    >`SELECT request.crew_id, crew.name, crew.emblem, request.kind FROM crew_requests request
      JOIN crews crew ON crew.id = request.crew_id
      WHERE request.player_id = ${playerId}::uuid ORDER BY request.created_at DESC`;
    const exclusions = await this.sql<
      Array<{
        id: string;
        name: string;
        reason: string;
        appeal: string | null;
        decision: "accepted" | "rejected" | null;
      }>
    >`SELECT exclusion.id, crew.name, exclusion.reason, exclusion.appeal, exclusion.decision
      FROM crew_exclusions exclusion JOIN crews crew ON crew.id = exclusion.crew_id
      WHERE exclusion.player_id = ${playerId}::uuid ORDER BY exclusion.excluded_at DESC LIMIT 5`;
    const settlements = await this.sql<
      Array<{
        id: string;
        crew_name: string;
        dissolved_at: Date | string;
        payouts: unknown;
        goods: string;
        bases: string;
        ships: string;
        projects: string;
      }>
    >`SELECT *, goods_minor_units::text AS goods,
        bases_minor_units::text AS bases, ships_minor_units::text AS ships,
        projects_minor_units::text AS projects FROM crew_settlements
      WHERE payouts @> ${JSON.stringify([{ playerId }])}::text::jsonb
      ORDER BY dissolved_at DESC LIMIT 5`;
    return {
      currency: tradeConfig.currency,
      emblems: crewConfig.emblems,
      rights: crewRights,
      requests: requests.map((row) => ({
        crewId: row.crew_id,
        crewName: row.name,
        emblem: row.emblem,
        kind: row.kind,
      })),
      exclusions: exclusions.map(({ name, ...row }) => ({ ...row, crewName: name })),
      settlements: settlements.map((row) => ({
        id: row.id,
        crewName: row.crew_name,
        dissolvedAt: new Date(row.dissolved_at).toISOString(),
        goodsMinorUnits: row.goods,
        basesMinorUnits: row.bases,
        shipsMinorUnits: row.ships,
        projectsMinorUnits: row.projects,
        payouts: row.payouts as Array<{
          playerId: string;
          playerName: string;
          amountMinorUnits: string;
        }>,
      })),
      crew: membership ? await this.view(playerId) : null,
    };
  }

  /** Applicants can write to the leader before they join. */
  async directory(search: string) {
    const pattern = "%" + search.trim().replace(/[\\%_]/g, "\\$&") + "%";
    const rows = await this.sql<
      Array<CrewRow & { members: number; leader_name: string }>
    >`SELECT crew.id, crew.name,
        crew.emblem, crew.description, crew.accepts_applications, crew.leader_id, leader.player_name AS leader_name,
        (SELECT count(*)::int FROM crew_members member WHERE member.crew_id = crew.id) AS members
      FROM crews crew JOIN accounts leader ON leader.id = crew.leader_id
      WHERE crew.name ILIKE ${pattern}
      ORDER BY members DESC, lower(crew.name) LIMIT ${crewConfig.directorySize}`;
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      emblem: row.emblem,
      description: row.description,
      acceptsApplications: row.accepts_applications,
      members: row.members,
      leader: { id: row.leader_id, name: row.leader_name },
    }));
  }

  async found(playerId: string, input: { name: string; emblem: string }): Promise<void> {
    const name = crewName(input.name);
    assertEmblem(input.emblem);
    await this.trade.overview(playerId);
    const now = this.now().toISOString();
    const id = randomUUID();
    await uniqueName(
      this.sql.begin(async (tx) => {
        await tx`INSERT INTO crews (id, name, emblem, leader_id, created_at)
          VALUES (${id}::uuid, ${name}, ${input.emblem}, ${playerId}::uuid, ${now})`;
        const ranks = [
          { name: "Leitung", rights: [...crewRights] },
          { name: "Offizier", rights: ["members", "pin", "announce", "treasury_view"] },
          { name: "Mitglied", rights: [] },
        ];
        for (const [index, rank] of ranks.entries()) {
          await tx`INSERT INTO crew_positions (id, crew_id, kind, name, sort_order, rights)
            VALUES (${randomUUID()}::uuid, ${id}::uuid, 'rank', ${rank.name}, ${index},
              ${rank.rights}::text[])`;
        }
        await tx`INSERT INTO currency_accounts (id, owner_type, owner_id, currency_code)
          VALUES (${randomUUID()}::uuid, 'crew', ${id}, ${tradeConfig.currency.code})`;
        const { cargoUnitWeightGrams, cargoUnitVolumeCm3 } = storageConfig;
        await tx`INSERT INTO inventory_containers
          (id, owner_type, owner_id, capacity_weight_grams, capacity_volume_cm3)
          VALUES (${randomUUID()}::uuid, 'crew', ${id},
            ${String(crewConfig.storage.startUnits * cargoUnitWeightGrams)},
            ${String(crewConfig.storage.startUnits * cargoUnitVolumeCm3)})`;
        await this.addMember(tx, id, playerId, "first");
        await this.log(tx, id, "decision", "crew.founded", await this.playerName(tx, playerId));
      }),
    );
  }

  async edit(
    playerId: string,
    input: {
      name?: string;
      emblem?: string;
      description?: string;
      internalRules?: string;
      acceptsApplications?: boolean;
    },
  ): Promise<void> {
    await uniqueName(
      this.act(playerId, async (tx, actor) => {
        if (input.name !== undefined || input.emblem !== undefined) assertLeader(actor);
        if (input.name !== undefined) {
          const name = crewName(input.name);
          await tx`UPDATE crews SET name = ${name} WHERE id = ${actor.crew.id}::uuid`;
          await this.log(tx, actor.crew.id, "decision", "crew.renamed", actor.name, name);
        }
        if (input.emblem !== undefined) {
          assertEmblem(input.emblem);
          await tx`UPDATE crews SET emblem = ${input.emblem} WHERE id = ${actor.crew.id}::uuid`;
        }
        if (input.description !== undefined) {
          assertRight(actor, "description");
          const description = text(input.description, "description", 0, 1000);
          await tx`UPDATE crews SET description = ${description}
            WHERE id = ${actor.crew.id}::uuid`;
          await this.log(tx, actor.crew.id, "action", "crew.described", actor.name);
        }
        if (input.internalRules !== undefined || input.acceptsApplications !== undefined) {
          assertRight(actor, "rules");
        }
        if (input.internalRules !== undefined) {
          const rules = text(input.internalRules, "internalRules", 0, 2000);
          const changed = await tx`UPDATE crews SET internal_rules = ${rules}
            WHERE id = ${actor.crew.id}::uuid AND internal_rules <> ${rules} RETURNING id`;
          if (changed.length) {
            await this.log(tx, actor.crew.id, "decision", "crew.rules", actor.name);
          }
        }
        if (input.acceptsApplications !== undefined) {
          const open = input.acceptsApplications;
          const changed = await tx`UPDATE crews SET accepts_applications = ${open}
            WHERE id = ${actor.crew.id}::uuid AND accepts_applications <> ${open} RETURNING id`;
          if (changed.length) {
            const type = open ? "applications.opened" : "applications.closed";
            await this.log(tx, actor.crew.id, "decision", type, actor.name);
          }
        }
      }),
    );
  }

  async invite(playerId: string, targetId: string): Promise<void> {
    await this.act(playerId, async (tx, actor) => {
      assertRight(actor, "members");
      const name = await this.playerName(tx, targetId);
      const [member] = await tx`SELECT 1 FROM crew_members
        WHERE player_id = ${targetId}::uuid AND crew_id = ${actor.crew.id}::uuid`;
      if (member) throw new AppError("This player is already a member", 409, "ALREADY_MEMBER");
      const [request] = await tx<
        Array<{ kind: "invitation" | "application" }>
      >`SELECT kind FROM crew_requests
        WHERE crew_id = ${actor.crew.id}::uuid AND player_id = ${targetId}::uuid`;
      if (request?.kind === "invitation") return;
      if (request) {
        // Applicants have opened their money account when they applied.
        await this.join(tx, actor.crew, targetId, name, actor.name);
        return;
      }
      await tx`INSERT INTO crew_requests (crew_id, player_id, kind, created_at)
        VALUES (${actor.crew.id}::uuid, ${targetId}::uuid, 'invitation',
          ${this.now().toISOString()})`;
      await this.log(tx, actor.crew.id, "action", "member.invited", actor.name, name);
      await this.notify(tx, "crew.invited", targetId, actor.crew.name);
    });
  }

  /** Applying to a crew that has already sent an invitation joins it at once. */
  async apply(playerId: string, crewId: string): Promise<void> {
    await this.trade.overview(playerId);
    await this.sql.begin(async (tx) => {
      const crew = await this.lockCrew(tx, crewId);
      await this.assertFree(tx, playerId);
      const name = await this.playerName(tx, playerId);
      const [request] = await tx<
        Array<{ kind: "invitation" | "application" }>
      >`SELECT kind FROM crew_requests
        WHERE crew_id = ${crewId}::uuid AND player_id = ${playerId}::uuid`;
      if (request?.kind === "invitation") {
        await this.join(tx, crew, playerId, name, name);
      } else if (!request) {
        if (!crew.accepts_applications) {
          throw new AppError("This crew accepts no applications", 409, "APPLICATIONS_CLOSED");
        }
        await tx`INSERT INTO crew_requests (crew_id, player_id, kind, created_at)
          VALUES (${crewId}::uuid, ${playerId}::uuid, 'application', ${this.now().toISOString()})`;
      }
    });
  }

  /** Withdraws an own application or declines an invitation. */
  async withdrawRequest(playerId: string, crewId: string): Promise<void> {
    await this.sql`DELETE FROM crew_requests
      WHERE crew_id = ${crewId}::uuid AND player_id = ${playerId}::uuid`;
  }

  /** Rejects an application or takes back an invitation. Rejected applications are deleted. */
  async rejectRequest(playerId: string, targetId: string): Promise<void> {
    await this.act(playerId, async (tx, actor) => {
      assertRight(actor, "members");
      const removed = await tx`DELETE FROM crew_requests
        WHERE crew_id = ${actor.crew.id}::uuid AND player_id = ${targetId}::uuid RETURNING kind`;
      if (removed.length === 0) return;
      const name = await this.playerName(tx, targetId, false);
      await this.log(tx, actor.crew.id, "action", "request.rejected", actor.name, name);
    });
  }

  async exclude(playerId: string, targetId: string, reasonInput: string): Promise<void> {
    const reason = text(reasonInput, "reason", 1, 300);
    await this.act(playerId, async (tx, actor) => {
      assertRight(actor, "exclude");
      const target = await this.subordinate(tx, actor, targetId);
      await reclaimShips(tx, actor.crew.id, targetId, this.now());
      await tx`DELETE FROM crew_members WHERE player_id = ${targetId}::uuid`;
      await tx`INSERT INTO crew_exclusions (id, crew_id, player_id, reason, excluded_at)
        VALUES (${randomUUID()}::uuid, ${actor.crew.id}::uuid, ${targetId}::uuid, ${reason},
          ${this.now().toISOString()})`;
      await this.log(
        tx,
        actor.crew.id,
        "decision",
        "member.excluded",
        actor.name,
        target.player_name,
      );
      await this.notify(tx, "crew.excluded", targetId, actor.crew.name);
    });
  }

  /** One appeal for each exclusion, decided by the leader for good. */
  async appeal(playerId: string, exclusionId: string, appealInput: string): Promise<void> {
    const appeal = text(appealInput, "appeal", 1, 500);
    const updated = await this.sql`UPDATE crew_exclusions SET appeal = ${appeal}
      WHERE id = ${exclusionId}::uuid AND player_id = ${playerId}::uuid AND appeal IS NULL
      RETURNING id`;
    if (updated.length === 0) {
      throw new AppError("No further appeal is possible", 409, "APPEAL_NOT_POSSIBLE");
    }
  }

  /** An accepted appeal invites the player again. */
  async decideAppeal(playerId: string, exclusionId: string, accept: boolean): Promise<void> {
    await this.act(playerId, async (tx, actor) => {
      assertLeader(actor);
      const [exclusion] = await tx<Array<{ player_id: string }>>`UPDATE crew_exclusions
        SET decision = ${accept ? "accepted" : "rejected"}
        WHERE id = ${exclusionId}::uuid AND crew_id = ${actor.crew.id}::uuid
          AND appeal IS NOT NULL AND decision IS NULL RETURNING player_id`;
      if (!exclusion) throw new AppError("No open appeal", 404, "APPEAL_NOT_FOUND");
      const name = await this.playerName(tx, exclusion.player_id, false);
      const type = accept ? "appeal.accepted" : "appeal.rejected";
      await this.log(tx, actor.crew.id, "decision", type, actor.name, name);
      if (!accept) return;
      const invited = await tx`INSERT INTO crew_requests (crew_id, player_id, kind, created_at)
        SELECT ${actor.crew.id}::uuid, ${exclusion.player_id}::uuid, 'invitation',
          ${this.now().toISOString()}
        WHERE NOT EXISTS (SELECT 1 FROM crew_members
          WHERE player_id = ${exclusion.player_id}::uuid AND crew_id = ${actor.crew.id}::uuid)
        ON CONFLICT DO NOTHING RETURNING kind`;
      if (invited.length)
        await this.notify(tx, "crew.invited", exclusion.player_id, actor.crew.name);
    });
  }

  /** A leader without a named successor hands over to the highest ranked deputy. */
  async leave(playerId: string): Promise<void> {
    await this.act(playerId, async (tx, actor) => {
      if (actor.leader) {
        const deputy = await this.deputy(tx, actor.crew);
        if (!deputy) {
          throw new AppError("Name a successor or dissolve the crew", 409, "SUCCESSOR_REQUIRED");
        }
        await this.handOver(tx, actor.crew, deputy, actor.name);
      }
      await reclaimShips(tx, actor.crew.id, playerId, this.now());
      await tx`DELETE FROM crew_members WHERE player_id = ${playerId}::uuid`;
      await this.log(tx, actor.crew.id, "decision", "member.left", actor.name);
    });
  }

  async appointLeader(playerId: string, targetId: string): Promise<void> {
    await this.act(playerId, async (tx, actor) => {
      assertLeader(actor);
      if (targetId === playerId) return;
      const member = (await this.members(tx, actor.crew.id)).find(
        (entry) => entry.player_id === targetId,
      );
      if (!member) throw memberNotFound();
      await this.handOver(tx, actor.crew, member, actor.name);
    });
  }

  /** Assigns rank and roles. Nobody can grant more than the own rank allows. */
  async assign(
    playerId: string,
    targetId: string,
    rankId: string,
    roleIds: readonly string[],
  ): Promise<void> {
    await this.act(playerId, async (tx, actor) => {
      assertRight(actor, "assign");
      const target =
        actor.leader && targetId === playerId
          ? (await this.members(tx, actor.crew.id)).find((entry) => entry.player_id === targetId)!
          : await this.subordinate(tx, actor, targetId);
      const positions = await this.positions(tx, actor.crew.id);
      const rank = positions.find((entry) => entry.id === rankId && entry.kind === "rank");
      const roles = [...new Set(roleIds)].map((id) =>
        positions.find((entry) => entry.id === id && entry.kind === "role"),
      );
      if (!rank || roles.some((role) => !role)) {
        throw new AppError("Rank or role not found", 404, "POSITION_NOT_FOUND");
      }
      if (!actor.leader && rank.sort_order <= actor.rankOrder) throw forbidden();
      const before = new Set([target.rank_id, ...target.role_ids]);
      const after = new Set([rank.id, ...roles.map((role) => role!.id)]);
      for (const position of positions) {
        // Neither granting nor taking away reaches beyond the own rights.
        if (before.has(position.id) !== after.has(position.id)) assertCovers(actor, position);
      }
      await tx`UPDATE crew_members SET rank_id = ${rank.id}::uuid
        WHERE player_id = ${targetId}::uuid`;
      await tx`DELETE FROM crew_member_roles WHERE player_id = ${targetId}::uuid`;
      for (const role of roles) {
        await tx`INSERT INTO crew_member_roles (player_id, role_id)
          VALUES (${targetId}::uuid, ${role!.id}::uuid)`;
      }
      const subject = [target.player_name, rank.name, ...roles.map((role) => role!.name)];
      await this.log(
        tx,
        actor.crew.id,
        "decision",
        "member.assigned",
        actor.name,
        subject.join(", "),
      );
    });
  }

  /** Only the leader shapes the structure. Changes apply from the next request on. */
  async savePosition(
    playerId: string,
    kind: "rank" | "role",
    id: string | null,
    input: CrewPositionInput,
  ): Promise<void> {
    const name = text(input.name, "name", 1, 32);
    const rights = [...new Set(input.rights)];
    if (rights.some((right) => !(crewRights as readonly string[]).includes(right))) {
      throw new AppError("Unknown right", 400, "VALIDATION_FAILED");
    }
    const researchLimit = input.researchLimitMinorUnits ?? "0";
    if (
      !/^\d{1,15}$/.test(input.dailyLimitMinorUnits) ||
      !/^\d{1,15}$/.test(researchLimit) ||
      !Number.isInteger(input.share) ||
      input.share < 0 ||
      input.share > 100
    ) {
      throw new AppError("Invalid limit or share", 400, "VALIDATION_FAILED");
    }
    await this.act(playerId, async (tx, actor) => {
      assertLeader(actor);
      const crewId = actor.crew.id;
      const limit = input.dailyLimitMinorUnits;
      if (id) {
        const updated = await tx`UPDATE crew_positions SET name = ${name},
            rights = ${rights}::text[], daily_limit_minor_units = ${limit}, share = ${input.share},
            research_limit_minor_units = ${researchLimit}
          WHERE id = ${id}::uuid AND crew_id = ${crewId}::uuid AND kind = ${kind} RETURNING id`;
        if (updated.length === 0) {
          throw new AppError("Rank or role not found", 404, "POSITION_NOT_FOUND");
        }
      } else {
        const positions = await this.positions(tx, crewId);
        if (positions.length >= crewConfig.maxPositions) {
          throw new AppError("Too many ranks and roles", 409, "POSITION_LIMIT");
        }
        const order = Math.max(-1, ...positions.map((entry) => entry.sort_order)) + 1;
        await tx`INSERT INTO crew_positions
          (id, crew_id, kind, name, sort_order, rights, daily_limit_minor_units, share,
            research_limit_minor_units)
          VALUES (${randomUUID()}::uuid, ${crewId}::uuid, ${kind}, ${name}, ${order},
            ${rights}::text[], ${limit}, ${input.share}, ${researchLimit})`;
      }
      await this.log(tx, crewId, "decision", "position.saved", actor.name, name);
    });
  }

  /** Swaps a rank with its upper neighbour. */
  async raiseRank(playerId: string, id: string): Promise<void> {
    await this.act(playerId, async (tx, actor) => {
      assertLeader(actor);
      const ranks = (await this.positions(tx, actor.crew.id)).filter(
        (entry) => entry.kind === "rank",
      );
      const index = ranks.findIndex((entry) => entry.id === id);
      if (index < 0) throw new AppError("Rank or role not found", 404, "POSITION_NOT_FOUND");
      if (index === 0) return;
      const [rank, upper] = [ranks[index]!, ranks[index - 1]!];
      await tx`UPDATE crew_positions SET sort_order = CASE WHEN id = ${rank.id}::uuid
          THEN ${upper.sort_order}::int ELSE ${rank.sort_order}::int END
        WHERE id IN (${rank.id}::uuid, ${upper.id}::uuid)`;
      await this.log(tx, actor.crew.id, "decision", "position.saved", actor.name, rank.name);
    });
  }

  async deletePosition(playerId: string, id: string): Promise<void> {
    await this.act(playerId, async (tx, actor) => {
      assertLeader(actor);
      const positions = await this.positions(tx, actor.crew.id);
      const position = positions.find((entry) => entry.id === id);
      if (!position) return;
      if (position.kind === "rank") {
        const [used] = await tx`SELECT 1 FROM crew_members WHERE rank_id = ${id}::uuid LIMIT 1`;
        if (used || positions.filter((entry) => entry.kind === "rank").length === 1) {
          throw new AppError("This rank is still in use", 409, "POSITION_IN_USE");
        }
      }
      await tx`DELETE FROM crew_positions WHERE id = ${id}::uuid`;
      await this.log(tx, actor.crew.id, "decision", "position.deleted", actor.name, position.name);
    });
  }

  async setStatus(playerId: string, status: string): Promise<void> {
    const value = text(status, "status", 0, 80);
    await this.sql`UPDATE crew_members SET status_text = ${value}
      WHERE player_id = ${playerId}::uuid`;
  }

  /** Announcements stay in the decision log and cannot be changed afterwards. */
  async announce(playerId: string, message: string): Promise<void> {
    const value = text(message, "message", 1, 500);
    await this.act(playerId, async (tx, actor) => {
      assertRight(actor, "announce");
      await this.log(tx, actor.crew.id, "decision", "announcement", actor.name, value);
    });
  }

  async pin(playerId: string, messageId: string, pinned: boolean): Promise<void> {
    await this.act(playerId, async (tx, actor) => {
      assertRight(actor, "pin");
      if (pinned) {
        const [count] = await tx<Array<{ count: number }>>`SELECT count(*)::int AS count
          FROM chat_messages WHERE crew_id = ${actor.crew.id}::uuid AND pinned
            AND id <> ${messageId}::uuid`;
        if (count!.count >= crewConfig.maxPinned) {
          throw new AppError("Too many pinned messages", 409, "PIN_LIMIT");
        }
      }
      await tx`UPDATE chat_messages SET pinned = ${pinned}
        WHERE id = ${messageId}::uuid AND crew_id = ${actor.crew.id}::uuid
          AND (pinned OR expires_at > ${this.now().toISOString()})`;
    });
  }

  /** Every member may pay in. The id makes a repeated request harmless. */
  async deposit(playerId: string, id: string, amount: string): Promise<void> {
    await this.trade.overview(playerId);
    await this.act(playerId, (tx, actor) => this.book(tx, actor, id, amount, 1));
  }

  async withdraw(playerId: string, id: string, amount: string): Promise<void> {
    await this.trade.overview(playerId);
    await this.act(playerId, (tx, actor) => this.book(tx, actor, id, amount, -1));
  }

  /** What is stored belongs to the crew from then on, whoever brought it. */
  async storeGoods(playerId: string, input: CrewGoodsInput): Promise<void> {
    await this.moveGoods(playerId, input, "in");
  }

  async takeGoods(playerId: string, input: CrewGoodsInput): Promise<void> {
    await this.moveGoods(playerId, input, "out");
  }

  /** Paid from the treasury. `fromUnits` is the size the member saw, so a repetition does nothing. */
  async extendStorage(playerId: string, fromUnits: number): Promise<void> {
    await this.act(playerId, async (tx, actor) => {
      assertRight(actor, "storage_capacity");
      const crewId = actor.crew.id;
      const storageId = await this.storageId(tx, crewId);
      const storage = await this.inventory.getWithin(tx, storageId, { type: "crew", id: crewId });
      const units = capacityUnits(storage);
      if (units !== fromUnits) return;
      const next = nextExtension(units, await this.depotUnits(tx, crewId));
      if (!next) throw new AppError("The storage has its full size", 409, "STORAGE_LIMIT");
      await tx`UPDATE inventory_containers SET revision = revision + 1, updated_at = now(),
          capacity_weight_grams = ${String(next.units * storageConfig.cargoUnitWeightGrams)},
          capacity_volume_cm3 = ${String(next.units * storageConfig.cargoUnitVolumeCm3)}
        WHERE id = ${storageId}::uuid`;
      const key = `crew:${crewId}:storage:${next.units}`;
      await this.pay(tx, crewId, playerId, next.costMinorUnits, key, "storage");
      await this.log(tx, crewId, "decision", "storage.extended", actor.name, String(next.units));
    });
  }

  /** The leader alone decides. The stock is sold and the treasury is shared out by the shares of the ranks. */
  async dissolve(playerId: string, confirmedName: string): Promise<void> {
    await this.act(playerId, async (tx, actor) => {
      assertLeader(actor);
      const { crew } = actor;
      if (confirmedName.trim() !== crew.name) {
        throw new AppError("The crew name does not match", 400, "CONFIRMATION_REQUIRED");
      }
      await this.windUp(tx, crew, playerId);
    });
  }

  private async windUp(tx: TransactionSql, crew: CrewRow, playerId: string): Promise<void> {
    const members = await this.members(tx, crew.id);
    const positions = await this.positions(tx, crew.id);
    const storageId = await this.storageId(tx, crew.id);
    const projects = await cancelDevelopment(tx, crew.id, this.now());
    const sale = await sellBases(tx, crew.id);
    const fleet = await sellShips(tx, crew.id, this.now());
    const shops = await closeOffers(tx, crew.id);
    const goods = shops.goods + sale.goods + fleet.goods + (await clearStock(tx, [storageId]));
    const proceeds = sale.bases + fleet.ships + goods + projects;
    // Ships that were not rebuilt are given up. Contributors get their own money back.
    const lost = await tx<Array<{ id: string; player_id: string | null }>>`
      SELECT ship.id, payment.player_id FROM lost_ships ship
      LEFT JOIN lost_ship_payments payment ON payment.lost_ship_id = ship.id
      WHERE ship.crew_id = ${crew.id}::uuid ORDER BY ship.id FOR UPDATE OF ship`;
    const owners = [
      ...members.map((member) => member.player_id),
      ...lost.flatMap((entry) => entry.player_id ?? []),
    ];
    // All accounts at once and in order, so parallel trades of members cannot deadlock.
    const accounts = await tx<
      Array<{ id: string; owner_type: string; owner_id: string; balance: string }>
    >`SELECT id, owner_type, owner_id, balance_minor_units::text AS balance
      FROM currency_accounts WHERE currency_code = ${tradeConfig.currency.code}
        AND ((owner_type = 'crew' AND owner_id = ${crew.id})
          OR (owner_type = 'treasury' AND owner_id = ${tradeConfig.treasuryId})
          OR (owner_type = 'system' AND owner_id = ${marketEscrowId})
          OR (owner_type = 'player' AND owner_id = ANY(${owners}::text[])))
      ORDER BY id FOR UPDATE`;
    await refundPayments(
      tx,
      this.trade,
      lost.map((entry) => entry.id),
    );
    const treasury = accounts.find((account) => account.owner_type === "crew")!;
    if (proceeds > 0n) {
      await this.money.transferWithin(
        tx,
        accounts.find((account) => account.owner_type === "treasury")!.id,
        treasury.id,
        { type: "system", id: tradeConfig.treasuryId },
        proceeds.toString(),
        `crew:${crew.id}:goods-sold`,
      );
    }
    if (shops.reserved > 0n) {
      await this.money.transferWithin(
        tx,
        accounts.find((account) => account.owner_type === "system")!.id,
        treasury.id,
        { type: "system", id: marketEscrowId },
        shops.reserved.toString(),
        `crew:${crew.id}:offers-closed`,
      );
    }
    const amounts = shareOut(
      BigInt(treasury.balance) + proceeds + shops.reserved,
      members.map((member) => ({
        id: member.player_id,
        share: positions.find((position) => position.id === member.rank_id)!.share,
      })),
      crew.leader_id,
    );
    for (const [memberId, amount] of amounts) {
      if (amount === 0n) continue;
      const wallet = accounts.find((account) => account.owner_id === memberId);
      if (!wallet) throw new Error("A member has no money account");
      await this.money.transferWithin(
        tx,
        treasury.id,
        wallet.id,
        { type: "crew", id: crew.id },
        amount.toString(),
        `crew:${crew.id}:settled:${memberId}`,
      );
    }
    await tx`INSERT INTO crew_settlements
      (id, crew_name, dissolved_at, goods_minor_units, bases_minor_units,
        ships_minor_units, projects_minor_units, payouts)
      VALUES (${crew.id}::uuid, ${crew.name}, ${this.now().toISOString()}, ${goods.toString()},
        ${sale.bases.toString()}, ${fleet.ships.toString()}, ${projects.toString()},
        ${JSON.stringify(
          members.map((member) => ({
            playerId: member.player_id,
            playerName: member.player_name,
            amountMinorUnits: amounts.get(member.player_id)!.toString(),
          })),
        )}::text::jsonb)`;
    for (const member of members) {
      if (member.player_id !== playerId) {
        await this.notify(tx, "crew.dissolved", member.player_id, crew.name);
      }
    }
    await tx`DELETE FROM goods_costs WHERE owner_type = 'crew' AND owner_id = ${crew.id}`;
    await tx`DELETE FROM trade_log WHERE owner_type = 'crew' AND owner_id = ${crew.id}`;
    await tx`DELETE FROM crew_members WHERE crew_id = ${crew.id}::uuid`;
    await tx`DELETE FROM crews WHERE id = ${crew.id}::uuid`;
  }

  /**
   * Ends the membership of a player whose account is deleted. Without a deputy the highest ranked
   * member leads the crew; a crew without other members is dissolved.
   */
  async releaseMember(playerId: string): Promise<void> {
    const [member] = await this.sql`SELECT 1 FROM crew_members WHERE player_id = ${playerId}::uuid`;
    if (!member) return;
    await this.act(playerId, async (tx, actor) => {
      const { crew } = actor;
      if (actor.leader) {
        const others = (await this.members(tx, crew.id)).filter(
          (entry) => entry.player_id !== playerId,
        );
        const successor =
          (await this.deputy(tx, crew)) ??
          others.find((entry) => entry.account_status === "active") ??
          others[0];
        if (!successor) return this.windUp(tx, crew, playerId);
        await this.handOver(tx, crew, successor, actor.name);
      }
      await reclaimShips(tx, crew.id, playerId, this.now());
      await tx`DELETE FROM crew_members WHERE player_id = ${playerId}::uuid`;
      await this.log(tx, crew.id, "decision", "member.left", actor.name);
    });
  }

  /** What other parts of the game show about the own crew. */
  async membership(playerId: string): Promise<{
    readonly id: string;
    readonly name: string;
    readonly rights: ReadonlySet<CrewRight>;
    readonly treasuryMinorUnits: string;
  } | null> {
    const [member] = await this.sql`SELECT 1 FROM crew_members WHERE player_id = ${playerId}::uuid`;
    if (!member) return null;
    try {
      return await this.act(playerId, async (tx, { crew, rights }) => {
        const [treasury] = await tx<Array<{ balance: string }>>`
          SELECT balance_minor_units::text AS balance FROM currency_accounts
          WHERE owner_type = 'crew' AND owner_id = ${crew.id}`;
        return { id: crew.id, name: crew.name, rights, treasuryMinorUnits: treasury!.balance };
      });
    } catch (error) {
      // The membership can end in between.
      if (error instanceof AppError) return null;
      throw error;
    }
  }

  /**
   * Books between the treasury and the game. A negative amount returns money to the treasury.
   * The crew row must be locked.
   */
  async pay(
    tx: TransactionSql,
    crewId: string,
    /** Empty for salaries, which nobody in particular pays. */
    playerId: string | null,
    amountMinorUnits: string,
    key: string,
    kind: "storage" | "base" | "ship" | "research" | "staff" | "project" | "operation",
  ): Promise<void> {
    const refund = amountMinorUnits.startsWith("-");
    const amount = amountMinorUnits.replace("-", "");
    const accounts = await tx<Array<{ id: string; owner_type: string; balance: string }>>`
      SELECT id, owner_type, balance_minor_units::text AS balance FROM currency_accounts
      WHERE currency_code = ${tradeConfig.currency.code}
        AND ((owner_type = 'crew' AND owner_id = ${crewId})
          OR (owner_type = 'treasury' AND owner_id = ${tradeConfig.treasuryId}))`;
    const crew = accounts.find((account) => account.owner_type === "crew");
    const system = accounts.find((account) => account.owner_type === "treasury");
    if (!crew || !system) throw new Error("Money accounts are missing");
    const [from, to] = refund ? [system, crew] : [crew, system];
    const actor = refund
      ? ({ type: "system", id: tradeConfig.treasuryId } as const)
      : ({ type: "crew", id: crewId } as const);
    await this.money.transferWithin(tx, from.id, to.id, actor, amount, key);
    await tx`INSERT INTO crew_transactions
      (id, crew_id, player_id, amount_minor_units, created_at, kind)
      VALUES (${randomUUID()}::uuid, ${crewId}::uuid, ${playerId}::uuid,
        ${refund ? amount : "-" + amount}, ${this.now().toISOString()}, ${kind})`;
    if (!refund && playerId !== null) {
      await announceExpense(tx, crewId, BigInt(amount), BigInt(crew.balance), this.now());
    }
  }

  async sweep(): Promise<void> {
    const limit = new Date(this.now().getTime() - crewConfig.actionLogMs).toISOString();
    await this.sql`DELETE FROM crew_log WHERE kind = 'action'
      AND occurred_at <= least(${limit}::timestamptz, now() - interval '30 days')`;
  }

  private async view(playerId: string) {
    return this.act(playerId, async (tx, actor) => {
      const { crew } = actor;
      const members = await this.members(tx, crew.id);
      const positions = await this.positions(tx, crew.id);
      const activity = await tx<Array<{ account_id: string; last_seen: Date | string }>>`
        SELECT account_id, max(last_seen_at) AS last_seen FROM account_sessions
        WHERE account_id = ANY(${members.map((member) => member.player_id)}::uuid[])
        GROUP BY account_id`;
      const [treasury] = await tx<Array<{ balance: string }>>`
        SELECT balance_minor_units::text AS balance FROM currency_accounts
        WHERE owner_type = 'crew' AND owner_id = ${crew.id}`;
      const mayView = actor.rights.has("treasury_view");
      const contributions = await tx<Array<{ player_id: string; amount: string }>>`
        SELECT player_id, sum(amount_minor_units)::text AS amount FROM crew_transactions
        WHERE crew_id = ${crew.id}::uuid AND kind = 'cash' AND amount_minor_units > 0
          AND (${mayView} OR player_id = ${playerId}::uuid) GROUP BY player_id`;
      const transactions = mayView
        ? await tx<
            Array<{
              id: string;
              player_name: string | null;
              amount: string;
              created_at: Date | string;
              kind: CrewTransactionKind;
            }>
          >`SELECT entry.id, entry.kind, account.player_name, entry.amount_minor_units::text AS amount,
              entry.created_at
            FROM crew_transactions entry LEFT JOIN accounts account ON account.id = entry.player_id
            WHERE entry.crew_id = ${crew.id}::uuid
            ORDER BY entry.created_at DESC LIMIT ${crewConfig.logSize}`
        : [];
      const log = await tx<
        Array<{
          id: string;
          kind: "decision" | "action";
          event_type: string;
          actor_name: string;
          subject: string;
          occurred_at: Date | string;
        }>
      >`SELECT * FROM crew_log WHERE crew_id = ${crew.id}::uuid
          AND (kind = 'decision' OR (${actor.rights.has("log")}
            AND occurred_at > ${this.past(crewConfig.actionLogMs)}))
        ORDER BY id DESC LIMIT ${crewConfig.logSize}`;
      const requests = actor.rights.has("members")
        ? await tx<
            Array<{ player_id: string; player_name: string; kind: "invitation" | "application" }>
          >`
            SELECT request.player_id, account.player_name, request.kind FROM crew_requests request
            JOIN accounts account ON account.id = request.player_id
            WHERE request.crew_id = ${crew.id}::uuid ORDER BY request.created_at`
        : [];
      const appeals = actor.leader
        ? await tx<Array<{ id: string; player_name: string; reason: string; appeal: string }>>`
            SELECT exclusion.id, account.player_name, exclusion.reason, exclusion.appeal
            FROM crew_exclusions exclusion JOIN accounts account ON account.id = exclusion.player_id
            WHERE exclusion.crew_id = ${crew.id}::uuid AND exclusion.appeal IS NOT NULL
              AND exclusion.decision IS NULL ORDER BY exclusion.excluded_at`
        : [];
      const storageId = await this.storageId(tx, crew.id);
      const storage = await this.inventory.getWithin(tx, storageId, { type: "crew", id: crew.id });
      const units = capacityUnits(storage);
      const movements = actor.rights.has("storage_log")
        ? await tx<
            Array<{
              id: string;
              player_name: string;
              item_name: string;
              quantity: number;
              event_type: string;
              occurred_at: Date | string;
            }>
          >`SELECT event.id::text, account.player_name, event.quantity, event.event_type,
              event.occurred_at, (SELECT display_name FROM item_definitions item
                WHERE item.item_id = event.item_id ORDER BY version DESC LIMIT 1) AS item_name
            FROM inventory_events event JOIN accounts account ON account.id::text = event.actor_id
            WHERE event.actor_type = 'player'
              AND event.container_id IN (SELECT ${storageId}::uuid UNION ALL
                SELECT container.id FROM planet_claims claim
                JOIN bases base ON base.planet_id = claim.planet_id
                JOIN inventory_containers container
                  ON container.owner_type = 'base' AND container.owner_id = base.id::text
                WHERE claim.owner_type = 'crew' AND claim.owner_id = ${crew.id})
            ORDER BY event.occurred_at DESC, event.id DESC LIMIT ${crewConfig.logSize}`
        : [];
      return {
        id: crew.id,
        name: crew.name,
        emblem: crew.emblem,
        description: crew.description,
        internalRules: crew.internal_rules,
        acceptsApplications: crew.accepts_applications,
        isLeader: actor.leader,
        rights: [...actor.rights],
        treasuryMinorUnits: treasury!.balance,
        storage: {
          capacityUnits: units,
          usedUnits: usedCargoUnits(storage),
          extension: nextExtension(units, await this.depotUnits(tx, crew.id)),
          stacks: storage.stacks,
          movements: movements.map((entry) => ({
            id: entry.id,
            playerName: entry.player_name,
            itemName: entry.item_name,
            quantity: entry.quantity,
            stored: entry.event_type === "items.transferred.in",
            at: new Date(entry.occurred_at).toISOString(),
          })),
        },
        withdrawableMinorUnits: await this.withdrawable(tx, actor, treasury!.balance),
        positions: positions.map((position) => ({
          id: position.id,
          kind: position.kind,
          name: position.name,
          rights: position.rights,
          dailyLimitMinorUnits: position.daily_limit,
          researchLimitMinorUnits: position.research_limit,
          share: position.share,
        })),
        members: members.map((member) => {
          const seen = activity.find((entry) => entry.account_id === member.player_id)?.last_seen;
          return {
            id: member.player_id,
            name: member.player_name,
            leader: member.player_id === crew.leader_id,
            rankId: member.rank_id,
            roleIds: member.role_ids,
            status: member.status_text,
            joinedAt: new Date(member.joined_at).toISOString(),
            lastActiveAt: seen ? new Date(seen).toISOString() : null,
            contributedMinorUnits:
              mayView || member.player_id === playerId
                ? (contributions.find((entry) => entry.player_id === member.player_id)?.amount ??
                  "0")
                : null,
          };
        }),
        requests: requests.map((row) => ({
          playerId: row.player_id,
          playerName: row.player_name,
          kind: row.kind,
        })),
        appeals: appeals.map(({ player_name, ...row }) => ({ ...row, playerName: player_name })),
        transactions: transactions.map((row) => ({
          id: row.id,
          kind: row.kind,
          playerName: row.player_name,
          amountMinorUnits: row.amount,
          createdAt: new Date(row.created_at).toISOString(),
        })),
        log: log.map((row) => ({
          id: Number(row.id),
          kind: row.kind,
          type: row.event_type,
          actorName: row.actor_name,
          subject: row.subject,
          occurredAt: new Date(row.occurred_at).toISOString(),
        })),
      };
    });
  }

  /** Runs with the crew row locked, so rights cannot change halfway through. */
  async act<T>(
    playerId: string,
    action: (tx: TransactionSql, actor: CrewActor) => Promise<T>,
  ): Promise<T> {
    const result = await this.sql.begin(async (tx) => {
      const [membership] = await tx<Array<{ crew_id: string }>>`SELECT crew_id FROM crew_members
        WHERE player_id = ${playerId}::uuid`;
      if (!membership) throw notMember();
      const crew = await this.lockCrew(tx, membership.crew_id);
      // The membership may have ended while this waited for the lock.
      const member = (await this.members(tx, crew.id)).find(
        (entry) => entry.player_id === playerId,
      );
      if (!member) throw notMember();
      const positions = await this.positions(tx, crew.id);
      const rank = positions.find((entry) => entry.id === member.rank_id)!;
      const held = [rank, ...positions.filter((entry) => member.role_ids.includes(entry.id))];
      const leader = crew.leader_id === playerId;
      const [deputy] = await tx<Array<{ rights: CrewRight[] }>>`SELECT rights FROM crew_deputies
        WHERE player_id = ${playerId}::uuid AND crew_id = ${crew.id}::uuid
          AND ends_at > ${this.now().toISOString()}`;
      const permanent = leader ? crewRights : held.flatMap((entry) => entry.rights);
      return {
        value: await action(tx, {
          id: playerId,
          name: member.player_name,
          crew,
          leader,
          rights: new Set([...permanent, ...(deputy?.rights ?? [])]),
          permanentRights: new Set(permanent),
          rankOrder: rank.sort_order,
          dailyLimit: highest(held, "treasury_withdraw", "daily_limit"),
          researchLimit: highest(held, "research", "research_limit"),
        }),
      };
    });
    return result.value as T;
  }

  /** Also replaces a leader whose account was disabled for good. */
  private async lockCrew(tx: TransactionSql, crewId: string): Promise<CrewRow> {
    const [crew] = await tx<
      CrewRow[]
    >`SELECT id, name, emblem, description, internal_rules, accepts_applications, leader_id
      FROM crews WHERE id = ${crewId}::uuid FOR UPDATE`;
    if (!crew) throw new AppError("Crew not found", 404, "CREW_NOT_FOUND");
    const [lost] = await tx<Array<{ player_name: string }>>`SELECT player_name FROM accounts
      WHERE id = ${crew.leader_id}::uuid AND status = 'disabled'`;
    const deputy = lost ? await this.deputy(tx, crew) : undefined;
    if (!lost || !deputy) return crew;
    await this.handOver(tx, crew, deputy, lost.player_name);
    return { ...crew, leader_id: deputy.player_id };
  }

  private async deputy(tx: TransactionSql, crew: CrewRow): Promise<MemberRow | undefined> {
    const positions = await this.positions(tx, crew.id);
    // Members come sorted by rank and time of joining.
    return (await this.members(tx, crew.id)).find(
      (member) =>
        member.player_id !== crew.leader_id &&
        positions.some(
          (position) =>
            position.rights.includes("deputy") &&
            (position.id === member.rank_id || member.role_ids.includes(position.id)),
        ),
    );
  }

  private async handOver(tx: TransactionSql, crew: CrewRow, to: MemberRow, actorName: string) {
    await tx`UPDATE crews SET leader_id = ${to.player_id}::uuid WHERE id = ${crew.id}::uuid`;
    await this.log(tx, crew.id, "decision", "leader.changed", actorName, to.player_name);
    await this.notify(tx, "crew.leader", to.player_id, crew.name);
  }

  private async join(
    tx: TransactionSql,
    crew: CrewRow,
    playerId: string,
    playerName: string,
    actorName: string,
  ): Promise<void> {
    await this.assertFree(tx, playerId);
    await this.addMember(tx, crew.id, playerId, "last");
    await tx`DELETE FROM crew_requests WHERE player_id = ${playerId}::uuid
      AND crew_id = ${crew.id}::uuid`;
    await this.log(tx, crew.id, "decision", "member.joined", actorName, playerName);
    if (actorName !== playerName) await this.notify(tx, "crew.joined", playerId, crew.name);
  }

  private async addMember(
    tx: TransactionSql,
    crewId: string,
    playerId: string,
    rank: "first" | "last",
  ): Promise<void> {
    const ranks = (await this.positions(tx, crewId)).filter((entry) => entry.kind === "rank");
    const { id } = rank === "first" ? ranks[0]! : ranks.at(-1)!;
    const added = await tx`INSERT INTO crew_members (player_id, crew_id, rank_id, joined_at)
      VALUES (${playerId}::uuid, ${crewId}::uuid, ${id}::uuid, ${this.now().toISOString()})
      ON CONFLICT (player_id) DO NOTHING RETURNING player_id`;
    if (added.length === 0) throw alreadyInCrew();
  }

  private async assertFree(tx: TransactionSql, playerId: string): Promise<void> {
    const [member] = await tx`SELECT 1 FROM crew_members WHERE player_id = ${playerId}::uuid`;
    if (member) throw alreadyInCrew();
  }

  private async subordinate(tx: TransactionSql, actor: CrewActor, targetId: string) {
    const target = (await this.members(tx, actor.crew.id)).find(
      (entry) => entry.player_id === targetId,
    );
    if (!target) throw memberNotFound();
    if (targetId === actor.crew.leader_id || targetId === actor.id) throw forbidden();
    const ranks = await this.positions(tx, actor.crew.id);
    const order = ranks.find((entry) => entry.id === target.rank_id)!.sort_order;
    if (!actor.leader && order <= actor.rankOrder) throw forbidden();
    return target;
  }

  private async withdrawable(
    tx: TransactionSql,
    actor: CrewActor,
    balance: string,
  ): Promise<string> {
    if (actor.leader) return balance;
    if (!actor.rights.has("treasury_withdraw")) return "0";
    const [used] = await tx<Array<{ amount: string }>>`
      SELECT coalesce(-sum(amount_minor_units), 0)::text AS amount FROM crew_transactions
      WHERE crew_id = ${actor.crew.id}::uuid AND player_id = ${actor.id}::uuid
        AND kind = 'cash' AND amount_minor_units < 0 AND created_at > ${this.past(crewConfig.limitWindowMs)}`;
    const rest = actor.dailyLimit - BigInt(used!.amount);
    const available = rest < BigInt(balance) ? rest : BigInt(balance);
    return (available > 0n ? available : 0n).toString();
  }

  private async book(
    tx: TransactionSql,
    actor: CrewActor,
    id: string,
    amount: string,
    direction: 1 | -1,
  ): Promise<void> {
    if (!/^[1-9]\d{0,14}$/.test(amount)) {
      throw new AppError("Invalid amount", 400, "VALIDATION_FAILED");
    }
    const signed = (BigInt(amount) * BigInt(direction)).toString();
    const [existing] = await tx<Array<{ crew_id: string; player_id: string; amount: string }>>`
      SELECT crew_id, player_id, amount_minor_units::text AS amount FROM crew_transactions
      WHERE id = ${id}::uuid`;
    if (existing) {
      if (
        existing.crew_id === actor.crew.id &&
        existing.player_id === actor.id &&
        existing.amount === signed
      ) {
        return;
      }
      throw new AppError("Transaction id is already in use", 409, "IDEMPOTENCY_CONFLICT");
    }
    const accounts = await tx<Array<{ id: string; owner_type: string; balance: string }>>`
      SELECT id, owner_type, balance_minor_units::text AS balance FROM currency_accounts
      WHERE currency_code = ${tradeConfig.currency.code}
        AND ((owner_type = 'crew' AND owner_id = ${actor.crew.id})
          OR (owner_type = 'player' AND owner_id = ${actor.id}))`;
    const treasury = accounts.find((account) => account.owner_type === "crew");
    const wallet = accounts.find((account) => account.owner_type === "player");
    if (!treasury || !wallet) throw new Error("Money accounts are missing");
    const key = "crew-treasury:" + id;
    if (direction === 1) {
      const owner = { type: "player", id: actor.id } as const;
      await this.money.transferWithin(tx, wallet.id, treasury.id, owner, amount, key);
    } else {
      assertRight(actor, "treasury_withdraw");
      // An empty treasury is reported by the transfer itself.
      const allowed = await this.withdrawable(tx, actor, amount);
      if (!actor.leader && BigInt(allowed) < BigInt(amount)) {
        throw new AppError("This exceeds your daily limit", 403, "WITHDRAWAL_LIMIT");
      }
      const owner = { type: "crew", id: actor.crew.id } as const;
      await this.money.transferWithin(tx, treasury.id, wallet.id, owner, amount, key);
    }
    await tx`INSERT INTO crew_transactions (id, crew_id, player_id, amount_minor_units, created_at)
      VALUES (${id}::uuid, ${actor.crew.id}::uuid, ${actor.id}::uuid, ${signed},
        ${this.now().toISOString()})`;
  }

  private async moveGoods(
    playerId: string,
    input: CrewGoodsInput,
    direction: "in" | "out",
  ): Promise<void> {
    await this.act(playerId, async (tx, actor) => {
      assertRight(actor, "storage_goods");
      const [own] = await tx<
        Array<{ paused: boolean }>
      >`SELECT EXISTS (SELECT 1 FROM ship_trips trip
          WHERE container.owner_type = 'ship' AND trip.ship_id = container.owner_id
            AND trip.status = 'paused') AS paused
        FROM inventory_containers container
        WHERE container.id = ${input.containerId}::uuid AND owner_type IN ('player', 'ship')`;
      if (!own) throw new AppError("Inventory not found", 404, "INVENTORY_NOT_FOUND");
      // Nobody saves the cargo from pirates in the middle of a fight.
      if (own.paused) throw new AppError("This ship is in a fight", 409, "SHIP_BUSY");
      const storageId = await this.storageId(tx, actor.crew.id);
      const player = { type: "player", id: playerId } as const;
      const crew = { type: "crew", id: actor.crew.id } as const;
      await this.inventory.transferWithin(tx, {
        sourceId: direction === "in" ? input.containerId : storageId,
        targetId: direction === "in" ? storageId : input.containerId,
        actor: player,
        sourceActor: direction === "in" ? player : crew,
        targetActor: direction === "in" ? crew : player,
        stackId: input.stackId,
        quantity: input.quantity,
        idempotencyKey: `crew-goods:${playerId}:${input.id}`,
      });
    });
  }

  private async depotUnits(tx: TransactionSql, crewId: string): Promise<number> {
    return (await facilityLevel(tx, crewId, "depot")) * developmentConfig.depotUnits;
  }

  private async storageId(tx: TransactionSql, crewId: string): Promise<string> {
    const [container] = await tx<Array<{ id: string }>>`SELECT id FROM inventory_containers
      WHERE owner_type = 'crew' AND owner_id = ${crewId}`;
    if (!container) throw new Error("The crew has no storage");
    return container.id;
  }

  private async members(tx: TransactionSql, crewId: string): Promise<MemberRow[]> {
    return tx<MemberRow[]>`SELECT member.player_id, account.player_name,
        account.status AS account_status, member.rank_id,
        member.status_text, member.joined_at,
        ARRAY(SELECT role.role_id::text FROM crew_member_roles role
          WHERE role.player_id = member.player_id) AS role_ids
      FROM crew_members member JOIN accounts account ON account.id = member.player_id
      JOIN crew_positions rank ON rank.id = member.rank_id
      WHERE member.crew_id = ${crewId}::uuid
      ORDER BY rank.sort_order, member.joined_at, member.player_id`;
  }

  private async positions(tx: TransactionSql, crewId: string): Promise<PositionRow[]> {
    return tx<PositionRow[]>`SELECT id, kind, name, sort_order, rights, share,
        daily_limit_minor_units::text AS daily_limit,
        research_limit_minor_units::text AS research_limit
      FROM crew_positions WHERE crew_id = ${crewId}::uuid ORDER BY sort_order, id`;
  }

  private async playerName(tx: TransactionSql, playerId: string, active = true): Promise<string> {
    const [account] = await tx<Array<{ player_name: string }>>`SELECT player_name FROM accounts
      WHERE id = ${playerId}::uuid AND (status = 'active' OR ${!active})`;
    if (!account) throw new AppError("Player not found", 404, "PLAYER_NOT_FOUND");
    return account.player_name;
  }

  async log(
    tx: TransactionSql,
    crewId: string,
    kind: "decision" | "action",
    type: string,
    actorName: string,
    subject = "",
  ): Promise<void> {
    await tx`INSERT INTO crew_log (crew_id, kind, event_type, actor_name, subject, occurred_at)
      VALUES (${crewId}::uuid, ${kind}, ${type}, ${actorName}, ${subject},
        ${this.now().toISOString()})`;
  }

  private async notify(
    tx: TransactionSql,
    type: "crew.invited" | "crew.joined" | "crew.excluded" | "crew.leader" | "crew.dissolved",
    playerId: string,
    name: string,
  ): Promise<void> {
    await tx`INSERT INTO world_events
      (aggregate_type, aggregate_id, event_type, payload, idempotency_key, occurred_at)
      VALUES ('player', ${playerId}, ${type}, jsonb_build_object('crewName', ${name}::text),
        ${type + ":" + randomUUID()}, ${this.now().toISOString()})`;
  }

  private past(ms: number): string {
    return new Date(this.now().getTime() - ms).toISOString();
  }
}

const capacityUnits = (storage: { readonly capacityWeightGrams: number }) =>
  Math.round(storage.capacityWeightGrams / storageConfig.cargoUnitWeightGrams);

/** Space from projects neither makes extensions more expensive nor counts against the limit. */
function nextExtension(units: number, depotUnits: number) {
  const { startUnits, stepUnits, maxUnits, stepCostMinorUnits } = crewConfig.storage;
  const own = units - depotUnits;
  if (own >= maxUnits) return null;
  const step = Math.max(0, Math.floor((own - startUnits) / stepUnits)) + 1;
  return {
    units: Math.min(maxUnits, own + stepUnits) + depotUnits,
    costMinorUnits: String(step * stepCostMinorUnits),
  };
}

/** Of all ranks and roles that include the right, the most generous limit counts. */
const highest = (
  held: readonly PositionRow[],
  right: CrewRight,
  limit: "daily_limit" | "research_limit",
): bigint =>
  held
    .filter((entry) => entry.rights.includes(right))
    .reduce((max, entry) => (BigInt(entry[limit]) > max ? BigInt(entry[limit]) : max), 0n);

/** Divides by weight. What cannot be divided goes to the leader, so nothing is lost. */
export function shareOut(
  total: bigint,
  members: ReadonlyArray<{ readonly id: string; readonly share: number }>,
  leaderId: string,
): Map<string, bigint> {
  const weights = members.reduce((sum, member) => sum + BigInt(member.share), 0n);
  const amounts = new Map(
    members.map((member) => [
      member.id,
      weights === 0n ? 0n : (total * BigInt(member.share)) / weights,
    ]),
  );
  const paid = [...amounts.values()].reduce((sum, amount) => sum + amount, 0n);
  amounts.set(leaderId, (amounts.get(leaderId) ?? 0n) + total - paid);
  return amounts;
}

function assertCovers(actor: CrewActor, position: PositionRow): void {
  if (actor.leader) return;
  const limit = position.rights.includes("treasury_withdraw") ? BigInt(position.daily_limit) : 0n;
  if (
    position.rights.some((right) => !actor.permanentRights.has(right)) ||
    limit > actor.dailyLimit ||
    (position.rights.includes("research") && BigInt(position.research_limit) > actor.researchLimit)
  ) {
    throw forbidden();
  }
}

function assertRight(actor: CrewActor, right: CrewRight): void {
  if (!actor.rights.has(right)) throw forbidden();
}

function assertLeader(actor: CrewActor): void {
  if (!actor.leader) throw forbidden();
}

function assertEmblem(emblem: string): void {
  if (!(crewConfig.emblems as readonly string[]).includes(emblem)) {
    throw new AppError("Unknown emblem", 400, "VALIDATION_FAILED");
  }
}

function crewName(value: string): string {
  return text(value.replace(/\s+/g, " "), "name", 3, 32);
}

function text(value: string, name: string, min: number, max: number): string {
  const result = value.trim();
  if (result.length < min || result.length > max) {
    throw new AppError(`Invalid ${name}`, 400, "VALIDATION_FAILED");
  }
  return result;
}

async function uniqueName<T>(operation: Promise<T>): Promise<T> {
  try {
    return await operation;
  } catch (error) {
    if ((error as { constraint_name?: string }).constraint_name === "crews_name_lower_uq") {
      throw new AppError("This crew name is already taken", 409, "CREW_NAME_TAKEN");
    }
    throw error;
  }
}

const forbidden = () => new AppError("Your crew rights do not allow this", 403, "CREW_FORBIDDEN");
const notMember = () => new AppError("You are not in a crew", 409, "NOT_IN_CREW");
const memberNotFound = () => new AppError("Crew member not found", 404, "MEMBER_NOT_FOUND");
const alreadyInCrew = () =>
  new AppError("This player already belongs to a crew", 409, "ALREADY_IN_CREW");
