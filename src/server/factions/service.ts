import type { Sql, TransactionSql } from "postgres";
import type { SystemLocation, TravelService } from "../navigation/travel.js";
import type { GalaxyWorldService } from "../world/service.js";
import {
  controllingFaction,
  factionById,
  factions,
  missionEffects,
  reputationConfig,
  standing,
  type ReputationLevel,
} from "./factions.js";

export interface FactionView {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly allyName: string;
  readonly rivalName: string;
  readonly points: number;
  readonly level: ReputationLevel;
  readonly payFactor: number;
  /** Points at which the next better level begins, or null at the best level. */
  readonly nextLevelAt: number | null;
  /** Inhabited systems in the sectors where the player's ships are. */
  readonly systems: ReadonlyArray<{ readonly id: string; readonly name: string }>;
}

export interface FactionOverview {
  readonly limit: number;
  readonly trustedFrom: number;
  readonly factions: readonly FactionView[];
}

/** Territories and the personal reputation of players. Crews have no reputation of their own. */
export class FactionService {
  constructor(
    private readonly sql: Sql,
    private readonly galaxy: GalaxyWorldService,
    private readonly travel: TravelService,
  ) {}

  async overview(playerId: string): Promise<FactionOverview> {
    const { ships } = await this.travel.overview(playerId);
    const sectors = new Map<string, SystemLocation>();
    for (const { location } of ships) {
      const { x, y, z } = location.sector;
      sectors.set([x, y, z].join(","), location);
    }
    const systems = [...sectors.values()].flatMap((location) =>
      this.galaxy
        .previewSector(location.sector, location.generatorVersion)
        .systems.filter((system) => system.npcPresence)
        .map((system) => ({
          id: system.id,
          name: system.name,
          factionId: controllingFaction({ ...system, sector: location.sector }).id,
        })),
    );
    const points = await this.reputations(playerId);
    return {
      limit: reputationConfig.limit,
      trustedFrom: reputationConfig.trustedFrom,
      factions: factions.map((faction) => {
        const own = points.get(faction.id) ?? 0;
        const { level, payFactor } = standing(own);
        const better = reputationConfig.levels.filter((entry) => entry.from > own);
        return {
          id: faction.id,
          name: faction.name,
          description: faction.description,
          allyName: factionById(faction.allyId).name,
          rivalName: factionById(faction.rivalId).name,
          points: own,
          level,
          payFactor,
          nextLevelAt: better[better.length - 1]?.from ?? null,
          systems: systems
            .filter((system) => system.factionId === faction.id)
            .map(({ id, name }) => ({ id, name })),
        };
      }),
    };
  }

  /** Factions without an entry are neutral, which equals zero points. */
  async reputations(
    playerId: string,
    sql: Sql | TransactionSql = this.sql,
  ): Promise<ReadonlyMap<string, number>> {
    const rows = await sql<Array<{ faction_id: string; points: number }>>`
      SELECT faction_id, points FROM player_reputations WHERE player_id = ${playerId}`;
    return new Map(rows.map((row) => [row.faction_id, row.points]));
  }

  async missionCompleted(tx: TransactionSql, playerId: string, origin: SystemLocation) {
    await this.change(tx, playerId, missionEffects(controllingFaction(origin).id));
  }

  async missionCancelled(tx: TransactionSql, playerId: string, origin: SystemLocation) {
    const { id } = controllingFaction(origin);
    await this.change(tx, playerId, new Map([[id, reputationConfig.missionCancelled]]));
  }

  async goodsSold(
    tx: TransactionSql,
    playerId: string,
    location: SystemLocation,
    totalMinorUnits: string,
  ) {
    const points = Math.floor(Number(totalMinorUnits) / reputationConfig.saleMinorUnitsPerPoint);
    if (points > 0) {
      await this.change(tx, playerId, new Map([[controllingFaction(location).id, points]]));
    }
  }

  async settlementVisited(
    tx: TransactionSql,
    playerId: string,
    location: SystemLocation,
    points: number,
  ) {
    await this.change(tx, playerId, new Map([[controllingFaction(location).id, points]]));
  }

  /** Runs inside the transaction of the action, so a repeated action cannot count twice. */
  private async change(
    tx: TransactionSql,
    playerId: string,
    changes: ReadonlyMap<string, number>,
  ): Promise<void> {
    const { limit } = reputationConfig;
    // A fixed order prevents deadlocks between parallel actions of one player.
    for (const [factionId, amount] of [...changes].sort(([a], [b]) => (a < b ? -1 : 1))) {
      const change = Math.max(-limit, Math.min(limit, amount));
      await tx`INSERT INTO player_reputations (player_id, faction_id, points)
        VALUES (${playerId}, ${factionId}, ${change})
        ON CONFLICT (player_id, faction_id) DO UPDATE SET updated_at = now(),
          points = GREATEST(${-limit}::int,
            LEAST(${limit}::int, player_reputations.points + ${change}::int))`;
    }
  }
}
