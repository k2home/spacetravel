import type { Deed } from "../social/achievements.js";
import type { BaseModuleKind } from "../bases/rules.js";
import type { IncidentKind } from "../factions/politics.js";
import type { MiningFinishReason } from "../resources/mining.js";
import type { PersonalTechnologyId } from "../research/network.js";
import type { Sql, TransactionSql } from "postgres";
import { systemName } from "./names.js";
import { AppError } from "../errors.js";
import { bodiesOf, surfaceOf } from "./moons.js";
import type { PlanetSurface } from "./surface.js";
import { planetTrait, type PlanetTrait } from "./traits.js";
import {
  CURRENT_GENERATOR_VERSION,
  generateSector,
  type SectorCoordinates,
  type GeneratedSector,
  type StarSystem,
} from "./generator.js";
export interface SystemDiscovery {
  readonly systemId: string;
  readonly sectorId: string;
  readonly discovererId: string;
  readonly discoveredAt: string;
  readonly firstDiscoverer: boolean;
  readonly alreadyDiscovered: boolean;
}
export interface PublicSystemDiscovery {
  readonly systemId: string;
  readonly discoveredAt: string;
  readonly discovererName: string | null;
  readonly firstDiscoverer: boolean;
}
/** Requests and messages belong to a player and not to a place. */
export interface SocialNotificationView {
  readonly id: number;
  readonly occurredAt: string;
  readonly read: boolean;
  readonly type:
    | "friend.requested"
    | "friend.accepted"
    | "message.received"
    | "trade.proposed"
    | "trade.accepted"
    | "trade.declined";
  readonly playerId: string;
  readonly playerName: string;
}
interface NotificationBase {
  readonly id: number;
  readonly systemId: string;
  readonly systemName: string;
  readonly sector: SectorCoordinates;
  readonly occurredAt: string;
  readonly read: boolean;
}
export type ProgressNotificationView = {
  readonly id: number;
  readonly occurredAt: string;
  readonly read: boolean;
} & (
  | {
      readonly type: "research.finished";
      readonly technology: PersonalTechnologyId;
      readonly level: number;
    }
  | { readonly type: "blueprint.found"; readonly itemName: string }
  | { readonly type: "feedback.answered" }
  | { readonly type: "achievement.reached"; readonly achievement: Deed; readonly tier: number }
);
export interface CrewNotificationView {
  readonly id: number;
  readonly occurredAt: string;
  readonly read: boolean;
  readonly type:
    "crew.invited" | "crew.joined" | "crew.excluded" | "crew.leader" | "crew.dissolved";
  readonly crewName: string;
}
export interface PlanningNotificationView {
  readonly id: number;
  readonly occurredAt: string;
  readonly read: boolean;
  readonly type:
    | "crew.task.offered"
    | "crew.task.due"
    | "crew.event"
    | "crew.poll"
    | "crew.deputy"
    | "crew.ship"
    | "crew.research"
    | "crew.project"
    | "crew.project.task"
    | "crew.staff.resting"
    | "crew.finance"
    | "crew.route"
    | "crew.operation.planned"
    | "crew.operation.started"
    | "crew.operation.finished"
    | "crew.expense";
  readonly crewName: string;
  readonly subject: string;
}
/** What other players did at one of the player's shops. */
interface MarketNotificationView extends Omit<
  NotificationBase,
  "systemId" | "systemName" | "sector"
> {
  readonly type:
    | "market.sold"
    | "market.delivered"
    | "contract.accepted"
    | "contract.delivered"
    | "contract.returned"
    | "contract.lost";
  readonly stationName: string;
  readonly itemName: string;
  readonly quantity: number;
}
export type NotificationView =
  | MarketNotificationView
  | SocialNotificationView
  | CrewNotificationView
  | ProgressNotificationView
  | PlanningNotificationView
  | WorldNotificationView;
type WorldNotificationView = NotificationBase &
  (
    | {
        readonly type: "system.discovered";
        readonly regionName: string;
        readonly discovererName: string | null;
        readonly firstDiscoverer: boolean;
      }
    | {
        readonly type:
          | "place.taken"
          | "trip.completed"
          | "trip.halted"
          | "trip.decision"
          | "encounter.started"
          | "ship.lost";
        readonly shipName: string;
      }
    | { readonly type: "cargo.secured" }
    | {
        readonly type: "fleet.halted" | "fleet.deviation";
        readonly shipName: string;
        readonly fleetName: string;
      }
    | {
        readonly type: "order.finished" | "order.paused";
        readonly shipName: string;
        readonly reason: string;
      }
    | {
        readonly type: "mining.finished";
        readonly shipName: string;
        readonly resourceName: string;
        readonly minedUnits: number;
        readonly reason: Exclude<MiningFinishReason, "stopped">;
      }
    | {
        readonly type: "crafting.finished";
        readonly shipName: string;
        readonly itemName: string;
        readonly quantity: number;
        /** Units of better quality than usual. */
        readonly refined: number;
      }
    | {
        readonly type: "incident.finished";
        readonly kind: IncidentKind;
        /** The goal was reached, or the supported side has won. */
        readonly won: boolean;
        readonly bonusMinorUnits: string;
      }
    | {
        readonly type: "claim.completed" | "claim.failed";
        readonly orbit: number;
        /** Number of the moon if the claim is for one. */
        readonly moon?: number;
      }
    | {
        readonly type: "base.alarm" | "base.raid.announced" | "base.raid.won" | "base.raid.lost";
        readonly baseName: string;
      }
    | {
        readonly type: "construction.finished";
        readonly baseName: string;
        readonly module: BaseModuleKind;
      }
    | {
        readonly type: "production.finished";
        readonly baseName: string;
        readonly itemName: string;
        readonly quantity: number;
      }
  );

/**
 * Events that need no reaction. They appear in the event overview, but do not notify anybody. Most
 * of them are actions of a crew that are in its log as well.
 */
const quietEvents = [
  "system.discovered",
  "crafting.finished",
  "production.finished",
  "crew.research",
  "crew.project",
  "crew.operation.started",
  "crew.operation.finished",
  "friend.accepted",
] as const;
const important = `e.event_type NOT IN (${quietEvents.map((type) => `'${type}'`).join(",")})`;
/** Everything important that has happened while the player was away is delivered at once. */
const largestBacklog = 500;

/** Discoveries are public. Events of the aggregate "player" belong to one account only. */
const visibleEvents = (accountParameter: string) =>
  "((e.aggregate_type='system' AND e.event_type='system.discovered') OR (e.aggregate_type='player' AND e.aggregate_id=" +
  accountParameter +
  "))";

/** Sectors never change, only the names of systems do. */
const sectorCacheSize = 128;

export class GalaxyWorldService {
  constructor(
    private readonly sql: Sql,
    readonly rootSeed: string,
  ) {}
  /** Names that players gave to systems, by system. The naming service keeps them up to date. */
  private readonly given = new Map<string, string>();
  private readonly sectors = new Map<string, GeneratedSector>();

  giveNames(names: Iterable<readonly [systemId: string, name: string]>): void {
    for (const [systemId, name] of names) this.given.set(systemId, name);
    this.sectors.clear();
  }

  previewSector(c: SectorCoordinates, version = CURRENT_GENERATOR_VERSION): GeneratedSector {
    const key = [version, c.x, c.y, c.z].join("/");
    const known = this.sectors.get(key);
    if (known) return known;
    const generated = generateSector(this.rootSeed, c, version);
    const sector = {
      ...generated,
      systems: generated.systems.map((system, index) => ({
        ...system,
        name: this.given.get(system.id) ?? systemName(c, index, system.npcPresence),
      })),
    };
    if (this.sectors.size >= sectorCacheSize) {
      this.sectors.delete(this.sectors.keys().next().value!);
    }
    this.sectors.set(key, sector);
    return sector;
  }
  getSystem(c: SectorCoordinates, systemId: string): GeneratedSector["systems"][number] {
    if (!/^sys_[a-f0-9]{32}$/.test(systemId)) {
      throw new AppError("Invalid system identity", 400, "VALIDATION_FAILED");
    }
    const system = this.previewSector(c).systems.find((entry) => entry.id === systemId);
    if (!system) throw new AppError("System not found in sector", 404, "NOT_FOUND");
    return system;
  }

  getPlanetSurface(
    coordinates: SectorCoordinates,
    systemId: string,
    planetId: string,
  ): PlanetSurface & {
    readonly systemName: string;
    readonly orbitalIndex: number;
    readonly moonIndex: number | null;
    readonly trait: PlanetTrait | null;
  } {
    const system = this.getSystem(coordinates, systemId);
    const planet = bodiesOf(system).find((entry) => entry.id === planetId);
    if (!planet) throw new AppError("Planet not found in system", 404, "NOT_FOUND");
    const { orbitalIndex, moonIndex } = planet;
    return {
      ...surfaceOf(planet),
      systemName: system.name,
      orbitalIndex,
      moonIndex,
      trait: planetTrait(planet),
    };
  }

  async getPublicDiscovery(systemId: string): Promise<PublicSystemDiscovery | null> {
    if (!/^sys_[a-f0-9]{32}$/.test(systemId))
      throw new AppError("Invalid system identity", 400, "VALIDATION_FAILED");
    const rows = await this.sql.unsafe(
      "SELECT d.system_id,d.discovered_at,d.first_discoverer,a.player_name FROM system_discoveries d LEFT JOIN accounts a ON a.id::text=d.discoverer_id WHERE d.system_id=$1",
      [systemId],
    );
    const row = rows[0] as
      | {
          system_id: string;
          discovered_at: Date | string;
          first_discoverer: boolean;
          player_name: string | null;
        }
      | undefined;
    if (!row) return null;
    return {
      systemId: row.system_id,
      discoveredAt: new Date(row.discovered_at).toISOString(),
      discovererName: row.player_name,
      firstDiscoverer: row.first_discoverer,
    };
  }
  async getNotificationFeed(
    accountId: string,
    limit: number,
    onlyImportant = false,
  ): Promise<{
    notifications: NotificationView[];
    unreadCount: number;
    latestEventId: number;
  }> {
    if (!accountId.trim() || accountId.length > 128) {
      throw new AppError("Invalid account identity", 400, "VALIDATION_FAILED");
    }
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
      throw new AppError("Invalid notification page size", 400, "VALIDATION_FAILED");
    }
    const [state] = await this.sql.unsafe(
      "SELECT last_seen_event_id FROM account_notification_state WHERE account_id=$1::uuid",
      [accountId],
    );
    const lastSeenEventId = Number(state?.last_seen_event_id ?? 0);
    const [summary] = await this.sql.unsafe(
      "SELECT COALESCE(MAX(e.id),0) AS latest_event_id,COUNT(*) FILTER (WHERE e.id>$1 AND " +
        important +
        ") AS unread_count FROM world_events e WHERE " +
        visibleEvents("$2"),
      [lastSeenEventId, accountId],
    );
    const rows = await this.sql.unsafe(
      "SELECT e.id,e.aggregate_id,e.event_type,e.payload,e.occurred_at,e.payload->>'firstDiscoverer' AS first_discoverer,a.player_name,ws.state->>'name' AS system_name,sec.state->>'galacticRegion' AS region_name,ws.sector_x,ws.sector_y,ws.sector_z,(e.id<=$2) AS is_read FROM world_events e LEFT JOIN world_systems ws ON ws.system_id=e.aggregate_id LEFT JOIN world_sectors sec ON sec.x=ws.sector_x AND sec.y=ws.sector_y AND sec.z=ws.sector_z LEFT JOIN accounts a ON a.id::text=e.payload->>'discovererId' WHERE " +
        visibleEvents("$3") +
        (onlyImportant ? " AND " + important : "") +
        " AND (e.aggregate_type='player' OR sec.x IS NOT NULL) ORDER BY e.occurred_at DESC,e.id DESC LIMIT $1",
      [
        onlyImportant && limit > 1
          ? Math.max(limit, Math.min(largestBacklog, Number(summary?.unread_count ?? 0)))
          : limit,
        lastSeenEventId,
        accountId,
      ],
    );
    return {
      notifications: rows.map((row) => toNotification(row)),
      unreadCount: Number(summary?.unread_count ?? 0),
      latestEventId: Number(summary?.latest_event_id ?? 0),
    };
  }

  async markNotificationsRead(accountId: string, throughEventId: number): Promise<number> {
    if (
      !accountId.trim() ||
      accountId.length > 128 ||
      !Number.isSafeInteger(throughEventId) ||
      throughEventId < 0
    ) {
      throw new AppError("Invalid notification read position", 400, "VALIDATION_FAILED");
    }
    const [latest] = await this.sql.unsafe(
      "SELECT COALESCE(MAX(e.id),0) AS latest_event_id FROM world_events e WHERE " +
        visibleEvents("$1"),
      [accountId],
    );
    const safeEventId = Math.min(throughEventId, Number(latest?.latest_event_id ?? 0));
    await this.sql.unsafe(
      "INSERT INTO account_notification_state(account_id,last_seen_event_id,updated_at) VALUES($1::uuid,$2,now()) ON CONFLICT(account_id) DO UPDATE SET last_seen_event_id=GREATEST(account_notification_state.last_seen_event_id,EXCLUDED.last_seen_event_id),updated_at=now()",
      [accountId, safeEventId],
    );
    const [summary] = await this.sql.unsafe(
      "SELECT COUNT(*) AS unread_count FROM world_events e WHERE " +
        visibleEvents("$2") +
        " AND e.id>(SELECT last_seen_event_id FROM account_notification_state WHERE account_id=$1::uuid)",
      [accountId, accountId],
    );
    return Number(summary?.unread_count ?? 0);
  }

  async getRecentDiscoveries(limit: number): Promise<
    Array<{
      id: number;
      systemId: string;
      systemName: string;
      sector: SectorCoordinates;
      occurredAt: string;
      discovererName: string | null;
      firstDiscoverer: boolean;
    }>
  > {
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
      throw new AppError("Invalid event page size", 400, "VALIDATION_FAILED");
    }
    const rows = await this.sql.unsafe(
      "SELECT e.id,e.aggregate_id,e.occurred_at,e.payload->>'firstDiscoverer' AS first_discoverer,e.payload->>'discovererId' AS discoverer_id,ws.state->>'name' AS system_name,ws.sector_x,ws.sector_y,ws.sector_z,a.player_name FROM world_events e JOIN world_systems ws ON ws.system_id=e.aggregate_id LEFT JOIN accounts a ON a.id::text=e.payload->>'discovererId' WHERE e.aggregate_type='system' AND e.event_type='system.discovered' ORDER BY e.occurred_at DESC,e.id DESC LIMIT $1",
      [limit],
    );
    return rows.map((row) => ({
      id: Number(row.id),
      systemId: String(row.aggregate_id),
      systemName: String(row.system_name ?? row.aggregate_id),
      sector: {
        x: Number(row.sector_x),
        y: Number(row.sector_y),
        z: Number(row.sector_z),
      },
      occurredAt: new Date(row.occurred_at as Date | string).toISOString(),
      discovererName: row.player_name === null ? null : String(row.player_name),
      firstDiscoverer: String(row.first_discoverer) === "true",
    }));
  }

  async getPublicDiscoveries(systemIds: readonly string[]): Promise<PublicSystemDiscovery[]> {
    if (
      systemIds.length > 96 ||
      systemIds.some((systemId) => !/^sys_[a-f0-9]{32}$/.test(systemId))
    ) {
      throw new AppError("Invalid system identities", 400, "VALIDATION_FAILED");
    }
    if (systemIds.length === 0) return [];
    const rows = await this.sql.unsafe(
      "SELECT d.system_id,d.discovered_at,d.first_discoverer,a.player_name FROM system_discoveries d LEFT JOIN accounts a ON a.id::text=d.discoverer_id WHERE d.system_id = ANY($1::text[])",
      [[...new Set(systemIds)]],
    );
    return rows.map((row) => ({
      systemId: String(row.system_id),
      discoveredAt: new Date(row.discovered_at as Date | string).toISOString(),
      discovererName: row.player_name === null ? null : String(row.player_name),
      firstDiscoverer: Boolean(row.first_discoverer),
    }));
  }
  async getPlayerDiscoveries(discovererId: string): Promise<PublicSystemDiscovery[]> {
    if (!discovererId.trim() || discovererId.length > 128) {
      throw new AppError("Invalid discoverer identity", 400, "VALIDATION_FAILED");
    }
    const rows = await this.sql.unsafe(
      "SELECT d.system_id,d.discovered_at,d.first_discoverer,a.player_name FROM system_discoveries d LEFT JOIN accounts a ON a.id::text=d.discoverer_id WHERE d.discoverer_id=$1 ORDER BY d.discovered_at DESC,d.system_id",
      [discovererId],
    );
    return rows.map((row) => ({
      systemId: String(row.system_id),
      discoveredAt: new Date(row.discovered_at as Date | string).toISOString(),
      discovererName: row.player_name === null ? null : String(row.player_name),
      firstDiscoverer: Boolean(row.first_discoverer),
    }));
  }
  /** Inhabited systems are on every map, others only after somebody has discovered them. */
  async isCharted(system: Pick<StarSystem, "id" | "npcPresence">): Promise<boolean> {
    return (await this.chartedSystems([system])).has(system.id);
  }

  async chartedSystems(
    systems: ReadonlyArray<Pick<StarSystem, "id" | "npcPresence">>,
  ): Promise<ReadonlySet<string>> {
    const inhabited = systems.filter((system) => system.npcPresence).map((system) => system.id);
    const remote = systems.filter((system) => !system.npcPresence).map((system) => system.id);
    if (remote.length === 0) return new Set(inhabited);
    const rows = await this.sql<Array<{ system_id: string }>>`SELECT system_id
      FROM system_discoveries WHERE system_id = ANY(${remote}::text[])`;
    return new Set([...inhabited, ...rows.map((row) => row.system_id)]);
  }

  /** Persists a generated system without marking it as discovered by anyone. */
  async materializeSystem(c: SectorCoordinates, systemId: string): Promise<void> {
    const system = this.getSystem(c, systemId);
    await this.sql.begin((tx) =>
      this.persistSystem(tx, this.previewSector(c), system, new Date().toISOString()),
    );
  }
  private async persistSystem(
    tx: TransactionSql,
    sector: GeneratedSector,
    system: GeneratedSector["systems"][number],
    now: string,
  ): Promise<void> {
    const c = sector.coordinates;
    await tx.unsafe(
      "INSERT INTO world_sectors(x,y,z,seed,generator_version,state,generated_at) VALUES($1,$2,$3,$4,$5,$6::jsonb,$7) ON CONFLICT(x,y,z) DO NOTHING",
      [
        c.x,
        c.y,
        c.z,
        sector.seed,
        sector.generatorVersion,
        JSON.stringify({
          id: sector.id,
          galacticRegion: sector.galacticRegion,
          systemCount: sector.systems.length,
        }),
        now,
      ],
    );
    const rows = await tx.unsafe(
      "SELECT seed,generator_version FROM world_sectors WHERE x=$1 AND y=$2 AND z=$3 FOR SHARE",
      [c.x, c.y, c.z],
    );
    const stored = rows[0] as { seed: string; generator_version: number } | undefined;
    if (
      !stored ||
      stored.seed !== sector.seed ||
      Number(stored.generator_version) !== sector.generatorVersion
    )
      throw new AppError(
        "Sector already exists with a different seed or generator version",
        409,
        "WORLD_SEED_CONFLICT",
      );
    await tx.unsafe(
      "INSERT INTO world_systems(system_id,sector_x,sector_y,sector_z,seed,generator_version,state,materialized_at) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8) ON CONFLICT(system_id) DO NOTHING",
      [system.id, c.x, c.y, c.z, system.seed, system.generatorVersion, JSON.stringify(system), now],
    );
    const sr = await tx.unsafe(
      "SELECT seed,generator_version FROM world_systems WHERE system_id=$1 FOR SHARE",
      [system.id],
    );
    const ss = sr[0] as { seed: string; generator_version: number } | undefined;
    if (!ss || ss.seed !== system.seed || Number(ss.generator_version) !== system.generatorVersion)
      throw new AppError(
        "System identity conflicts with persisted world data",
        409,
        "WORLD_IDENTITY_CONFLICT",
      );
  }
  async discoverSystem(
    c: SectorCoordinates,
    systemId: string,
    discovererId: string,
  ): Promise<SystemDiscovery> {
    if (!discovererId.trim() || discovererId.length > 128)
      throw new AppError("Invalid discoverer identity", 400, "VALIDATION_FAILED");
    const existing = await this.sql.unsafe(
      "SELECT seed,generator_version FROM world_sectors WHERE x=$1 AND y=$2 AND z=$3",
      [c.x, c.y, c.z],
    );
    const persisted = existing[0] as { seed: string; generator_version: number } | undefined;
    const version = persisted ? Number(persisted.generator_version) : CURRENT_GENERATOR_VERSION;
    const sector = this.previewSector(c, version);
    if (persisted && persisted.seed !== sector.seed)
      throw new AppError(
        "Persisted sector seed does not match configured galaxy seed",
        409,
        "WORLD_SEED_CONFLICT",
      );
    const system = sector.systems.find((s) => s.id === systemId);
    if (!system)
      throw new AppError(
        "System does not belong to the requested sector",
        404,
        "WORLD_SYSTEM_NOT_FOUND",
      );
    return this.sql.begin(async (tx) => {
      const now = new Date().toISOString();
      await this.persistSystem(tx, sector, system, now);
      const inserted = await tx.unsafe(
        "INSERT INTO system_discoveries(system_id,sector_x,sector_y,sector_z,discoverer_id,discovered_at,first_discoverer) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(system_id) DO NOTHING RETURNING system_id",
        [system.id, c.x, c.y, c.z, discovererId, now, !system.npcPresence],
      );
      if (inserted.length === 1)
        await tx.unsafe(
          "INSERT INTO world_events(aggregate_type,aggregate_id,event_type,payload,idempotency_key,occurred_at) VALUES('system',$1,'system.discovered',$2::jsonb,$3,$4) ON CONFLICT(idempotency_key) DO NOTHING",
          [
            system.id,
            JSON.stringify({ discovererId, firstDiscoverer: !system.npcPresence }),
            "system-discovered:" + system.id,
            now,
          ],
        );
      const dr = await tx.unsafe(
        "SELECT system_id,discoverer_id,discovered_at,first_discoverer FROM system_discoveries WHERE system_id=$1",
        [system.id],
      );
      const d = dr[0] as
        | {
            system_id: string;
            discoverer_id: string;
            discovered_at: Date | string;
            first_discoverer: boolean;
          }
        | undefined;
      if (!d) throw new Error("Discovery record was not persisted");
      return {
        systemId: d.system_id,
        sectorId: sector.id,
        discovererId: d.discoverer_id,
        discoveredAt: new Date(d.discovered_at).toISOString(),
        firstDiscoverer: d.first_discoverer,
        alreadyDiscovered: inserted.length === 0,
      };
    });
  }
}

function toNotification(row: Record<string, unknown>): NotificationView {
  const base = {
    id: Number(row.id),
    occurredAt: new Date(row.occurred_at as Date | string).toISOString(),
    read: Boolean(row.is_read),
  };
  if (
    row.event_type === "friend.requested" ||
    row.event_type === "friend.accepted" ||
    row.event_type === "message.received" ||
    row.event_type === "trade.proposed" ||
    row.event_type === "trade.accepted" ||
    row.event_type === "trade.declined"
  ) {
    // Written by SocialService and DirectTradeService.
    const { playerId, playerName } = row.payload as { playerId: string; playerName: string };
    return { ...base, type: row.event_type, playerId, playerName };
  }
  if (row.event_type === "research.finished") {
    // Written by ResearchService.
    const { technology, level } = row.payload as {
      technology: PersonalTechnologyId;
      level: number;
    };
    return { ...base, type: row.event_type, technology, level };
  }
  if (row.event_type === "achievement.reached") {
    // Written by AchievementService.
    const { achievement, tier } = row.payload as { achievement: Deed; tier: number };
    return { ...base, type: row.event_type, achievement, tier };
  }
  if (row.event_type === "feedback.answered") {
    // Written by FeedbackService.
    return { ...base, type: row.event_type };
  }
  if (row.event_type === "blueprint.found") {
    // Written by MissionService.
    const { itemName } = row.payload as { itemName: string };
    return { ...base, type: row.event_type, itemName };
  }
  if (
    row.event_type === "market.sold" ||
    row.event_type === "market.delivered" ||
    row.event_type === "contract.accepted" ||
    row.event_type === "contract.delivered" ||
    row.event_type === "contract.returned" ||
    row.event_type === "contract.lost"
  ) {
    // Written by MarketService and TransportContractService.
    const { stationName, itemName, quantity } = row.payload as {
      stationName: string;
      itemName: string;
      quantity: number;
    };
    return { ...base, type: row.event_type, stationName, itemName, quantity };
  }
  if (
    row.event_type === "crew.task.offered" ||
    row.event_type === "crew.task.due" ||
    row.event_type === "crew.event" ||
    row.event_type === "crew.poll" ||
    row.event_type === "crew.deputy" ||
    row.event_type === "crew.ship" ||
    row.event_type === "crew.research" ||
    row.event_type === "crew.project" ||
    row.event_type === "crew.project.task" ||
    row.event_type === "crew.staff.resting" ||
    row.event_type === "crew.finance" ||
    row.event_type === "crew.route" ||
    row.event_type === "crew.operation.planned" ||
    row.event_type === "crew.operation.started" ||
    row.event_type === "crew.operation.finished" ||
    row.event_type === "crew.expense"
  ) {
    // Written by CrewPlanningService, notifyPilot and notifyCrew.
    const { crewName, subject } = row.payload as { crewName: string; subject: string };
    return { ...base, type: row.event_type, crewName, subject };
  }
  if (
    row.event_type === "crew.invited" ||
    row.event_type === "crew.joined" ||
    row.event_type === "crew.excluded" ||
    row.event_type === "crew.leader" ||
    row.event_type === "crew.dissolved"
  ) {
    // Written by CrewService.
    const { crewName } = row.payload as { crewName: string };
    return { ...base, type: row.event_type, crewName };
  }
  if (row.event_type === "incident.finished") {
    // Written by IncidentService.
    const payload = row.payload as {
      systemId: string;
      systemName: string;
      sector: SectorCoordinates;
      kind: IncidentKind;
      won: boolean;
      bonusMinorUnits: string;
    };
    const { systemId, systemName, sector, kind, won, bonusMinorUnits } = payload;
    const place = { ...base, systemId, systemName, sector };
    return { ...place, type: row.event_type, kind, won, bonusMinorUnits };
  }
  if (row.event_type === "production.finished") {
    // Written by BaseService.
    const payload = row.payload as {
      systemId: string;
      systemName: string;
      sector: SectorCoordinates;
      baseName: string;
      itemName: string;
      quantity: number;
    };
    const { systemId, systemName, sector, baseName, itemName, quantity } = payload;
    const place = { ...base, systemId, systemName, sector };
    return { ...place, type: row.event_type, baseName, itemName, quantity };
  }
  if (
    row.event_type === "base.alarm" ||
    row.event_type === "base.raid.announced" ||
    row.event_type === "base.raid.won" ||
    row.event_type === "base.raid.lost"
  ) {
    // Written by RaidService.
    const { systemId, systemName, sector, baseName } = row.payload as {
      systemId: string;
      systemName: string;
      sector: SectorCoordinates;
      baseName: string;
    };
    return { ...base, systemId, systemName, sector, type: row.event_type, baseName };
  }
  if (
    row.event_type === "claim.completed" ||
    row.event_type === "claim.failed" ||
    row.event_type === "construction.finished"
  ) {
    // Written by BaseService.
    const { systemId, systemName, sector, orbit, moon, baseName, module } = row.payload as {
      systemId: string;
      systemName: string;
      sector: SectorCoordinates;
      orbit: number;
      moon?: number;
      baseName: string;
      module: BaseModuleKind;
    };
    const place = { ...base, systemId, systemName, sector };
    return row.event_type === "construction.finished"
      ? { ...place, type: row.event_type, baseName, module }
      : { ...place, type: row.event_type, orbit, ...(moon ? { moon } : {}) };
  }
  if (row.event_type === "cargo.secured") {
    // Written by SalvageService.
    const { systemId, systemName, sector } = row.payload as {
      systemId: string;
      systemName: string;
      sector: SectorCoordinates;
    };
    return { ...base, type: row.event_type, systemId, systemName, sector };
  }
  if (
    row.event_type === "encounter.started" ||
    row.event_type === "ship.lost" ||
    row.event_type === "order.finished" ||
    row.event_type === "order.paused" ||
    row.event_type === "trip.completed" ||
    row.event_type === "trip.halted" ||
    row.event_type === "place.taken" ||
    row.event_type === "trip.decision" ||
    row.event_type === "fleet.halted" ||
    row.event_type === "fleet.deviation" ||
    row.event_type === "mining.finished" ||
    row.event_type === "crafting.finished"
  ) {
    // Written by TravelService, CombatService, MiningService and CraftingService.
    const payload = row.payload as {
      systemId: string;
      systemName: string;
      sector: SectorCoordinates;
      shipName: string | null;
      fleetName?: string;
      resourceName: string;
      minedUnits: number;
      reason: string;
      itemName: string;
      quantity: number;
      refined?: number;
    };
    const { systemId, systemName, sector } = payload;
    const personal = { ...base, systemId, systemName, sector, shipName: payload.shipName ?? "" };
    if (row.event_type === "fleet.halted" || row.event_type === "fleet.deviation") {
      return { ...personal, type: row.event_type, fleetName: payload.fleetName ?? "" };
    }
    if (
      row.event_type === "trip.completed" ||
      row.event_type === "trip.halted" ||
      row.event_type === "place.taken" ||
      row.event_type === "trip.decision" ||
      row.event_type === "ship.lost" ||
      row.event_type === "encounter.started"
    ) {
      return { ...personal, type: row.event_type };
    }
    if (row.event_type === "order.finished" || row.event_type === "order.paused") {
      return { ...personal, type: row.event_type, reason: payload.reason ?? "" };
    }
    if (row.event_type === "crafting.finished") {
      const { itemName, quantity, refined = 0 } = payload;
      return { ...personal, type: "crafting.finished", itemName, quantity, refined };
    }
    const { resourceName, minedUnits } = payload;
    // Mining that the player stopped is not announced.
    const reason = payload.reason as Exclude<MiningFinishReason, "stopped">;
    return { ...personal, type: "mining.finished", resourceName, minedUnits, reason };
  }
  return {
    ...base,
    type: "system.discovered",
    systemId: String(row.aggregate_id),
    systemName: String(row.system_name ?? row.aggregate_id),
    regionName: String(row.region_name ?? "Unknown region"),
    sector: { x: Number(row.sector_x), y: Number(row.sector_y), z: Number(row.sector_z) },
    discovererName: row.player_name === null ? null : String(row.player_name),
    firstDiscoverer: String(row.first_discoverer) === "true",
  };
}
