import { createHash, randomUUID } from "node:crypto";
import type { Sql, TransactionSql } from "postgres";
import { AppError } from "../errors.js";
import type { ManagedShip, PersonalShipService } from "../ships/service.js";
import { shipModules } from "../ships/service.js";
import type { SectorCoordinates, StarSystem } from "../world/generator.js";
import type { GalaxyWorldService } from "../world/service.js";
import { planRoute, type NavigationShipProfile, type RoutePreview } from "./planner.js";
import {
  NavigationService,
  type NavigationContext,
  type PersistedTravel,
  type StartTravelInput,
  type StartTravelResult,
  type TravelStore,
} from "./service.js";

/** Provisional balancing values (roadmap section 23). All travel tuning belongs here. */
export const travelConfig = {
  /** Generator units per light unit, the distance unit shown to players. */
  unitsPerLightUnit: 1_000,
  /** Edge length of the cubic sectors in generator units. */
  sectorEdgeUnits: 240_000,
  /** Light units per hour without a drive module. */
  baseSpeed: 720,
  fuelPerLightUnit: 0.2,
  maxSpeedFactor: 1.5,
  speedFactors: [1, 1.25, 1.5],
  damagedEngine: 0.5,
  homeSector: { x: 0, y: 0, z: 0 },
  /** Uninhabited systems only provide this share of the tank, so no ship can be stranded. */
  emergencyFuelShare: 0.25,
  arrivalSweepMs: 5_000,
  tripLogSize: 20,
} as const;

export interface SystemLocation {
  readonly systemId: string;
  readonly name: string;
  readonly generatorVersion: number;
  readonly sector: SectorCoordinates;
  readonly localX: number;
  readonly localY: number;
  readonly localZ: number;
}

export interface TripView {
  readonly id: string;
  readonly shipId: string;
  readonly origin: SystemLocation;
  readonly destination: SystemLocation;
  readonly distance: number;
  readonly fuelUsed: number;
  readonly status: PersistedTravel["status"];
  readonly startedAt: string;
  readonly arrivesAt: string;
  /** Arrival, or the moment of a course change for cancelled journeys. */
  readonly finishedAt: string | null;
}

export interface TravelingShipView {
  readonly shipId: string;
  readonly name: string;
  readonly fuel: number;
  readonly maxFuel: number;
  /** Last confirmed system. While a trip is running this is its origin. */
  readonly location: SystemLocation;
  readonly trip: TripView | null;
}

export interface TravelOption {
  readonly speedFactor: number;
  readonly distance: number;
  readonly durationSeconds: number;
  readonly fuelRequired: number;
  readonly affordable: boolean;
}

interface TripRow {
  id: string;
  ship_id: string;
  player_id: string;
  request_fingerprint: string;
  origin: SystemLocation;
  destination: SystemLocation;
  route: RoutePreview;
  graph_revision: string;
  fuel_reserved: number;
  status: PersistedTravel["status"];
  started_at: Date | string;
  arrives_at: Date | string;
  finished_at: Date | string | null;
}

interface StoredPlayerState {
  readonly state: Record<string, unknown>;
}

const iso = (value: Date | string) => new Date(value).toISOString();
const roundFuel = (value: number) => Math.max(0, Number(value.toFixed(3)));

export function distanceBetween(from: SystemLocation, to: SystemLocation): number {
  const axis = (sector: number, local: number) => sector * travelConfig.sectorEdgeUnits + local;
  return (
    Math.hypot(
      axis(from.sector.x, from.localX) - axis(to.sector.x, to.localX),
      axis(from.sector.y, from.localY) - axis(to.sector.y, to.localY),
      axis(from.sector.z, from.localZ) - axis(to.sector.z, to.localZ),
    ) / travelConfig.unitsPerLightUnit
  );
}

/** Point in open space that a travelling ship has reached. Start of the journey after a course change. */
export function positionOnRoute(
  tripId: string,
  origin: SystemLocation,
  destination: SystemLocation,
  progress: number,
): SystemLocation {
  const edge = travelConfig.sectorEdgeUnits;
  const between = (axis: "x" | "y" | "z", local: "localX" | "localY" | "localZ") => {
    const from = origin.sector[axis] * edge + origin[local];
    const to = destination.sector[axis] * edge + destination[local];
    const value = from + (to - from) * progress;
    const sector = Math.round(value / edge);
    return { sector, local: Math.round(value - sector * edge) };
  };
  const [x, y, z] = [between("x", "localX"), between("y", "localY"), between("z", "localZ")];
  return {
    systemId: "trip:" + tripId,
    name: "Freier Raum",
    generatorVersion: origin.generatorVersion,
    sector: { x: x.sector, y: y.sector, z: z.sector },
    localX: x.local,
    localY: y.local,
    localZ: z.local,
  };
}

/** Fuel is charged for the distance actually covered; the rest returns to the tank. */
function interrupted(row: TripRow, at: number) {
  const start = new Date(row.started_at).getTime();
  const share = (at - start) / Math.max(1, new Date(row.arrives_at).getTime() - start);
  const progress = Math.min(1, Math.max(0, share));
  const reserved = Number(row.fuel_reserved);
  const consumed = Math.min(reserved, roundFuel(reserved * progress));
  return {
    arrived: progress >= 1,
    consumed,
    unused: reserved - consumed,
    location: positionOnRoute(row.id, row.origin, row.destination, progress),
  };
}

export function shipProfile(ship: ManagedShip): NavigationShipProfile {
  const stats = shipModules.find((module) => module.id === ship.modules.drive)?.stats ?? {};
  return {
    baseSpeed: travelConfig.baseSpeed * (1 + (stats.speed ?? 0) / 100),
    fuelPerDistance: travelConfig.fuelPerLightUnit,
    fuelEfficiency: 1 + (stats.fuelEfficiency ?? 0) / 100,
    maxSpeedFactor: travelConfig.maxSpeedFactor,
    engineDamage: ship.damageZones.includes("aft") ? travelConfig.damagedEngine : 0,
    navigationLevel: 0,
  };
}

function toLocation(sector: SectorCoordinates, system: StarSystem): SystemLocation {
  return {
    systemId: system.id,
    name: system.name,
    generatorVersion: system.generatorVersion,
    sector: { x: sector.x, y: sector.y, z: sector.z },
    localX: system.localX,
    localY: system.localY,
    localZ: system.localZ,
  };
}

function toTripView(row: TripRow): TripView {
  return {
    id: row.id,
    shipId: row.ship_id,
    origin: row.origin,
    destination: row.destination,
    distance: row.route.distance,
    fuelUsed: Number(row.fuel_reserved),
    status: row.status,
    startedAt: iso(row.started_at),
    arrivesAt: iso(row.arrives_at),
    finishedAt: row.finished_at === null ? null : iso(row.finished_at),
  };
}

function toPersisted(row: TripRow): PersistedTravel {
  return {
    id: row.id,
    shipId: row.ship_id,
    actorId: row.player_id,
    startNodeId: row.origin.systemId,
    destinationNodeId: row.destination.systemId,
    route: row.route,
    graphRevision: row.graph_revision,
    fuelReserved: Number(row.fuel_reserved),
    status: row.status,
    startedAt: iso(row.started_at),
  };
}

/** Travel between star systems. Positions, fuel and arrival times are decided by the server only. */
export class TravelService {
  constructor(
    private readonly sql: Sql,
    private readonly galaxy: GalaxyWorldService,
    private readonly ships: PersonalShipService,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async overview(
    playerId: string,
  ): Promise<{ serverTime: string; ships: TravelingShipView[]; log: TripView[] }> {
    const { ships } = await this.ships.overview(playerId);
    await this.ensurePositions(playerId, ships);
    await this.settleArrivals(playerId);
    // One statement, so a concurrent arrival cannot show a ship without trip at its old position.
    const rows = await this.sql<Array<{ kind: string; ship_id: string; data: unknown }>>`
      SELECT 'position' AS kind, ship_id, location AS data FROM ship_positions
        WHERE player_id = ${playerId}
      UNION ALL
      SELECT 'trip', ship_id, to_jsonb(ship_trips) FROM ship_trips
        WHERE player_id = ${playerId} AND status IN ('running', 'paused')`;
    const log = await this.sql<TripRow[]>`SELECT * FROM ship_trips
      WHERE player_id = ${playerId} AND status IN ('completed', 'cancelled')
      ORDER BY finished_at DESC, id LIMIT ${travelConfig.tripLogSize}`;
    return {
      serverTime: this.now().toISOString(),
      ships: ships.map((ship) => {
        const find = (kind: string) =>
          rows.find((row) => row.kind === kind && row.ship_id === ship.id)?.data;
        const trip = find("trip") as TripRow | undefined;
        return {
          shipId: ship.id,
          name: ship.name,
          fuel: ship.fuel,
          maxFuel: ship.maxFuel,
          location: find("position") as SystemLocation,
          trip: trip ? toTripView(trip) : null,
        };
      }),
      log: log.map(toTripView),
    };
  }

  /** Running journeys in the form shown as ship activity. */
  async activities(playerId: string): Promise<Map<string, NonNullable<ManagedShip["activity"]>>> {
    const { ships } = await this.overview(playerId);
    const now = this.now().getTime();
    return new Map(
      ships.flatMap(({ shipId, trip }) => {
        if (!trip) return [];
        const start = Date.parse(trip.startedAt);
        const share = (now - start) / Math.max(1, Date.parse(trip.arrivesAt) - start);
        const progress = Math.round(Math.min(1, Math.max(0, share)) * 100);
        return [[shipId, { label: "Unterwegs", status: "in_progress" as const, progress }]];
      }),
    );
  }

  async preview(
    playerId: string,
    shipId: string,
    sector: SectorCoordinates,
    systemId: string,
  ): Promise<{ graphRevision: string; availableFuel: number; options: TravelOption[] }> {
    const { context } = await this.context(playerId, shipId, sector, systemId);
    return {
      graphRevision: context.graphRevision,
      availableFuel: context.availableFuel,
      options: travelConfig.speedFactors.map((speedFactor) => {
        const route = planRoute(context.graph, {
          startNodeId: context.currentNodeId,
          destinationNodeId: systemId,
          priority: "fastest",
          speedFactor,
          ship: context.ship,
        });
        return {
          speedFactor,
          distance: route.distance,
          durationSeconds: route.durationSeconds,
          fuelRequired: route.fuelRequired,
          affordable: route.fuelRequired <= context.availableFuel,
        };
      }),
    };
  }

  /** Starts a journey. For a travelling ship this changes course or speed from where it is now. */
  async start(input: {
    readonly playerId: string;
    readonly shipId: string;
    readonly sector: SectorCoordinates;
    readonly systemId: string;
    readonly speedFactor: number;
    readonly graphRevision: string;
    readonly idempotencyKey: string;
  }): Promise<StartTravelResult> {
    const destination = toLocation(
      input.sector,
      this.galaxy.getSystem(input.sector, input.systemId),
    );
    const navigation = new NavigationService(
      {
        getContext: async () =>
          (await this.context(input.playerId, input.shipId, input.sector, input.systemId)).context,
      },
      this.store(destination),
      this.now,
    );
    const command: StartTravelInput = {
      actorId: input.playerId,
      shipId: input.shipId,
      destinationNodeId: input.systemId,
      priority: "fastest",
      speedFactor: input.speedFactor,
      graphRevision: input.graphRevision,
      idempotencyKey: input.idempotencyKey,
    };
    try {
      return await navigation.start(command);
    } catch (cause) {
      // A parallel copy of this command may have started the journey after our first lookup.
      const [started] = await this.sql`SELECT 1 FROM ship_trips
        WHERE idempotency_key = ${input.idempotencyKey}`;
      if (!started) throw cause;
      return navigation.start(command);
    }
  }

  /**
   * Refuelling is free until the economy defines prices. Inhabited systems fill the tank,
   * uninhabited ones provide an emergency reserve. Repeating the call has no further effect.
   */
  async refuel(playerId: string, shipId: string): Promise<{ fuel: number; maxFuel: number }> {
    await this.ownedShip(playerId, shipId);
    await this.settleArrivals(playerId);
    return this.sql.begin(async (tx) => {
      const player = await this.lockShip(tx, playerId, shipId);
      const location = await this.lockIdlePosition(tx, playerId, shipId);
      const system = this.galaxy
        .previewSector(location.sector, location.generatorVersion)
        .systems.find((entry) => entry.id === location.systemId);
      const { fuel, maxFuel } = player.ship;
      const target = system?.npcPresence
        ? maxFuel
        : Math.max(fuel, maxFuel * travelConfig.emergencyFuelShare);
      if (target !== fuel) await this.saveFuel(tx, playerId, player.state, shipId, target);
      return { fuel: target, maxFuel };
    });
  }

  /** Cargo can only change hands between ships that are docked in the same system. */
  async assertSameLocation(playerId: string, firstId: string, secondId: string): Promise<void> {
    if (firstId === secondId) return;
    const { ships } = await this.overview(playerId);
    const [first, second] = [firstId, secondId].map((id) =>
      ships.find((ship) => ship.shipId === id),
    );
    if (
      !first ||
      !second ||
      first.trip ||
      second.trip ||
      first.location.systemId !== second.location.systemId
    ) {
      throw new AppError("Both ships must be docked in the same system", 409, "NOT_CO_LOCATED");
    }
  }

  /** Completes due trips. Safe to run in several processes; also covers downtime and logouts. */
  async settleArrivals(playerId?: string): Promise<number> {
    const now = this.now().toISOString();
    const rows = await this.sql`WITH due AS (
        SELECT id FROM ship_trips
        WHERE status = 'running' AND arrives_at <= ${now}
          ${playerId === undefined ? this.sql`` : this.sql`AND player_id = ${playerId}`}
        ORDER BY arrives_at LIMIT 500
        FOR UPDATE ${playerId === undefined ? this.sql`SKIP LOCKED` : this.sql``}
      ), arrived AS (
        UPDATE ship_trips SET status = 'completed', finished_at = arrives_at
        FROM due WHERE ship_trips.id = due.id
        RETURNING ship_trips.*
      ), notified AS (
        INSERT INTO world_events
          (aggregate_type, aggregate_id, event_type, payload, idempotency_key, occurred_at)
        SELECT 'player', arrived.player_id, 'trip.completed', jsonb_build_object(
            'shipName', (SELECT ship->>'name' FROM player_states,
              jsonb_array_elements(player_states.state->'ships') AS ship
              WHERE player_states.player_id::text = arrived.player_id
                AND ship->>'id' = arrived.ship_id),
            'systemId', arrived.destination->>'systemId',
            'systemName', arrived.destination->>'name',
            'sector', arrived.destination->'sector'),
          'trip.completed:' || arrived.id, arrived.arrives_at
        FROM arrived
        ON CONFLICT (idempotency_key) DO NOTHING
      )
      UPDATE ship_positions SET location = arrived.destination, updated_at = arrived.arrives_at
      FROM arrived WHERE ship_positions.ship_id = arrived.ship_id
      RETURNING ship_positions.ship_id`;
    return rows.length;
  }

  private async ownedShip(playerId: string, shipId: string): Promise<ManagedShip> {
    const { ships } = await this.ships.overview(playerId);
    const ship = ships.find((entry) => entry.id === shipId);
    if (!ship) throw new AppError("Ship not found", 404, "SHIP_NOT_FOUND");
    await this.ensurePositions(playerId, ships);
    return ship;
  }

  private async ensurePositions(playerId: string, ships: readonly ManagedShip[]): Promise<void> {
    const known = await this.sql<Array<{ ship_id: string }>>`
      SELECT ship_id FROM ship_positions WHERE player_id = ${playerId}`;
    const missing = ships.filter((ship) => !known.some((row) => row.ship_id === ship.id));
    if (missing.length === 0) return;
    const { systems } = this.galaxy.previewSector(travelConfig.homeSector);
    const home = systems.find((system) => system.npcPresence) ?? systems[0];
    if (!home) throw new Error("The home sector contains no systems");
    const location = JSON.stringify(toLocation(travelConfig.homeSector, home));
    for (const ship of missing) {
      await this.sql`INSERT INTO ship_positions (ship_id, player_id, location, updated_at)
        VALUES (${ship.id}, ${playerId}, ${location}::text::jsonb, ${this.now().toISOString()})
        ON CONFLICT (ship_id) DO NOTHING`;
    }
  }

  private async context(
    playerId: string,
    shipId: string,
    sector: SectorCoordinates,
    systemId: string,
  ): Promise<{ context: NavigationContext }> {
    const destination = toLocation(sector, this.galaxy.getSystem(sector, systemId));
    const ship = await this.ownedShip(playerId, shipId);
    await this.settleArrivals(playerId);
    const [active] = await this.sql<TripRow[]>`SELECT * FROM ship_trips
      WHERE ship_id = ${shipId} AND status IN ('running', 'paused')`;
    if (active?.status === "paused") {
      throw new AppError("The ship is already travelling", 409, "SHIP_IN_TRANSIT");
    }
    const current = active ? interrupted(active, this.now().getTime()) : null;
    const [position] = await this.sql<Array<{ location: SystemLocation }>>`
      SELECT location FROM ship_positions WHERE ship_id = ${shipId} AND player_id = ${playerId}`;
    if (!position) throw new AppError("Ship not found", 404, "SHIP_NOT_FOUND");
    const origin = current?.location ?? position.location;
    if (origin.systemId === destination.systemId) {
      throw new AppError("The ship is already in this system", 409, "ALREADY_AT_DESTINATION");
    }
    const node = (location: SystemLocation) => ({
      id: location.systemId,
      x: location.localX,
      y: location.localY,
      z: location.localZ,
    });
    const profile = shipProfile(ship);
    return {
      context: {
        graph: {
          nodes: [node(origin), node(destination)],
          edges: [
            {
              from: origin.systemId,
              to: destination.systemId,
              // Overlapping systems still need a positive distance.
              distance: Math.max(0.001, distanceBetween(origin, destination)),
              fuelMultiplier: 1,
              hazard: 0,
            },
          ],
        },
        graphRevision: createHash("sha256")
          .update(JSON.stringify([travelConfig, origin.systemId, destination.systemId, profile]))
          .digest("hex"),
        currentNodeId: origin.systemId,
        availableFuel: roundFuel(ship.fuel + (current?.unused ?? 0)),
        ship: profile,
      },
    };
  }

  private store(destination: SystemLocation): TravelStore {
    const find = async (sql: Sql | TransactionSql, key: string, fingerprint: string) => {
      const [row] = await sql<TripRow[]>`SELECT * FROM ship_trips WHERE idempotency_key = ${key}`;
      if (!row) return null;
      if (row.request_fingerprint !== fingerprint) {
        throw new AppError(
          "Idempotency key was already used for a different journey",
          409,
          "IDEMPOTENCY_CONFLICT",
        );
      }
      return toPersisted(row);
    };
    return {
      findByIdempotencyKey: (key, fingerprint) => find(this.sql, key, fingerprint),
      createOrGet: ({ idempotencyKey, requestFingerprint, trip }) =>
        this.sql.begin(async (tx) => {
          // The player row serialises all journeys and fuel changes of this player.
          const player = await this.lockShip(tx, trip.actorId, trip.shipId);
          const previous = await find(tx, idempotencyKey, requestFingerprint);
          if (previous) return { trip: previous, replayed: true };
          const [mining] = await tx`SELECT 1 FROM mining_operations
            WHERE ship_id = ${trip.shipId} AND status = 'running'`;
          if (mining) {
            throw new AppError("Stop mining before starting a journey", 409, "SHIP_BUSY");
          }
          const [crafting] = await tx`SELECT 1 FROM crafting_jobs
            WHERE ship_id = ${trip.shipId} AND status = 'running' AND place = 'station'`;
          if (crafting) {
            throw new AppError("The station is still crafting for this ship", 409, "SHIP_BUSY");
          }
          const { origin, unused } = await this.lockDeparture(tx, trip);
          if (origin.systemId !== trip.startNodeId) {
            throw new AppError(
              "Navigation conditions changed; calculate the route again",
              409,
              "ROUTE_STALE",
            );
          }
          const availableFuel = roundFuel(player.ship.fuel + unused);
          if (availableFuel < trip.fuelReserved) {
            throw new AppError("Insufficient fuel", 409, "INSUFFICIENT_FUEL");
          }
          await this.saveFuel(
            tx,
            trip.actorId,
            player.state,
            trip.shipId,
            availableFuel - trip.fuelReserved,
          );
          const arrivesAt = new Date(
            new Date(trip.startedAt).getTime() + trip.route.durationSeconds * 1_000,
          ).toISOString();
          const [row] = await tx<TripRow[]>`INSERT INTO ship_trips
            (id, idempotency_key, request_fingerprint, ship_id, player_id, origin, destination,
             route, graph_revision, fuel_reserved, status, started_at, arrives_at)
            VALUES (${randomUUID()}::uuid, ${idempotencyKey}, ${requestFingerprint},
              ${trip.shipId}, ${trip.actorId}, ${JSON.stringify(origin)}::text::jsonb,
              ${JSON.stringify(destination)}::text::jsonb,
              ${JSON.stringify(trip.route)}::text::jsonb, ${trip.graphRevision},
              ${trip.fuelReserved}, 'running', ${trip.startedAt}, ${arrivesAt})
            RETURNING *`;
          if (!row) throw new Error("Journey was not persisted");
          return { trip: toPersisted(row), replayed: false };
        }),
    };
  }

  private async lockShip(
    tx: TransactionSql,
    playerId: string,
    shipId: string,
  ): Promise<{ state: Record<string, unknown>; ship: { fuel: number; maxFuel: number } }> {
    const [row] = await tx<StoredPlayerState[]>`SELECT state FROM player_states
      WHERE player_id = ${playerId} FOR UPDATE`;
    const ships = (row?.state.ships ?? []) as ManagedShip[];
    const ship = ships.find((entry) => entry.id === shipId);
    if (!row || !ship) throw new AppError("Ship not found", 404, "SHIP_NOT_FOUND");
    return { state: row.state, ship };
  }

  /** Ends a running journey where the ship is now, so that the next one can start from there. */
  private async lockDeparture(
    tx: TransactionSql,
    trip: Omit<PersistedTravel, "id">,
  ): Promise<{ origin: SystemLocation; unused: number }> {
    const [active] = await tx<TripRow[]>`SELECT * FROM ship_trips
      WHERE ship_id = ${trip.shipId} AND status = 'running' FOR UPDATE`;
    if (!active) {
      const origin = await this.lockIdlePosition(tx, trip.actorId, trip.shipId);
      return { origin, unused: 0 };
    }
    const current = interrupted(active, Date.parse(trip.startedAt));
    if (current.arrived || current.location.systemId !== trip.startNodeId) {
      throw new AppError(
        "Navigation conditions changed; calculate the route again",
        409,
        "ROUTE_STALE",
      );
    }
    await tx`UPDATE ship_trips SET status = 'cancelled', fuel_reserved = ${current.consumed},
      finished_at = ${trip.startedAt} WHERE id = ${active.id}::uuid`;
    return { origin: current.location, unused: current.unused };
  }

  /** Locks trips before positions, in the same order as settleArrivals. */
  private async lockIdlePosition(
    tx: TransactionSql,
    playerId: string,
    shipId: string,
  ): Promise<SystemLocation> {
    const [active] = await tx`SELECT id FROM ship_trips
      WHERE ship_id = ${shipId} AND status IN ('running', 'paused') FOR UPDATE`;
    if (active) throw new AppError("The ship is already travelling", 409, "SHIP_IN_TRANSIT");
    const [position] = await tx<Array<{ location: SystemLocation }>>`SELECT location
      FROM ship_positions WHERE ship_id = ${shipId} AND player_id = ${playerId} FOR UPDATE`;
    if (!position) throw new AppError("Ship not found", 404, "SHIP_NOT_FOUND");
    return position.location;
  }

  private async saveFuel(
    tx: TransactionSql,
    playerId: string,
    state: Record<string, unknown>,
    shipId: string,
    fuel: number,
  ): Promise<void> {
    const update = (ship: ManagedShip) =>
      ship.id === shipId ? { ...ship, fuel: roundFuel(fuel) } : ship;
    const next: Record<string, unknown> = {
      ...state,
      ships: (state.ships as ManagedShip[]).map(update),
      ...(state.personalShip ? { personalShip: update(state.personalShip as ManagedShip) } : {}),
    };
    // Raising the version makes concurrent optimistic ship changes reload the new fuel level.
    await tx`UPDATE player_states SET state = ${JSON.stringify(next)}::text::jsonb,
      version = version + 1, updated_at = now() WHERE player_id = ${playerId}`;
  }
}
