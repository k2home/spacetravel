import { failuresOf } from "../ships/failures.js";
import { randomUUID } from "node:crypto";
import type { Sql, TransactionSql } from "postgres";
import { richer } from "../crews/technology.js";
import { personalLevels, scansDeeply } from "../research/network.js";
import { AppError } from "../errors.js";
import type { FactionService } from "../factions/service.js";
import type { InventoryService } from "../inventory/service.js";
import type { PlayerStorageService } from "../inventory/storage.js";
import { tradeConfig, type TradeService } from "../market/trade.js";
import {
  distanceBetween,
  toLocation,
  type SystemLocation,
  type TravelService,
} from "../navigation/travel.js";
import { mineableResources, systemDeposits } from "../resources/deposits.js";
import { hasDeepScanner, type ManagedShip, type PersonalShipService } from "../ships/service.js";
import type { SectorCoordinates, StarSystem } from "../world/generator.js";
import { bodiesOf, surfaceOf, type Body } from "../world/moons.js";
import type { LocalPlace } from "../world/places.js";
import type { GalaxyWorldService } from "../world/service.js";
import { planetTrait, starTrait, traitConfig } from "../world/traits.js";
import {
  dataValue,
  explorationConfig,
  findsAround,
  findsAt,
  relicAt,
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
  /** Set if the data came from somebody else. */
  readonly source: string | null;
  readonly published: boolean;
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
    /** Only known after a visit: a riddle that hides something unique. */
    readonly secret:
      | { readonly solved: false; readonly keyName: string; readonly keys: number }
      | { readonly solved: true; readonly finder: string | null; readonly itemName: string }
      | null;
  }>;
  /** Data that somebody has made public and that is better than the player's own. */
  readonly published: {
    readonly level: SurveyLevel;
    readonly scannedAt: string;
    readonly playerName: string | null;
  } | null;
  /** Ships elsewhere that carry a probe and are close enough. */
  readonly probes: ReadonlyArray<{ readonly id: string; readonly name: string }>;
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

export interface StationHints {
  readonly systemId: string;
  readonly systemName: string;
  readonly hints: ReadonlyArray<{
    readonly systemId: string;
    readonly systemName: string;
    readonly sector: SectorCoordinates;
    readonly distance: number;
  }>;
}

interface SurveyRow {
  system_id: string;
  location: SystemLocation;
  level: SurveyLevel;
  sold_level: 0 | SurveyLevel;
  /** Level of the player's own scan, zero for data from others. */
  own_level: 0 | SurveyLevel;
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
    const deep = scansDeeply((await personalLevels(this.sql, playerId)).cartography);
    const visible = survey
      ? system.locations.filter((location) => requiredLevel(location.type) <= survey.level)
      : [];
    const charted = await this.galaxy.isCharted(system);
    const secrets = await this.sql<
      Array<{ item_id: string; location_id: string; finder: string | null }>
    >`SELECT secret.item_id, secret.location_id, account.player_name AS finder
      FROM unique_discoveries secret
      LEFT JOIN accounts account ON account.id::text = secret.player_id
      WHERE secret.location_id = ANY(${system.locations.map((entry) => entry.id)}::text[])
        OR secret.item_id = ANY(${system.locations.flatMap((entry) => relicAt(entry) ?? [])}::text[])`;
    const [published] = await this.sql<
      Array<{ level: SurveyLevel; scanned_at: Date | string; name: string | null }>
    >`SELECT data.level, data.scanned_at, account.player_name AS name
      FROM published_surveys data
      LEFT JOIN accounts account ON account.id::text = data.player_id
      WHERE data.system_id = ${systemId} AND data.level > ${survey?.level ?? 0}`;
    const target = toLocation(sector, system);
    const inReach = ships.filter(
      (ship) =>
        !ship.trip &&
        ship.location.systemId !== systemId &&
        distanceBetween(ship.location, target) <= explorationConfig.probe.reach,
    );
    const carriers = await this.sql<Array<{ id: string }>>`SELECT DISTINCT hold.owner_id AS id
      FROM inventory_containers hold JOIN inventory_stacks stack ON stack.container_id = hold.id
      WHERE hold.owner_type = 'ship' AND stack.item_id = ${explorationConfig.probe.itemId}
        AND hold.owner_id = ANY(${inReach.map((ship) => ship.shipId)}::text[])`;
    const complete =
      survey?.level === 2 &&
      system.locations.every((location) => visits.some((row) => row.location_id === location.id));
    return {
      status: complete ? "explored" : survey || charted ? "known" : "unknown",
      ships: present.map((ship) => ({
        id: ship.shipId,
        name: ship.name,
        level: scanLevel(
          owned.find((entry) => entry.id === ship.shipId),
          deep,
        ),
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
          secret: visit ? secretOf({ id, type }, secrets, names) : null,
        };
      }),
      published: published
        ? {
            level: published.level,
            scannedAt: new Date(published.scanned_at).toISOString(),
            playerName: published.name,
          }
        : null,
      probes: survey
        ? []
        : inReach
            .filter((ship) => carriers.some((row) => row.id === ship.shipId))
            .map(({ shipId: id, name }) => ({ id, name })),
      hiddenLocations: survey ? system.locations.length - visible.length : 0,
      deposits: survey?.level === 2 ? this.deposits(sector, system, names) : [],
    };
  }

  /** What the stations where the player is docked know about uninhabited systems nearby. */
  async hints(playerId: string): Promise<{ stations: StationHints[] }> {
    const { ships } = await this.travel.overview(playerId);
    const docked = new Map(
      ships
        .filter((ship) => !ship.trip && this.travel.isInhabited(ship.location))
        .map((ship) => [ship.location.systemId, ship.location]),
    );
    const stations: StationHints[] = [];
    for (const here of docked.values()) {
      const near = [-1, 0, 1].flatMap((x) =>
        [-1, 0, 1].flatMap((y) =>
          [-1, 0, 1].flatMap((z) => {
            const sector = { x: here.sector.x + x, y: here.sector.y + y, z: here.sector.z + z };
            if (Object.values(sector).some((value) => Math.abs(value) > 1_000_000)) return [];
            return this.galaxy
              .previewSector(sector)
              .systems.filter((system) => !system.npcPresence)
              .map((system) => toLocation(sector, system));
          }),
        ),
      );
      const known = await this.sql<Array<{ system_id: string }>>`
        SELECT system_id FROM system_discoveries
          WHERE system_id = ANY(${near.map((entry) => entry.systemId)}::text[])
        UNION SELECT system_id FROM system_surveys WHERE player_id = ${playerId}`;
      stations.push({
        systemId: here.systemId,
        systemName: here.name,
        hints: near
          .filter((entry) => !known.some((row) => row.system_id === entry.systemId))
          .map((entry) => ({
            systemId: entry.systemId,
            systemName: entry.name,
            sector: entry.sector,
            distance: Math.round(distanceBetween(here, entry)),
          }))
          .sort((left, right) => left.distance - right.distance)
          .slice(0, explorationConfig.hints.count),
      });
    }
    return { stations };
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
      const { cartography } = await personalLevels(tx, playerId);
      const level = scanLevel(ship, scansDeeply(cartography));
      // A repeated scan refreshes the data, a weaker one does not replace better data.
      await tx`INSERT INTO system_surveys AS known
          (player_id, system_id, location, level, own_level, scanned_at)
        VALUES (${playerId}, ${systemId}, ${JSON.stringify(location)}::text::jsonb, ${level},
          ${level}, ${this.now().toISOString()})
        ON CONFLICT (player_id, system_id) DO UPDATE
          SET level = GREATEST(known.level, excluded.level),
            own_level = GREATEST(known.own_level, excluded.own_level),
            source_id = CASE WHEN known.level <= excluded.level THEN NULL ELSE known.source_id END,
            scanned_at = CASE WHEN known.level <= excluded.level THEN excluded.scanned_at
              ELSE known.scanned_at END`;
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

  /** Sends a probe from a ship to a system nearby. It sees as much as a simple scan. */
  async launchProbe(
    playerId: string,
    sector: SectorCoordinates,
    systemId: string,
    shipId: string,
  ): Promise<void> {
    const { itemId, reach } = explorationConfig.probe;
    const target = toLocation(sector, this.galaxy.getSystem(sector, systemId));
    await this.travel.settleArrivals(playerId);
    const hold = await this.holdOf(playerId, shipId);
    await this.sql.begin(async (tx) => {
      const [position] = await tx<Array<{ location: SystemLocation }>>`SELECT location
        FROM ship_positions WHERE ship_id = ${shipId} AND player_id = ${playerId}`;
      if (!position || !hold) throw new AppError("Ship not found", 404, "SHIP_NOT_FOUND");
      // Also makes sure that the ship is not travelling.
      await this.lockShip(tx, playerId, position.location.systemId, shipId);
      if (distanceBetween(position.location, target) > reach) {
        throw new AppError("The system is out of reach for a probe", 409, "OUT_OF_REACH");
      }
      const added = await tx`INSERT INTO system_surveys
          (player_id, system_id, location, level, own_level, scanned_at)
        VALUES (${playerId}, ${systemId}, ${JSON.stringify(target)}::text::jsonb, 1, 1,
          ${this.now().toISOString()}) ON CONFLICT DO NOTHING RETURNING 1`;
      // A repeated request must not cost another probe.
      if (added.length === 0) return;
      const taken = await this.inventory.take(tx, {
        containerId: hold,
        actor: { type: "player", id: playerId },
        itemId,
        quantity: 1,
        operationKey: "probe:" + randomUUID(),
        eventType: "exploration.probe",
        metadata: { systemId, shipId },
        personal: true,
      });
      if (!taken) throw new AppError("No probe aboard", 409, "INSUFFICIENT_ITEMS");
    });
  }

  /** Gives data to a friend. The own data stays, and only own scans can be sold. */
  async share(playerId: string, systemId: string, friendId: string): Promise<void> {
    await this.sql.begin(async (tx) => {
      const survey = await this.survey(tx, playerId, systemId);
      const [friend] = await tx`SELECT 1 FROM friendships WHERE accepted_at IS NOT NULL
        AND ((requester_id::text = ${playerId} AND addressee_id::text = ${friendId})
          OR (requester_id::text = ${friendId} AND addressee_id::text = ${playerId}))`;
      if (!friend) throw new AppError("You are not friends", 403, "NOT_FRIENDS");
      await this.hand(tx, friendId, playerId, survey);
    });
  }

  /** Makes data available to everyone. Better data replaces what is public already. */
  async publish(playerId: string, systemId: string): Promise<void> {
    await this.sql.begin(async (tx) => {
      const { level, scanned_at } = await this.survey(tx, playerId, systemId);
      await tx`INSERT INTO published_surveys AS data
          (system_id, level, player_id, scanned_at, published_at)
        VALUES (${systemId}, ${level}, ${playerId}, ${new Date(scanned_at).toISOString()},
          ${this.now().toISOString()})
        ON CONFLICT (system_id) DO UPDATE SET level = excluded.level,
          player_id = excluded.player_id, scanned_at = excluded.scanned_at,
          published_at = excluded.published_at WHERE data.level < excluded.level`;
    });
  }

  /** Copies public data into the own logbook. */
  async adopt(playerId: string, sector: SectorCoordinates, systemId: string): Promise<void> {
    const location = toLocation(sector, this.galaxy.getSystem(sector, systemId));
    await this.sql.begin(async (tx) => {
      const [data] = await tx<
        Array<{ level: SurveyLevel; scanned_at: Date | string; player_id: string | null }>
      >`SELECT level, scanned_at, player_id FROM published_surveys WHERE system_id = ${systemId}`;
      if (!data) throw new AppError("No data about this system", 404, "SURVEY_NOT_FOUND");
      await this.hand(tx, playerId, data.player_id, { ...data, system_id: systemId, location });
    });
  }

  private async survey(tx: TransactionSql, playerId: string, systemId: string) {
    const [survey] = await tx<SurveyRow[]>`SELECT * FROM system_surveys
      WHERE player_id = ${playerId} AND system_id = ${systemId}`;
    if (!survey) throw new AppError("No data about this system", 404, "SURVEY_NOT_FOUND");
    return survey;
  }

  private async hand(
    tx: TransactionSql,
    playerId: string,
    sourceId: string | null,
    data: Pick<SurveyRow, "system_id" | "location" | "level" | "scanned_at">,
  ): Promise<void> {
    await tx`INSERT INTO system_surveys AS known
        (player_id, system_id, location, level, own_level, source_id, scanned_at)
      VALUES (${playerId}, ${data.system_id}, ${JSON.stringify(data.location)}::text::jsonb,
        ${data.level}, 0, ${sourceId}, ${new Date(data.scanned_at).toISOString()})
      ON CONFLICT (player_id, system_id) DO UPDATE SET level = excluded.level,
        source_id = excluded.source_id, scanned_at = excluded.scanned_at
        WHERE known.level < excluded.level`;
  }

  /** Solves the riddle of a visited anomaly. The first player to do so gets the relic. */
  async solve(
    playerId: string,
    sector: SectorCoordinates,
    systemId: string,
    locationId: string,
    shipId: string,
  ): Promise<void> {
    const system = this.galaxy.getSystem(sector, systemId);
    const place = system.locations.find((entry) => entry.id === locationId);
    const itemId = place ? relicAt(place) : null;
    const { keyItemId, keys, credits: reward } = explorationConfig.relics;
    // Opens the wallet and completes due journeys.
    await this.trade.overview(playerId);
    const hold = await this.holdOf(playerId, shipId);
    await this.sql.begin(async (tx) => {
      const ship = await this.lockShip(tx, playerId, systemId, shipId);
      const [visit] = await tx`SELECT 1 FROM location_visits
        WHERE player_id = ${playerId} AND location_id = ${locationId}`;
      if (!itemId || !visit || !hold) {
        throw new AppError("No such place is known here", 404, "LOCATION_NOT_FOUND");
      }
      const { cartography } = await personalLevels(tx, playerId);
      if (scanLevel(ship, scansDeeply(cartography)) < 2) {
        throw new AppError("This needs a deep scanner", 409, "SCANNER_REQUIRED");
      }
      const found = await tx`INSERT INTO unique_discoveries
          (item_id, location_id, system_id, player_id, found_at)
        VALUES (${itemId}, ${locationId}, ${systemId}, ${playerId}, ${this.now().toISOString()})
        ON CONFLICT DO NOTHING RETURNING item_id`;
      if (found.length === 0) {
        const [own] = await tx`SELECT 1 FROM unique_discoveries
          WHERE location_id = ${locationId} AND player_id = ${playerId}`;
        if (own) return;
        throw new AppError("Somebody has already found this relic", 409, "ALREADY_FOUND");
      }
      const actor = { type: "player", id: playerId } as const;
      const metadata = { locationId, systemId };
      const taken = await this.inventory.take(tx, {
        containerId: hold,
        actor,
        itemId: keyItemId,
        quantity: keys,
        operationKey: `relic:${locationId}:keys`,
        eventType: "exploration.solved",
        metadata,
        personal: true,
      });
      if (!taken) throw new AppError("Artifacts are missing", 409, "INSUFFICIENT_ITEMS");
      const stored = await this.inventory.addFitting(tx, {
        containerId: hold,
        actor,
        itemId,
        quantity: 1,
        operationKey: `relic:${locationId}:found`,
        eventType: "exploration.found",
        metadata,
      });
      if (stored !== 1) {
        throw new AppError("Not enough room in the ship's hold", 409, "CAPACITY_EXCEEDED");
      }
      await this.trade.payReward(tx, playerId, credits(reward), itemId + ":reward");
    });
  }

  private async holdOf(playerId: string, shipId: string): Promise<string | undefined> {
    const { ships } = await this.ships.overview(playerId);
    return (await this.storage.list(playerId, ships)).find(
      (entry) => entry.ownerType === "ship" && entry.ownerId === shipId,
    )?.id;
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
    const [found] = bodiesOf(system).flatMap((body) =>
      surfaceOf(body)
        .landingZones.filter((entry) => entry.id === zoneId)
        .map((zone) => ({ zone, body })),
    );
    await this.search(
      playerId,
      sector,
      system,
      shipId,
      found && {
        id: found.zone.id,
        type: "landing-zone",
        level: 1,
        finds: findsAround(found.zone, planetTrait(found.body)),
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
    const hold = await this.holdOf(playerId, shipId);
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
          containerId: hold,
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
    const buyer = (await this.trade.overview(playerId)).stations.find((entry) => entry.kind);
    const { cartography } = await personalLevels(this.sql, playerId);
    const rows = await this.sql<
      Array<SurveyRow & { visited: number; source: string | null; published: boolean }>
    >`SELECT survey.*, source.player_name AS source,
        EXISTS (SELECT 1 FROM published_surveys data WHERE data.system_id = survey.system_id
          AND data.level >= survey.level) AS published, (SELECT count(*)::int FROM location_visits visit
        WHERE visit.player_id = survey.player_id AND visit.system_id = survey.system_id
          AND visit.location_type <> 'landing-zone') AS visited
      FROM system_surveys survey
      LEFT JOIN accounts source ON source.id::text = survey.source_id
      WHERE survey.player_id = ${playerId}
      ORDER BY scanned_at DESC, system_id LIMIT ${explorationConfig.logSize}`;
    return {
      canSell: buyer !== undefined,
      surveys: rows.map((row) => ({
        systemId: row.system_id,
        systemName: row.location.name,
        sector: row.location.sector,
        level: row.level,
        scannedAt: new Date(row.scanned_at).toISOString(),
        value: this.value(row, cartography, buyer?.kind?.surveyFactor),
        visitedLocations: row.visited,
        source: row.source,
        published: row.published,
      })),
    };
  }

  /** Sells the data of one system to the station where a ship is docked, once per level. */
  async sell(playerId: string, systemId: string): Promise<void> {
    const { stations } = await this.trade.overview(playerId);
    const { ships } = await this.travel.overview(playerId);
    const station = stations.find((entry) => entry.kind);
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
      const value = this.value(survey, cartography, station.kind?.surveyFactor);
      if (value === 0) return;
      const total = credits(value);
      await this.trade.payReward(
        tx,
        playerId,
        total,
        `survey:${systemId}:${survey.own_level}:${playerId}`,
      );
      await this.factions.goodsSold(tx, playerId, buyer.location, total);
      await tx`UPDATE system_surveys SET sold_level = own_level
        WHERE player_id = ${playerId} AND system_id = ${systemId}`;
    });
  }

  private value(row: SurveyRow, cartography: number, factor = 1): number {
    if (row.own_level <= row.sold_level) return 0;
    const system = this.galaxy
      .previewSector(row.location.sector, row.location.generatorVersion)
      .systems.find((entry) => entry.id === row.system_id);
    const age = (this.now().getTime() - new Date(row.scanned_at).getTime()) / 86_400_000;
    const value = dataValue(
      { level: row.own_level as SurveyLevel, soldLevel: row.sold_level },
      system?.npcPresence ?? true,
      age,
    );
    const special = system && starTrait(system) === "pulsar" ? traitConfig.pulsar.surveyFactor : 1;
    return Math.round(richer(value, cartography) * factor * special);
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

type EquippedShip = Pick<
  ManagedShip,
  "id" | "class" | "modules" | "hull" | "maxHull" | "damageZones"
>;

const named = (finds: readonly Find[], names: ReadonlyMap<string, string>): NamedFind[] =>
  finds.map(({ itemId, quantity }) => ({ itemName: names.get(itemId) ?? itemId, quantity }));

function secretOf(
  place: { readonly id: string; readonly type: LocationType },
  found: ReadonlyArray<{ item_id: string; location_id: string; finder: string | null }>,
  names: ReadonlyMap<string, string>,
): SystemExploration["locations"][number]["secret"] {
  const itemId = relicAt(place);
  if (!itemId) return null;
  const { keyItemId, keys } = explorationConfig.relics;
  const own = found.find((entry) => entry.item_id === itemId);
  return own
    ? { solved: true, finder: own.finder, itemName: names.get(itemId) ?? itemId }
    : { solved: false, keyName: names.get(keyItemId) ?? keyItemId, keys };
}

/** Experienced cartographers need no deep scanner. */
function scanLevel(ship: EquippedShip | undefined, deep: boolean): SurveyLevel {
  if (!ship || failuresOf(ship).includes("sensors")) return 1;
  return deep || hasDeepScanner(ship) ? 2 : 1;
}

function credits(amount: number): string {
  return (BigInt(amount) * 10n ** BigInt(tradeConfig.currency.fractionDigits)).toString();
}
