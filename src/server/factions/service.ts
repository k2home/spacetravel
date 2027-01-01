import type { Sql, TransactionSql } from "postgres";
import { shipModules } from "../ships/service.js";
import type { SystemLocation, TravelService } from "../navigation/travel.js";
import type { SectorCoordinates } from "../world/generator.js";
import type { GalaxyWorldService } from "../world/service.js";
import { npcShipsAt } from "./npcShips.js";
import {
  initialPolitics,
  initialRelations,
  relationKey,
  sectorKey,
  type Fleet,
  type Relations,
} from "./politics.js";
import {
  controllingFaction,
  factionById,
  factions,
  levelFrom,
  missionEffects,
  reputationConfig,
  standing,
  serviceFactor,
  stationView,
  type Faction,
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
  /** Factor for repairs at stations of this faction. */
  readonly serviceFactor: number;
  readonly station: ReturnType<typeof stationView>;
  /** What friends and allies get. */
  readonly rewards: {
    readonly friendlyFrom: number;
    readonly alliedFrom: number;
    readonly moduleName: string;
    readonly moduleDescription: string;
  };
  /** Points at which the next better level begins, or null at the best level. */
  readonly nextLevelAt: number | null;
  /** Inhabited systems in the sectors where the player's ships are. */
  readonly systems: ReadonlyArray<{
    readonly id: string;
    readonly name: string;
    /** The system belonged to another faction before. */
    readonly conquered: boolean;
  }>;
  /** Opinion of the other factions from -100 to 100. */
  readonly relations: ReadonlyArray<{ readonly name: string; readonly value: number }>;
  readonly fleets: ReadonlyArray<{
    readonly sector: SectorCoordinates;
    readonly state: Fleet["state"];
    readonly strength: number;
  }>;
  readonly wars: ReadonlyArray<{
    readonly systemName: string;
    readonly opponentName: string;
    readonly attacking: boolean;
  }>;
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
    const near = [...sectors.values()].map((location) => location.sector);
    const controller = await this.territories(near);
    const politics = await this.politics(near);
    const relations = await this.relations();
    const wars = await this.sql<
      Array<{ system_name: string; attacker: string; defender: string }>
    >`SELECT location->>'name' AS system_name, details->>'attackerId' AS attacker,
        details->>'defenderId' AS defender FROM world_incidents
      WHERE kind = 'war' AND status = 'active' ORDER BY started_at, id LIMIT 100`;
    const systems = [...sectors.values()].flatMap((location) =>
      this.galaxy
        .previewSector(location.sector, location.generatorVersion)
        .systems.filter((system) => system.npcPresence)
        .map((system) => {
          const place = { ...system, sector: location.sector };
          const factionId = controller(place).id;
          return {
            id: system.id,
            name: system.name,
            factionId,
            conquered: factionId !== controllingFaction(place).id,
          };
        }),
    );
    const points = await this.reputations(playerId);
    return {
      limit: reputationConfig.limit,
      trustedFrom: reputationConfig.trustedFrom,
      factions: factions.map((faction) => {
        const own = points.get(faction.id) ?? 0;
        const module = shipModules.find((entry) => entry.factionId === faction.id)!;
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
          serviceFactor: serviceFactor(own),
          station: stationView(faction.id),
          rewards: {
            friendlyFrom: levelFrom("friendly"),
            alliedFrom: levelFrom("allied"),
            moduleName: module.name,
            moduleDescription: module.description,
          },
          nextLevelAt: better[better.length - 1]?.from ?? null,
          systems: systems
            .filter((system) => system.factionId === faction.id)
            .map(({ id, name, conquered }) => ({ id, name, conquered })),
          relations: factions
            .filter((other) => other.id !== faction.id)
            .map((other) => ({
              name: other.name,
              value: Math.round(relations[relationKey(faction.id, other.id)] ?? 0),
            })),
          fleets: politics.flatMap(({ sector, fleets }) =>
            fleets
              .filter((fleet) => fleet.factionId === faction.id)
              .map(({ state, strength }) => ({ sector, state, strength: Math.round(strength) })),
          ),
          wars: wars
            .filter((war) => war.attacker === faction.id || war.defender === faction.id)
            .map((war) => ({
              systemName: war.system_name,
              attacking: war.attacker === faction.id,
              opponentName: factionById(war.attacker === faction.id ? war.defender : war.attacker)
                .name,
            })),
        };
      }),
    };
  }

  /** Tells for places in these sectors which faction owns them now, after all conquests. */
  async territories(
    sectors: readonly SectorCoordinates[],
    sql: Sql | TransactionSql = this.sql,
  ): Promise<(location: Parameters<typeof controllingFaction>[0]) => Faction> {
    const rows = await this.politicsRows(sectors, sql);
    const owners = new Map(rows.map((row) => [sectorKey(row), row.owners]));
    return (location) => controllingFaction(location, owners.get(sectorKey(location.sector)));
  }

  async controller(
    location: SystemLocation,
    sql: Sql | TransactionSql = this.sql,
  ): Promise<Faction> {
    return (await this.territories([location.sector], sql))(location);
  }

  /** Ships of the factions in the inhabited systems where ships of the player are. */
  async npcShips(playerId: string, now = new Date()) {
    const { ships } = await this.travel.overview(playerId);
    const places = new Map(
      ships
        .filter((ship) => !ship.trip && this.travel.isInhabited(ship.location))
        .map((ship) => [ship.location.systemId, ship.location]),
    );
    if (places.size === 0) return [];
    const controller = await this.territories([...places.values()].map(({ sector }) => sector));
    return [...places.values()].map((location) => ({
      systemId: location.systemId,
      ships: npcShipsAt(location.systemId, controller(location), now),
    }));
  }

  private async politics(sectors: readonly SectorCoordinates[]) {
    const rows = await this.politicsRows(sectors, this.sql);
    return sectors.map(({ x, y, z }) => {
      const row = rows.find((entry) => entry.x === x && entry.y === y && entry.z === z);
      return { sector: { x, y, z }, fleets: (row ?? this.initial({ x, y, z })).fleets };
    });
  }

  private initial(sector: SectorCoordinates) {
    return initialPolitics(this.galaxy.rootSeed, sector);
  }

  private politicsRows(sectors: readonly SectorCoordinates[], sql: Sql | TransactionSql) {
    const keys = JSON.stringify(sectors.map(({ x, y, z }) => ({ x, y, z })));
    return sql<Array<SectorCoordinates & { owners: string[]; fleets: Fleet[] }>>`
      SELECT sector_x AS x, sector_y AS y, sector_z AS z, owners, fleets FROM sector_politics
      WHERE (sector_x, sector_y, sector_z) IN (SELECT wanted.x, wanted.y, wanted.z
        FROM jsonb_to_recordset(${keys}::text::jsonb) AS wanted(x integer, y integer, z integer))`;
  }

  private async relations(): Promise<Relations> {
    const [clock] = await this.sql<Array<{ relations: Relations }>>`SELECT relations
      FROM politics_clock WHERE id = 1`;
    return clock?.relations ?? initialRelations();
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

  /** Factions that regard the player as a friend or ally. */
  async friendly(playerId: string): Promise<string[]> {
    const points = await this.reputations(playerId);
    return factions
      .map((faction) => faction.id)
      .filter((id) => (points.get(id) ?? 0) >= levelFrom("friendly"));
  }

  async missionCompleted(tx: TransactionSql, playerId: string, origin: SystemLocation) {
    const { id } = await this.controller(origin, tx);
    await this.change(tx, playerId, missionEffects(id));
    await this.strengthen(tx, origin.sector, id, reputationConfig.missionCompleted);
  }

  /** Help in an incident. Taking a side in a war displeases the rival. */
  async supported(
    tx: TransactionSql,
    playerId: string,
    factionId: string,
    points: number,
    partisan: boolean,
  ) {
    const changes = new Map([[factionId, points]]);
    if (partisan) {
      const loss = Math.round(points * reputationConfig.rivalShare);
      changes.set(factionById(factionId).rivalId, loss);
    }
    await this.change(tx, playerId, changes);
  }

  /** The next hour of faction politics takes this into account, also for the relations. */
  private async strengthen(
    tx: TransactionSql,
    { x, y, z }: SectorCoordinates,
    factionId: string,
    points: number,
  ) {
    await tx`INSERT INTO politics_impulses (sector_x, sector_y, sector_z, faction_id, points)
      VALUES (${x}, ${y}, ${z}, ${factionId}, ${points})`;
  }

  async missionCancelled(tx: TransactionSql, playerId: string, origin: SystemLocation) {
    const { id } = await this.controller(origin, tx);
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
      await this.change(
        tx,
        playerId,
        new Map([[(await this.controller(location, tx)).id, points]]),
      );
    }
  }

  async settlementVisited(
    tx: TransactionSql,
    playerId: string,
    location: SystemLocation,
    points: number,
  ) {
    await this.change(tx, playerId, new Map([[(await this.controller(location, tx)).id, points]]));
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
