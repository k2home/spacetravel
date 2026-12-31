import type { Sql, TransactionSql } from "postgres";
import { richer } from "../crews/technology.js";
import { personalLevels } from "../research/network.js";
import { AppError } from "../errors.js";
import type { FactionService } from "../factions/service.js";
import type { InventoryService } from "../inventory/service.js";
import type { PlayerStorageService } from "../inventory/storage.js";
import { tradeConfig, type TradeService } from "../market/trade.js";
import { toLocation, type SystemLocation, type TravelService } from "../navigation/travel.js";
import { mineableResources, systemDeposits } from "../resources/deposits.js";
import type { PersonalShipService } from "../ships/service.js";
import type { SectorCoordinates, StarSystem } from "../world/generator.js";
import { bodiesOf, surfaceOf, type Body } from "../world/moons.js";
import type { LocalPlace } from "../world/places.js";
import type { GalaxyWorldService } from "../world/service.js";
import {
  dataValue,
  explorationConfig,
  findsAround,
  findsAt,
  requiredLevel,
  type Find,
  type LocationType,
  type SurveyLevel,
} from "./rules.js";

export type ExplorationStatus = "unknown" | "known" | "explored";

export interface NamedFind {
  readonly itemName: string;
  readonly quantity: number;
}

export interface SurveyView {
  readonly systemId: string;
  readonly systemName: string;
  readonly sector: SectorCoordinates;
  readonly level: SurveyLevel;
  readonly scannedAt: string;
  /** Credits a station pays for the data, zero if they are already sold. */
  readonly value: number;
  readonly visitedLocations: number;
}

export interface SystemExploration {
  readonly status: ExplorationStatus;
  readonly ships: ReadonlyArray<{
    readonly id: string;
    readonly name: string;
    readonly level: SurveyLevel;
  }>;
  readonly survey: { readonly level: SurveyLevel; readonly scannedAt: string } | null;
  readonly locations: ReadonlyArray<{
    readonly id: string;
    readonly type: LocationType;
    readonly visited: boolean;
    readonly finds: readonly NamedFind[];
  }>;
  /** Traces of locations that need a better scan. */
  readonly hiddenLocations: number;
  readonly deposits: ReadonlyArray<{
    readonly planetId: string;
    readonly orbitalIndex: number;
    readonly moonIndex: number | null;
    readonly resourceNames: readonly string[];
  }>;
}

/** A planet or moon as seen by a player with ships in the system. */
export interface GroundView {
  readonly scanned: boolean;
  readonly ships: ReadonlyArray<{
    readonly id: string;
    readonly name: string;
    readonly place: LocalPlace | null;
  }>;
  readonly owner: { readonly name: string | null; readonly own: boolean } | null;
  readonly zones: ReadonlyArray<{
    readonly id: string;
    readonly visited: boolean;
    readonly finds: readonly NamedFind[];
    readonly built: boolean;
  }>;
  /** Only known after an own deep scan. */
  readonly resourceNames: readonly string[] | null;
}

interface SurveyRow {
  system_id: string;
  location: SystemLocation;
  level: SurveyLevel;
  sold_level: 0 | SurveyLevel;
  scanned_at: Date | string;
}

interface VisitRow {
  location_id: string;
  system_id: string;
  reward: Find[];
}

/** Scans, investigated places and the sale of survey data. */
export class ExplorationService {
  constructor(
    private readonly sql: Sql,
    private readonly galaxy: GalaxyWorldService,
    private readonly ships: PersonalShipService,
    private readonly travel: TravelService,
    private readonly storage: PlayerStorageService,
    private readonly inventory: InventoryService,
    private readonly trade: TradeService,
    private readonly factions: FactionService,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async system(
    playerId: string,
    sector: SectorCoordinates,
    systemId: string,
  ): Promise<SystemExploration> {
    const system = this.galaxy.getSystem(sector, systemId);
    const { ships } = await this.travel.overview(playerId);
    const present = ships.filter((ship) => !ship.trip && ship.location.systemId === systemId);
    const owned = (await this.ships.overview(playerId)).ships;
    const [survey] = await this.sql<SurveyRow[]>`SELECT * FROM system_surveys
      WHERE player_id = ${playerId} AND system_id = ${systemId}`;
    const visits = await this.sql<VisitRow[]>`SELECT * FROM location_visits
      WHERE player_id = ${playerId} AND system_id = ${systemId}`;
    const names = await this.itemNames();
    const visible = survey
      ? system.locations.filter((location) => requiredLevel(location.type) <= survey.level)
      : [];
    const charted = await this.galaxy.isCharted(system);
    const complete =
      survey?.level === 2 &&
      system.locations.every((location) => visits.some((row) => row.location_id === location.id));
    return {
      status: complete ? "explored" : survey || charted ? "known" : "unknown",
      ships: present.map((ship) => ({
        id: ship.shipId,
        name: ship.name,
        level: scanLevel(owned.find((entry) => entry.id === ship.shipId)),
      })),
      survey: survey
        ? { level: survey.level, scannedAt: new Date(survey.scanned_at).toISOString() }
        : null,
      locations: visible.map(({ id, type }) => {
        const visit = visits.find((row) => row.location_id === id);
        return {
          id,
          type,
          visited: visit !== undefined,
          finds: named(visit?.reward ?? [], names),
        };
      }),
      hiddenLocations: survey ? system.locations.length - visible.length : 0,
      deposits: survey?.level === 2 ? this.deposits(sector, system, names) : [],
    };
  }

  /** Scans the system from a ship on site and registers it as discovered. */
  async scan(
    playerId: string,
    sector: SectorCoordinates,
    systemId: string,
    shipId: string,
  ): Promise<void> {
    const system = this.galaxy.getSystem(sector, systemId);
    // Opens the wallet and completes due journeys.
    await this.trade.overview(playerId);
    const location = toLocation(sector, system);
    await this.sql.begin(async (tx) => {
      const ship = await this.lockShip(tx, playerId, systemId, shipId);
      const level = scanLevel(ship);
      // A repeated scan refreshes the data, a weaker one does not replace better data.
      await tx`INSERT INTO system_surveys (player_id, system_id, location, level, scanned_at)
        VALUES (${playerId}, ${systemId}, ${JSON.stringify(location)}::text::jsonb, ${level},
          ${this.now().toISOString()})
        ON CONFLICT (player_id, system_id) DO UPDATE
          SET level = excluded.level, scanned_at = excluded.scanned_at
          WHERE system_surveys.level <= excluded.level`;
    });
    const discovery = await this.galaxy.discoverSystem(sector, systemId, playerId);
    if (discovery.firstDiscoverer && discovery.discovererId === playerId) {
      // The key makes this safe to repeat, also after a crash between the two steps.
      await this.sql.begin((tx) =>
        this.trade.payReward(
          tx,
          playerId,
          credits(explorationConfig.firstDiscoveryCredits),
          "first-discovery:" + systemId,
        ),
      );
    }
  }

  /** Every player can investigate a place once. */
  async investigate(
    playerId: string,
    sector: SectorCoordinates,
    systemId: string,
    locationId: string,
    shipId: string,
  ): Promise<void> {
    const system = this.galaxy.getSystem(sector, systemId);
    const place = system.locations.find((entry) => entry.id === locationId);
    await this.search(
      playerId,
      sector,
      system,
      shipId,
      place && {
        id: place.id,
        type: place.type,
        level: requiredLevel(place.type),
        finds: findsAt(place),
      },
    );
  }

  /** Searches the surroundings of a landing zone. The ship has to stand there. */
  async exploreZone(
    playerId: string,
    sector: SectorCoordinates,
    systemId: string,
    zoneId: string,
    shipId: string,
  ): Promise<void> {
    const system = this.galaxy.getSystem(sector, systemId);
    const zone = bodiesOf(system)
      .flatMap((body) => surfaceOf(body).landingZones)
      .find((entry) => entry.id === zoneId);
    await this.search(
      playerId,
      sector,
      system,
      shipId,
      zone && {
        id: zone.id,
        type: "landing-zone",
        level: 1,
        finds: findsAround(zone),
      },
    );
  }

  async ground(
    playerId: string,
    sector: SectorCoordinates,
    systemId: string,
    bodyId: string,
  ): Promise<GroundView> {
    const system = this.galaxy.getSystem(sector, systemId);
    const body = bodiesOf(system).find((entry) => entry.id === bodyId);
    if (!body || !(await this.galaxy.isCharted(system))) {
      throw new AppError("Planet not found in system", 404, "NOT_FOUND");
    }
    const { ships } = await this.travel.overview(playerId);
    const [survey] = await this.sql<Array<{ level: SurveyLevel }>>`SELECT level FROM system_surveys
      WHERE player_id = ${playerId} AND system_id = ${systemId}`;
    const [claim] = await this.sql<Array<{ name: string | null; own: boolean }>>`
      SELECT coalesce(account.player_name, crew.name) AS name,
        claim.owner_id = ${playerId} OR EXISTS (SELECT 1 FROM crew_members member
          WHERE member.crew_id = crew.id AND member.player_id = ${playerId}) AS own
      FROM planet_claims claim
      LEFT JOIN accounts account
        ON claim.owner_type = 'player' AND account.id::text = claim.owner_id
      LEFT JOIN crews crew ON claim.owner_type = 'crew' AND crew.id::text = claim.owner_id
      WHERE claim.planet_id = ${body.id}`;
    const built = await this.sql<Array<{ site: string }>>`SELECT site FROM bases
      WHERE planet_id = ${body.id}`;
    const zones = surfaceOf(body).landingZones;
    const visits = await this.sql<VisitRow[]>`SELECT * FROM location_visits
      WHERE player_id = ${playerId} AND location_id = ANY(${zones.map((zone) => zone.id)}::text[])`;
    const names = await this.itemNames();
    return {
      scanned: survey !== undefined,
      ships: ships
        .filter((ship) => !ship.trip && ship.location.systemId === systemId)
        .map(({ shipId: id, name, place }) => ({ id, name, place })),
      owner: claim ?? null,
      zones: zones.map(({ id }) => {
        const visit = visits.find((row) => row.location_id === id);
        return {
          id,
          visited: visit !== undefined,
          finds: named(visit?.reward ?? [], names),
          built: built.some((base) => base.site === id),
        };
      }),
      resourceNames:
        survey?.level === 2
          ? (this.deposits(sector, system, names).find((entry) => entry.planetId === body.id)
              ?.resourceNames ?? [])
          : null,
    };
  }

  /** Every player finds something at a place once. */
  private async search(
    playerId: string,
    sector: SectorCoordinates,
    system: StarSystem,
    shipId: string,
    place:
      | {
          readonly id: string;
          readonly type: LocationType | "landing-zone";
          readonly level: SurveyLevel;
          readonly finds: readonly Find[];
        }
      | undefined,
  ): Promise<void> {
    const systemId = system.id;
    await this.travel.settleArrivals(playerId);
    const { ships } = await this.ships.overview(playerId);
    const hold = (await this.storage.list(playerId, ships)).find(
      (entry) => entry.ownerType === "ship" && entry.ownerId === shipId,
    );
    await this.sql.begin(async (tx) => {
      await this.lockShip(tx, playerId, systemId, shipId);
      const [survey] = await tx<SurveyRow[]>`SELECT * FROM system_surveys
        WHERE player_id = ${playerId} AND system_id = ${systemId}`;
      // The same answer for unknown and for hidden places, so nothing can be guessed.
      if (!place || !hold || !survey || survey.level < place.level) {
        throw new AppError("No such place is known here", 404, "LOCATION_NOT_FOUND");
      }
      const { finds } = place;
      if (place.type === "landing-zone") {
        const [landed] = await tx`SELECT 1 FROM ship_positions
          WHERE ship_id = ${shipId} AND place->>'id' = ${place.id}`;
        if (!landed) throw new AppError("The ship has to land there first", 409, "NOT_LANDED");
      }
      const visit = await tx`INSERT INTO location_visits
        (player_id, location_id, system_id, location_type, reward, visited_at)
        VALUES (${playerId}, ${place.id}, ${systemId}, ${place.type},
          ${JSON.stringify(finds)}::text::jsonb, ${this.now().toISOString()})
        ON CONFLICT DO NOTHING RETURNING location_id`;
      if (visit.length === 0) return;
      for (const { itemId, quantity } of finds) {
        const stored = await this.inventory.addFitting(tx, {
          containerId: hold.id,
          actor: { type: "player", id: playerId },
          itemId,
          quantity,
          operationKey: `visit:${place.id}:${playerId}:${itemId}`,
          eventType: "exploration.found",
          metadata: { locationId: place.id, systemId },
        });
        if (stored !== quantity) {
          throw new AppError("Not enough room in the ship's hold", 409, "CAPACITY_EXCEEDED");
        }
      }
      if (place.type === "settlement" && system.npcPresence) {
        await this.factions.settlementVisited(
          tx,
          playerId,
          toLocation(sector, system),
          explorationConfig.settlementReputation,
        );
      }
    });
  }

  async log(playerId: string): Promise<{ surveys: SurveyView[]; canSell: boolean }> {
    const { stations } = await this.trade.overview(playerId);
    const { cartography } = await personalLevels(this.sql, playerId);
    const rows = await this.sql<Array<SurveyRow & { visited: number }>>`
      SELECT survey.*, (SELECT count(*)::int FROM location_visits visit
        WHERE visit.player_id = survey.player_id AND visit.system_id = survey.system_id
          AND visit.location_type <> 'landing-zone') AS visited
      FROM system_surveys survey WHERE player_id = ${playerId}
      ORDER BY scanned_at DESC, system_id LIMIT ${explorationConfig.logSize}`;
    return {
      canSell: stations.length > 0,
      surveys: rows.map((row) => ({
        systemId: row.system_id,
        systemName: row.location.name,
        sector: row.location.sector,
        level: row.level,
        scannedAt: new Date(row.scanned_at).toISOString(),
        value: this.value(row, cartography),
        visitedLocations: row.visited,
      })),
    };
  }

  /** Sells the data of one system to the station where a ship is docked, once per level. */
  async sell(playerId: string, systemId: string): Promise<void> {
    const { stations } = await this.trade.overview(playerId);
    const { ships } = await this.travel.overview(playerId);
    const station = stations[0];
    const buyer = ships.find((ship) => !ship.trip && ship.location.name === station?.systemName);
    if (!station || !buyer) {
      throw new AppError("Your ship must be docked at a station", 409, "NOT_DOCKED");
    }
    await this.sql.begin(async (tx) => {
      await this.lockShip(tx, playerId, buyer.location.systemId, buyer.shipId);
      const [survey] = await tx<SurveyRow[]>`SELECT * FROM system_surveys
        WHERE player_id = ${playerId} AND system_id = ${systemId} FOR UPDATE`;
      if (!survey) throw new AppError("No data about this system", 404, "SURVEY_NOT_FOUND");
      const { cartography } = await personalLevels(tx, playerId);
      const value = this.value(survey, cartography);
      if (value === 0) return;
      const total = credits(value);
      await this.trade.payReward(
        tx,
        playerId,
        total,
        `survey:${systemId}:${survey.level}:${playerId}`,
      );
      await this.factions.goodsSold(tx, playerId, buyer.location, total);
      await tx`UPDATE system_surveys SET sold_level = level
        WHERE player_id = ${playerId} AND system_id = ${systemId}`;
    });
  }

  private value(row: SurveyRow, cartography: number): number {
    const system = this.galaxy
      .previewSector(row.location.sector, row.location.generatorVersion)
      .systems.find((entry) => entry.id === row.system_id);
    const age = (this.now().getTime() - new Date(row.scanned_at).getTime()) / 86_400_000;
    const value = dataValue(
      { level: row.level, soldLevel: row.sold_level },
      system?.npcPresence ?? true,
      age,
    );
    return Math.round(richer(value, cartography));
  }

  private deposits(
    sector: SectorCoordinates,
    system: StarSystem,
    names: ReadonlyMap<string, string>,
  ): SystemExploration["deposits"] {
    const { galacticRegion } = this.galaxy.previewSector(sector, system.generatorVersion);
    const deposits = systemDeposits(system, galacticRegion);
    return bodiesOf(system).flatMap(({ id, orbitalIndex, moonIndex }: Body) => {
      const found = deposits.filter((deposit) => deposit.planetId === id);
      if (found.length === 0) return [];
      return [
        {
          planetId: id,
          orbitalIndex,
          moonIndex,
          resourceNames: mineableResources
            .filter((resource) => found.some((deposit) => deposit.resource.id === resource.id))
            .map((resource) => names.get(resource.itemId) ?? resource.itemId),
        },
      ];
    });
  }

  private async itemNames(): Promise<ReadonlyMap<string, string>> {
    const rows = await this.sql<Array<{ item_id: string; display_name: string }>>`
      SELECT DISTINCT ON (item_id) item_id, display_name FROM item_definitions
      ORDER BY item_id, version DESC`;
    return new Map(rows.map((row) => [row.item_id, row.display_name]));
  }

  /** Locks the player and makes sure that the ship is in the system right now. */
  private async lockShip(tx: TransactionSql, playerId: string, systemId: string, shipId: string) {
    const [player] = await tx<Array<{ state: { ships?: EquippedShip[] } }>>`
      SELECT state FROM player_states WHERE player_id = ${playerId} FOR UPDATE`;
    const present = await this.travel.shipsInSystem(tx, playerId, systemId);
    const ship = player?.state.ships?.find((entry) => entry.id === shipId);
    if (!ship || !present.includes(shipId)) {
      throw new AppError("Your ship must be in this system", 409, "SHIP_NOT_PRESENT");
    }
    return ship;
  }
}

type EquippedShip = {
  readonly id: string;
  readonly modules?: { readonly utility?: string | null };
};

const named = (finds: readonly Find[], names: ReadonlyMap<string, string>): NamedFind[] =>
  finds.map(({ itemId, quantity }) => ({ itemName: names.get(itemId) ?? itemId, quantity }));

function scanLevel(ship: EquippedShip | undefined): SurveyLevel {
  return ship?.modules?.utility === explorationConfig.scannerModuleId ? 2 : 1;
}

function credits(amount: number): string {
  return (BigInt(amount) * 10n ** BigInt(tradeConfig.currency.fractionDigits)).toString();
}
