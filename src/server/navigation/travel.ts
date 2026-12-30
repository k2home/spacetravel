import { createHash, randomInt, randomUUID } from "node:crypto";
import type { Sql, TransactionSql } from "postgres";
import {
  attackChance,
  combatConfig,
  createEncounter,
  dangerOf,
  type Danger,
} from "../combat/rules.js";
import { AppError } from "../errors.js";
import type { ManagedShip, PersonalShipService } from "../ships/service.js";
import { defaultFleetRules, shipModules, type Fleet, type FleetRules } from "../ships/service.js";
import type { SectorCoordinates, StarSystem } from "../world/generator.js";
import type { GalaxyWorldService } from "../world/service.js";
import { leaveConvoy, lockConvoy, passOnAttack, resumeTrips } from "./convoy.js";
import {
  fuelAfterStop,
  payFuel,
  planJourney,
  planLeg,
  roundFuel,
  suggestStops,
  type JourneyOptions,
  type JourneyPlan,
  type Traveller,
} from "./journey.js";
import type { NavigationShipProfile } from "./planner.js";
import { distanceBetween, positionOnRoute, travelConfig, type SystemLocation } from "./space.js";

export { distanceBetween, positionOnRoute, travelConfig, type SystemLocation } from "./space.js";

type TripStatus = "running" | "paused" | "completed" | "cancelled";

export interface SystemReference {
  readonly sector: SectorCoordinates;
  readonly systemId: string;
}

/** What a command covers besides ship and destination. */
export interface RouteOptions {
  /** Moves all ships of this fleet instead of a single ship. */
  readonly fleetId?: string | undefined;
  /** Stops before the destination. */
  readonly stops?: readonly SystemReference[] | undefined;
  readonly refuel?: boolean | undefined;
}

export interface TripView {
  readonly id: string;
  readonly shipId: string;
  readonly origin: SystemLocation;
  readonly destination: SystemLocation;
  readonly distance: number;
  readonly fuelUsed: number;
  readonly status: TripStatus;
  readonly startedAt: string;
  readonly arrivesAt: string;
  /** The ship was attacked at this time and waits for a decision. */
  readonly pausedAt: string | null;
  /** Arrival, or the moment of a course change for cancelled journeys. */
  readonly finishedAt: string | null;
  /** Remaining stops after `destination`, the last one is the final destination. */
  readonly stops: readonly SystemLocation[];
  readonly finalArrivesAt: string;
  readonly refuel: boolean;
  readonly speedFactor: number;
  readonly convoyId: string | null;
  readonly fleetId: string | null;
  /** Waits for a command because another ship of the fleet was lost. */
  readonly halted: boolean;
}

export interface StartedTrip {
  readonly id: string;
  readonly shipId: string;
  readonly fuelReserved: number;
  readonly startedAt: string;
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
  readonly ships: ReadonlyArray<{ readonly shipId: string; readonly fuelRequired: number }>;
  readonly legs: ReadonlyArray<{
    readonly name: string;
    readonly distance: number;
    readonly durationSeconds: number;
  }>;
}

export interface FleetView {
  readonly id: string;
  readonly name: string;
  readonly shipIds: readonly string[];
  readonly leaderShipId: string | null;
  readonly rules: FleetRules;
}

type PlannedStop = SystemLocation & { readonly durationSeconds: number };

interface TripRow {
  id: string;
  ship_id: string;
  player_id: string;
  request_fingerprint: string;
  origin: SystemLocation;
  destination: SystemLocation;
  route: { readonly distance: number };
  graph_revision: string;
  fuel_reserved: number;
  status: TripStatus;
  started_at: Date | string;
  arrives_at: Date | string;
  finished_at: Date | string | null;
  paused_at: Date | string | null;
  stops: PlannedStop[];
  refuel: boolean;
  speed_factor: number;
  convoy_id: string | null;
  fleet_id: string | null;
  halted: boolean;
}

/** Where a command starts and what the ships have left. */
interface Departure {
  readonly origin: SystemLocation;
  readonly active: readonly TripRow[];
  readonly unused: ReadonlyMap<string, number>;
  /** Changes with every journey and every section, so an outdated preview is noticed. */
  readonly revision: string;
}

interface PlayerState extends Record<string, unknown> {
  readonly ships: ManagedShip[];
  readonly fleets?: Fleet[];
}

/** Not predictable for players, unlike Math.random. */
export const secureRandom = () => randomInt(2 ** 32) / 2 ** 32;

const iso = (value: Date | string) => new Date(value).toISOString();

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
    location: positionOnRoute(row.convoy_id ?? row.id, row.origin, row.destination, progress),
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

export function toLocation(sector: SectorCoordinates, system: StarSystem): SystemLocation {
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

function withoutDuration(stop: PlannedStop): SystemLocation {
  const { systemId, name, generatorVersion, sector, localX, localY, localZ } = stop;
  return { systemId, name, generatorVersion, sector, localX, localY, localZ };
}

function toTripView(row: TripRow): TripView {
  const rest = row.stops.reduce((sum, stop) => sum + stop.durationSeconds, 0);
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
    pausedAt: row.paused_at === null ? null : iso(row.paused_at),
    finishedAt: row.finished_at === null ? null : iso(row.finished_at),
    stops: row.stops.map(withoutDuration),
    finalArrivesAt: new Date(new Date(row.arrives_at).getTime() + rest * 1_000).toISOString(),
    refuel: row.refuel,
    speedFactor: Number(row.speed_factor),
    convoyId: row.convoy_id,
    fleetId: row.fleet_id,
    halted: row.halted,
  };
}

const toStarted = (row: TripRow): StartedTrip => ({
  id: row.id,
  shipId: row.ship_id,
  fuelReserved: Number(row.fuel_reserved),
  startedAt: iso(row.started_at),
});

/** The ships a command moves, the leader first. */
function selectShips(
  ships: readonly ManagedShip[],
  fleets: readonly Fleet[],
  shipId: string,
  fleetId: string | undefined,
): { ships: ManagedShip[]; fleet: Fleet | null } {
  if (fleetId === undefined) {
    const ship = ships.find((entry) => entry.id === shipId);
    if (!ship) throw new AppError("Ship not found", 404, "SHIP_NOT_FOUND");
    return { ships: [ship], fleet: null };
  }
  const fleet = fleets.find((entry) => entry.id === fleetId);
  if (!fleet) throw new AppError("Fleet not found", 404, "FLEET_NOT_FOUND");
  const members = ships
    .filter((ship) => fleet.shipIds.includes(ship.id))
    .sort((left, right) => right.maxHull - left.maxHull || left.id.localeCompare(right.id));
  if (members.length === 0) throw new AppError("The fleet has no ships", 409, "FLEET_EMPTY");
  return { ships: members, fleet };
}

const toTraveller = (ship: ManagedShip, unused = 0): Traveller => ({
  id: ship.id,
  fuel: roundFuel(ship.fuel + unused),
  maxFuel: ship.maxFuel,
  profile: shipProfile(ship),
});

/** Travel between star systems. Positions, fuel and arrival times are decided by the server only. */
export class TravelService {
  constructor(
    private readonly sql: Sql,
    private readonly galaxy: GalaxyWorldService,
    private readonly ships: PersonalShipService,
    private readonly now: () => Date = () => new Date(),
    /** Decides about attacks. Between 0 and 1, like Math.random. */
    private readonly random: () => number = secureRandom,
  ) {}

  async overview(playerId: string): Promise<{
    serverTime: string;
    ships: TravelingShipView[];
    fleets: FleetView[];
    log: TripView[];
  }> {
    // Stops on the way can change the fuel, so the ships are read afterwards.
    await this.settleArrivals(playerId);
    const { ships, fleets } = await this.ships.overview(playerId);
    await this.ensurePositions(playerId, ships);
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
      fleets: fleets.map(({ id, name, shipIds, leaderShipId, rules }) => ({
        id,
        name,
        shipIds,
        leaderShipId,
        rules: rules ?? defaultFleetRules,
      })),
      log: log.map(toTripView),
    };
  }

  /** Running journeys in the form shown as ship activity. */
  async activities(playerId: string): Promise<Map<string, NonNullable<ManagedShip["activity"]>>> {
    const { ships } = await this.overview(playerId);
    const serverTime = this.now().getTime();
    return new Map(
      ships.flatMap(({ shipId, trip }) => {
        if (!trip) return [];
        const now = trip.pausedAt === null ? serverTime : Date.parse(trip.pausedAt);
        const start = Date.parse(trip.startedAt);
        const share = (now - start) / Math.max(1, Date.parse(trip.arrivesAt) - start);
        const progress = Math.round(Math.min(1, Math.max(0, share)) * 100);
        return [
          [
            shipId,
            {
              label: trip.halted
                ? "Angehalten"
                : trip.pausedAt
                  ? "Von Piraten angehalten"
                  : "Unterwegs",
              status: "in_progress" as const,
              progress,
            },
          ],
        ];
      }),
    );
  }

  /** `options` belong to normal speed and faster ones, all for the whole route. */
  async preview(
    playerId: string,
    shipId: string,
    sector: SectorCoordinates,
    systemId: string,
    routeOptions: RouteOptions = {},
  ): Promise<{
    graphRevision: string;
    availableFuel: number;
    risk: { danger: Danger; attackChance: number };
    options: TravelOption[];
    /** Route with added refuelling stops if the fuel does not suffice otherwise. */
    suggestion: SystemLocation[] | null;
  }> {
    const { fleetId, refuel = false } = routeOptions;
    await this.settleArrivals(playerId);
    const all = await this.ships.overview(playerId);
    const { ships, fleet } = selectShips(all.ships, all.fleets, shipId, fleetId);
    await this.ensurePositions(playerId, all.ships);
    const stops = this.route(sector, systemId, routeOptions);
    const ids = ships.map((ship) => ship.id);
    const departure = this.departure(
      ids,
      await this.sql<TripRow[]>`SELECT * FROM ship_trips
        WHERE ship_id = ANY(${ids}::text[]) AND status IN ('running', 'paused') ORDER BY id`,
      await this.sql<Array<{ location: SystemLocation }>>`SELECT location FROM ship_positions
        WHERE ship_id = ANY(${ids}::text[])`,
      this.now().getTime(),
    );
    if (departure.origin.systemId === stops[0]!.systemId) {
      throw new AppError("The ship is already in this system", 409, "ALREADY_AT_DESTINATION");
    }
    const travellers = ships.map((ship) => toTraveller(ship, departure.unused.get(ship.id)));
    const shareFuel = (fleet?.rules ?? defaultFleetRules).shareFuel && ships.length > 1;
    const inhabited = (location: SystemLocation) => this.isInhabited(location);
    const plans = travelConfig.speedFactors.map((speedFactor) => ({
      speedFactor,
      plan: planJourney(
        travellers,
        departure.origin,
        stops,
        { speedFactor, refuel, shareFuel },
        inhabited,
      ),
    }));
    const suggestion = plans[0]!.plan.affordable
      ? null
      : suggestStops(travellers, departure.origin, stops, shareFuel, inhabited, (from, to, reach) =>
          this.inhabitedNear(from, to, reach),
        );
    return {
      graphRevision: this.revision(departure, stops, travellers, refuel, shareFuel),
      availableFuel: roundFuel(travellers.reduce((sum, ship) => sum + ship.fuel, 0)),
      risk: await this.routeRisk(ids, stops, plans[0]!.plan),
      options: plans.map(({ speedFactor, plan }) => ({
        speedFactor,
        distance: Number(plan.legs.reduce((sum, leg) => sum + leg.distance, 0).toFixed(3)),
        durationSeconds: plan.legs.reduce((sum, leg) => sum + leg.durationSeconds, 0),
        fuelRequired: roundFuel([...plan.fuel.values()].reduce((sum, value) => sum + value, 0)),
        affordable: plan.affordable,
        ships: ids.map((id) => ({ shipId: id, fuelRequired: plan.fuel.get(id)! })),
        legs: plan.legs.map((leg, index) => ({
          name: stops[index]!.name,
          distance: leg.distance,
          durationSeconds: leg.durationSeconds,
        })),
      })),
      suggestion: suggestion && suggestion.length > stops.length ? suggestion : null,
    };
  }

  /**
   * Starts a journey of a ship or a fleet. For travelling ships this changes course, stops or
   * speed from where they are now.
   */
  async start(
    input: {
      readonly playerId: string;
      readonly shipId: string;
      readonly sector: SectorCoordinates;
      readonly systemId: string;
      readonly speedFactor: number;
      readonly graphRevision: string;
      readonly idempotencyKey: string;
    } & RouteOptions,
  ): Promise<{ trip: StartedTrip; replayed: boolean }> {
    const { playerId, shipId, fleetId, speedFactor, graphRevision, idempotencyKey } = input;
    const refuel = input.refuel ?? false;
    const stops = this.route(input.sector, input.systemId, input);
    const fingerprint = JSON.stringify([
      playerId,
      fleetId ?? shipId,
      stops.map((stop) => stop.systemId),
      refuel,
      speedFactor,
      graphRevision,
    ]);
    const find = async (sql: Sql | TransactionSql) => {
      const [row] = await sql<TripRow[]>`SELECT * FROM ship_trips
        WHERE idempotency_key = ${idempotencyKey}`;
      if (row && row.request_fingerprint !== fingerprint) {
        throw new AppError(
          "Idempotency key was already used for a different journey",
          409,
          "IDEMPOTENCY_CONFLICT",
        );
      }
      return row ? { trip: toStarted(row), replayed: true } : null;
    };
    const previous = await find(this.sql);
    if (previous) return previous;
    const all = await this.ships.overview(playerId);
    await this.ensurePositions(playerId, all.ships);
    await this.settleArrivals(playerId);
    return this.sql.begin(async (tx) => {
      // The player row serialises all journeys and fuel changes of this player.
      const state = await this.lockPlayer(tx, playerId);
      const started = await find(tx);
      if (started) return started;
      const { ships, fleet } = selectShips(state.ships, state.fleets ?? [], shipId, fleetId);
      const ids = ships.map((ship) => ship.id);
      const now = this.now();
      // Trips before positions, in the same order as settleArrivals.
      const active = await tx<TripRow[]>`SELECT * FROM ship_trips
        WHERE ship_id = ANY(${ids}::text[]) AND status IN ('running', 'paused')
        ORDER BY id FOR UPDATE`;
      const positions = await tx<Array<{ location: SystemLocation }>>`SELECT location
        FROM ship_positions WHERE ship_id = ANY(${ids}::text[]) ORDER BY ship_id FOR UPDATE`;
      const departure = this.departure(ids, active, positions, now.getTime());
      const travellers = ships.map((ship) => toTraveller(ship, departure.unused.get(ship.id)));
      const shareFuel = (fleet?.rules ?? defaultFleetRules).shareFuel && ships.length > 1;
      if (this.revision(departure, stops, travellers, refuel, shareFuel) !== graphRevision) {
        throw new AppError(
          "Navigation conditions changed; calculate the route again",
          409,
          "ROUTE_STALE",
        );
      }
      if (!(speedFactor >= 0.75 && speedFactor <= travelConfig.maxSpeedFactor)) {
        throw new AppError(
          "Requested speed factor is outside the ship's supported range",
          409,
          "ROUTE_UNAVAILABLE",
        );
      }
      await this.assertNotBusy(tx, ids);
      const options = { speedFactor, refuel, shareFuel };
      const plan = planJourney(travellers, departure.origin, stops, options, (location) =>
        this.isInhabited(location),
      );
      if (!plan.affordable) throw new AppError("Insufficient fuel", 409, "INSUFFICIENT_FUEL");
      await this.endActiveTrips(tx, playerId, state, departure.active, fleetId ?? null, now);
      const rows = await this.startLeg(tx, {
        playerId,
        state,
        travellers,
        origin: departure.origin,
        stops: stops.map((stop, index) => ({
          ...stop,
          durationSeconds: plan.legs[index]!.durationSeconds,
        })),
        options,
        convoyId: fleet && ships.length > 1 ? randomUUID() : null,
        fleetId: fleet && ships.length > 1 ? fleet.id : null,
        startedAt: now,
        key: idempotencyKey,
        fingerprint,
        revision: graphRevision,
      });
      if (!rows) throw new AppError("Insufficient fuel", 409, "INSUFFICIENT_FUEL");
      return { trip: toStarted(rows[0]!), replayed: false };
    });
  }

  /** Continues the journey of ships that stopped after the loss of another ship. */
  async resume(playerId: string, shipId: string): Promise<void> {
    await this.sql.begin(async (tx) => {
      await this.lockPlayer(tx, playerId);
      const [trip] = await tx<TripRow[]>`SELECT * FROM ship_trips
        WHERE ship_id = ${shipId} AND player_id = ${playerId} AND status = 'paused' AND halted
        FOR UPDATE`;
      if (!trip) return;
      await resumeTrips(
        tx,
        trip.convoy_id
          ? await lockConvoy(tx, trip.convoy_id)
          : [{ ...trip, paused_at: trip.paused_at! }],
        this.now(),
      );
    });
  }

  /** Assigns a ship to a fleet or removes it. In flight it leaves the common journey. */
  async changeFleet(
    playerId: string,
    fleetId: string,
    shipId: string,
    assigned: boolean,
  ): Promise<Fleet> {
    await this.settleArrivals(playerId);
    const [fight] = await this.sql`SELECT 1 FROM ship_trips
      WHERE ship_id = ${shipId} AND player_id = ${playerId} AND convoy_id IS NOT NULL
        AND status = 'paused' AND NOT halted`;
    if (fight) throw new AppError("Pirates have stopped the ship", 409, "SHIP_UNDER_ATTACK");
    const fleet = assigned
      ? await this.ships.assign(playerId, fleetId, shipId)
      : await this.ships.unassign(playerId, fleetId, shipId);
    await this.sql.begin(async (tx) => {
      const state = await this.lockPlayer(tx, playerId);
      const [trip] = await tx<TripRow[]>`SELECT * FROM ship_trips
        WHERE ship_id = ${shipId} AND player_id = ${playerId} AND convoy_id IS NOT NULL
          AND status IN ('running', 'paused')`;
      if (
        !trip ||
        (state.fleets ?? []).some(
          (entry) => entry.id === trip.fleet_id && entry.shipIds.includes(shipId),
        )
      )
        return;
      await leaveConvoy(tx, shipId, this.now(), true);
      await this.notifyDeviation(tx, playerId, state, trip, this.now());
    });
    return fleet;
  }

  /**
   * Refuelling is free until the economy defines prices. Inhabited systems fill the tank,
   * uninhabited ones provide an emergency reserve. Repeating the call has no further effect.
   */
  async refuel(playerId: string, shipId: string): Promise<{ fuel: number; maxFuel: number }> {
    await this.ensurePositions(playerId, (await this.ships.overview(playerId)).ships);
    await this.settleArrivals(playerId);
    return this.sql.begin(async (tx) => {
      const state = await this.lockPlayer(tx, playerId);
      const { ships } = selectShips(state.ships, [], shipId, undefined);
      const location = await this.lockIdlePosition(tx, playerId, shipId);
      const { fuel, maxFuel } = ships[0]!;
      const target = fuelAfterStop({ fuel, maxFuel }, this.isInhabited(location));
      if (target !== fuel) await this.saveFuel(tx, playerId, state, new Map([[shipId, target]]));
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

  /** The player's ships that are docked in a system. Call it with the player row locked. */
  async shipsInSystem(tx: TransactionSql, playerId: string, systemId: string) {
    const rows = await tx<Array<{ ship_id: string }>>`SELECT position.ship_id
      FROM ship_positions position
      JOIN player_states player ON player.player_id::text = position.player_id
      WHERE position.player_id = ${playerId} AND position.location->>'systemId' = ${systemId}
        AND EXISTS (SELECT 1 FROM jsonb_array_elements(player.state->'ships') AS ship
          WHERE ship->>'id' = position.ship_id)
        AND NOT EXISTS (SELECT 1 FROM ship_trips trip
          WHERE trip.ship_id = position.ship_id AND trip.status IN ('running', 'paused'))
      ORDER BY position.ship_id`;
    return rows.map((row) => row.ship_id);
  }

  /** Completes due trips. Safe to run in several processes; also covers downtime and logouts. */
  async settleArrivals(playerId?: string): Promise<number> {
    // First, because the last section of a route is an ordinary journey that may be due as well.
    const advanced = await this.advanceJourneys(playerId);
    await this.settleAttacks(playerId);
    const now = this.now().toISOString();
    const rows = await this.sql`WITH due AS (
        SELECT id FROM ship_trips
        WHERE status = 'running' AND arrives_at <= ${now}
          AND convoy_id IS NULL AND stops = '[]'::jsonb
          AND NOT EXISTS (SELECT 1 FROM ship_encounters encounter
            WHERE encounter.trip_id = ship_trips.id AND encounter.status = 'pending')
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
    return rows.length + advanced;
  }

  /** Attacks, stops and arrivals of fleets and of routes with several stops, player by player. */
  private async advanceJourneys(playerId?: string): Promise<number> {
    const due = await this.sql<Array<{ player_id: string }>>`SELECT DISTINCT trip.player_id
      FROM ship_trips trip
      LEFT JOIN ship_encounters encounter
        ON encounter.trip_id = trip.id AND encounter.status = 'pending'
      WHERE trip.status = 'running' AND (trip.convoy_id IS NOT NULL OR trip.stops <> '[]'::jsonb)
        AND LEAST(trip.arrives_at, encounter.starts_at) <= ${this.now().toISOString()}
        ${playerId === undefined ? this.sql`` : this.sql`AND trip.player_id = ${playerId}`}
      ORDER BY trip.player_id LIMIT 500`;
    let arrivals = 0;
    for (const { player_id: id } of due) {
      arrivals += await this.sql.begin(async (tx) => {
        // Another process that already works on this player handles everything that is due.
        const [player] = await tx`SELECT 1 FROM player_states WHERE player_id = ${id}
          FOR UPDATE ${playerId === undefined ? tx`SKIP LOCKED` : tx``}`;
        if (!player) return 0;
        let count = 0;
        // After a downtime several sections can be due one after the other.
        for (;;) {
          const arrived = await this.nextEvent(tx, id);
          if (arrived === null) return count;
          count += arrived;
        }
      });
    }
    return arrivals;
  }

  /** Handles the earliest due event. Returns the number of arrived ships, null if none is due. */
  private async nextEvent(tx: TransactionSql, playerId: string): Promise<number | null> {
    const now = this.now().toISOString();
    const [event] = await tx<Array<TripRow & { encounter_id: string | null; starts_at: Date }>>`
      SELECT trip.*, encounter.id AS encounter_id, encounter.starts_at FROM ship_trips trip
      LEFT JOIN ship_encounters encounter
        ON encounter.trip_id = trip.id AND encounter.status = 'pending'
      WHERE trip.player_id = ${playerId} AND trip.status = 'running'
        AND (trip.convoy_id IS NOT NULL OR trip.stops <> '[]'::jsonb)
        AND LEAST(trip.arrives_at, encounter.starts_at) <= ${now}
      ORDER BY LEAST(trip.arrives_at, encounter.starts_at), trip.id LIMIT 1`;
    if (!event) return null;
    const trips = await tx<TripRow[]>`SELECT * FROM ship_trips
      WHERE status = 'running' AND (id = ${event.id}::uuid OR convoy_id = ${event.convoy_id}::uuid)
      ORDER BY id FOR UPDATE`;
    const ids = trips.map((trip) => trip.id);
    const { ships, fleets = [] } = await this.lockPlayer(tx, playerId);
    const members = ships
      .filter((ship) => trips.some((trip) => trip.ship_id === ship.id))
      .sort((left, right) => right.maxHull - left.maxHull || left.id.localeCompare(right.id));
    const fleet = fleets.find((entry) => entry.id === event.fleet_id);
    const name = (trips.length > 1 && fleet?.name) || (members[0]?.name ?? "");
    if (event.encounter_id !== null) {
      const at = iso(event.starts_at);
      await tx`UPDATE ship_trips SET status = 'paused', paused_at = ${at}
        WHERE id = ANY(${ids}::uuid[])`;
      await tx`UPDATE ship_encounters SET status = 'waiting'
        WHERE id = ${event.encounter_id}::uuid`;
      await this.notify(tx, playerId, "encounter.started", event.encounter_id, at, {
        shipName: name,
        place: event.destination,
      });
      return 0;
    }
    const at = iso(event.arrives_at);
    await tx`UPDATE ship_trips SET status = 'completed', finished_at = arrives_at
      WHERE id = ANY(${ids}::uuid[])`;
    await tx`UPDATE ship_positions SET location = ${JSON.stringify(event.destination)}::text::jsonb,
      updated_at = ${at} WHERE ship_id = ANY(${trips.map((trip) => trip.ship_id)}::text[])`;
    if (event.stops.length > 0) {
      const inhabited = this.isInhabited(event.destination);
      const travellers = members.map((ship) =>
        toTraveller(event.refuel ? { ...ship, fuel: fuelAfterStop(ship, inhabited) } : ship),
      );
      const rows = await this.startLeg(tx, {
        playerId,
        state: await this.lockPlayer(tx, playerId),
        travellers,
        origin: event.destination,
        stops: event.stops,
        options: {
          speedFactor: Number(event.speed_factor),
          refuel: event.refuel,
          shareFuel: trips.length > 1 && (fleet?.rules ?? defaultFleetRules).shareFuel,
        },
        convoyId: event.convoy_id,
        fleetId: event.fleet_id,
        startedAt: new Date(event.arrives_at),
        key: "leg:" + event.id,
        fingerprint: event.request_fingerprint,
        revision: event.graph_revision,
      });
      if (rows) return trips.length;
    }
    await this.notify(
      tx,
      playerId,
      event.stops.length > 0 ? "trip.halted" : "trip.completed",
      event.id,
      at,
      { shipName: name, place: event.destination },
    );
    return trips.length;
  }

  /** Stops ships whose attack is due. They wait for a decision, also while the owner is offline. */
  private async settleAttacks(playerId?: string): Promise<void> {
    const now = this.now().toISOString();
    await this.sql`WITH due AS (
        SELECT trip.id, encounter.id AS encounter_id, encounter.starts_at
        FROM ship_trips trip JOIN ship_encounters encounter ON encounter.trip_id = trip.id
        WHERE trip.status = 'running' AND encounter.status = 'pending'
          AND trip.convoy_id IS NULL AND trip.stops = '[]'::jsonb
          AND encounter.starts_at <= ${now}
          ${playerId === undefined ? this.sql`` : this.sql`AND trip.player_id = ${playerId}`}
        ORDER BY encounter.starts_at LIMIT 500
        FOR UPDATE OF trip ${playerId === undefined ? this.sql`SKIP LOCKED` : this.sql``}
      ), stopped AS (
        UPDATE ship_trips SET status = 'paused', paused_at = due.starts_at
        FROM due WHERE ship_trips.id = due.id AND ship_trips.status = 'running'
        RETURNING ship_trips.*, due.encounter_id
      ), notified AS (
        INSERT INTO world_events
          (aggregate_type, aggregate_id, event_type, payload, idempotency_key, occurred_at)
        SELECT 'player', stopped.player_id, 'encounter.started', jsonb_build_object(
            'shipName', (SELECT ship->>'name' FROM player_states,
              jsonb_array_elements(player_states.state->'ships') AS ship
              WHERE player_states.player_id::text = stopped.player_id
                AND ship->>'id' = stopped.ship_id),
            'systemId', stopped.destination->>'systemId',
            'systemName', stopped.destination->>'name',
            'sector', stopped.destination->'sector'),
          'encounter.started:' || stopped.encounter_id, stopped.paused_at
        FROM stopped
        ON CONFLICT (idempotency_key) DO NOTHING
      )
      UPDATE ship_encounters SET status = 'waiting'
      FROM stopped WHERE ship_encounters.id = stopped.encounter_id`;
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

  private route(
    sector: SectorCoordinates,
    systemId: string,
    { stops = [] }: RouteOptions,
  ): SystemLocation[] {
    const route = [...stops, { sector, systemId }].map((stop) =>
      toLocation(stop.sector, this.galaxy.getSystem(stop.sector, stop.systemId)),
    );
    if (
      route.length > travelConfig.maxStops ||
      route.some((stop, index) => stop.systemId === route[index - 1]?.systemId)
    ) {
      throw new AppError("Invalid stops", 400, "VALIDATION_FAILED");
    }
    return route;
  }

  private isInhabited(location: SystemLocation): boolean {
    return this.galaxy
      .previewSector(location.sector, location.generatorVersion)
      .systems.some((entry) => entry.id === location.systemId && entry.npcPresence);
  }

  /** Inhabited systems around the farthest point in reach on the way to the destination. */
  private inhabitedNear(from: SystemLocation, to: SystemLocation, reach: number): SystemLocation[] {
    const share = reach / distanceBetween(from, to);
    // The second point covers the case that the first sector only has systems beyond the range.
    const sectors = [share, share / 2].map(
      (progress) => positionOnRoute("", from, to, progress).sector,
    );
    return sectors.flatMap((sector) =>
      this.galaxy
        .previewSector(sector)
        .systems.filter((system) => system.npcPresence && system.id !== to.systemId)
        .map((system) => toLocation(sector, system)),
    );
  }

  /** All ships must start from the same place, docked or in the same formation. */
  private departure(
    shipIds: readonly string[],
    active: readonly TripRow[],
    positions: ReadonlyArray<{ location: SystemLocation }>,
    at: number,
  ): Departure {
    const scattered = () =>
      new AppError("The ships of the fleet are at different places", 409, "FLEET_SCATTERED");
    const [trip] = active;
    if (!trip) {
      const origin = positions[0]?.location;
      if (!origin || positions.length !== shipIds.length) {
        throw new AppError("Ship not found", 404, "SHIP_NOT_FOUND");
      }
      if (positions.some(({ location }) => location.systemId !== origin.systemId)) {
        throw scattered();
      }
      return { origin, active, unused: new Map(), revision: origin.systemId };
    }
    if (
      active.length !== shipIds.length ||
      (active.length > 1 &&
        active.some((entry) => !entry.convoy_id || entry.convoy_id !== trip.convoy_id))
    ) {
      throw scattered();
    }
    if (active.some((entry) => entry.status === "paused" && !entry.halted)) {
      throw new AppError("Pirates have stopped the ship", 409, "SHIP_UNDER_ATTACK");
    }
    const current = active.map((entry) => ({
      shipId: entry.ship_id,
      ...interrupted(entry, entry.paused_at ? new Date(entry.paused_at).getTime() : at),
    }));
    if (current.some((entry) => entry.arrived)) {
      throw new AppError(
        "Navigation conditions changed; calculate the route again",
        409,
        "ROUTE_STALE",
      );
    }
    return {
      origin: current[0]!.location,
      active,
      unused: new Map(current.map((entry) => [entry.shipId, entry.unused])),
      revision: trip.id,
    };
  }

  private revision(
    departure: Departure,
    stops: readonly SystemLocation[],
    travellers: readonly Traveller[],
    refuel: boolean,
    shareFuel: boolean,
  ): string {
    return createHash("sha256")
      .update(
        JSON.stringify([
          travelConfig,
          departure.revision,
          stops.map((stop) => stop.systemId),
          travellers.map(({ id, profile }) => [id, profile]),
          refuel,
          shareFuel,
        ]),
      )
      .digest("hex");
  }

  private async assertNotBusy(tx: TransactionSql, shipIds: readonly string[]): Promise<void> {
    const [mining] = await tx`SELECT 1 FROM mining_operations
      WHERE ship_id = ANY(${shipIds}::text[]) AND status = 'running'`;
    if (mining) throw new AppError("Stop mining before starting a journey", 409, "SHIP_BUSY");
    const [crafting] = await tx`SELECT 1 FROM crafting_jobs
      WHERE ship_id = ANY(${shipIds}::text[]) AND status = 'running' AND place = 'station'`;
    if (crafting) {
      throw new AppError("The station is still crafting for this ship", 409, "SHIP_BUSY");
    }
  }

  /** Ends running journeys where the ships are now, so that the next one can start from there. */
  private async endActiveTrips(
    tx: TransactionSql,
    playerId: string,
    state: PlayerState,
    active: readonly TripRow[],
    fleetId: string | null,
    now: Date,
  ): Promise<void> {
    const [first] = active;
    if (!first) return;
    const ids = active.map((trip) => trip.id);
    const others = first.convoy_id
      ? (await lockConvoy(tx, first.convoy_id)).filter((trip) => !ids.includes(trip.id))
      : [];
    await passOnAttack(tx, ids, others[0]);
    for (const trip of active) {
      const at = trip.paused_at ? new Date(trip.paused_at) : now;
      await tx`UPDATE ship_trips SET status = 'cancelled', paused_at = NULL, halted = false,
        fuel_reserved = ${interrupted(trip, at.getTime()).consumed}, stops = '[]'::jsonb,
        finished_at = ${now.toISOString()} WHERE id = ${trip.id}::uuid`;
    }
    if (others.length > 0 && fleetId !== first.fleet_id) {
      await this.notifyDeviation(tx, playerId, state, first, now);
    }
  }

  /**
   * Books the fuel and creates the trips to the first of `stops`. Returns the trips in the order
   * of `travellers`, or null without any change if the fuel does not suffice.
   */
  private async startLeg(
    tx: TransactionSql,
    input: {
      readonly playerId: string;
      readonly state: PlayerState;
      /** With the fuel they have before departure. */
      readonly travellers: readonly Traveller[];
      readonly origin: SystemLocation;
      readonly stops: readonly PlannedStop[];
      readonly options: JourneyOptions;
      readonly convoyId: string | null;
      readonly fleetId: string | null;
      readonly startedAt: Date;
      readonly key: string;
      readonly fingerprint: string;
      readonly revision: string;
    },
  ): Promise<TripRow[] | null> {
    const { playerId, travellers, origin, options, startedAt } = input;
    const [stop, ...rest] = input.stops;
    const destination = withoutDuration(stop!);
    const leg = planLeg(travellers, origin, destination, options.speedFactor);
    const paid = payFuel(travellers, leg.fuel, options.shareFuel);
    await this.saveFuel(
      tx,
      playerId,
      input.state,
      new Map(travellers.map((ship) => [ship.id, ship.fuel - (paid?.get(ship.id) ?? 0)])),
    );
    if (!paid) return null;
    const arrivesAt = new Date(startedAt.getTime() + leg.durationSeconds * 1_000);
    const rows: TripRow[] = [];
    for (const [index, ship] of travellers.entries()) {
      const [row] = await tx<TripRow[]>`INSERT INTO ship_trips
        (id, idempotency_key, request_fingerprint, ship_id, player_id, origin, destination,
         route, graph_revision, fuel_reserved, status, started_at, arrives_at,
         stops, refuel, speed_factor, convoy_id, fleet_id)
        VALUES (${randomUUID()}::uuid, ${input.key + (index === 0 ? "" : ":" + index)},
          ${input.fingerprint}, ${ship.id}, ${playerId},
          ${JSON.stringify(origin)}::text::jsonb, ${JSON.stringify(destination)}::text::jsonb,
          ${JSON.stringify({ distance: leg.distance })}::text::jsonb, ${input.revision},
          ${paid.get(ship.id)!}, 'running', ${startedAt.toISOString()}, ${arrivesAt.toISOString()},
          ${JSON.stringify(rest)}::text::jsonb, ${options.refuel}, ${options.speedFactor},
          ${input.convoyId}::uuid, ${input.fleetId})
        RETURNING *`;
      if (!row) throw new Error("Journey was not persisted");
      rows.push(row);
    }
    await this.planAttack(tx, rows);
    return rows;
  }

  private async notify(
    tx: TransactionSql,
    playerId: string,
    type: "trip.completed" | "trip.halted" | "encounter.started" | "fleet.deviation",
    key: string,
    at: string,
    subject: { shipName: string; fleetName?: string; place: SystemLocation },
  ): Promise<void> {
    const { shipName, fleetName, place } = subject;
    const payload = {
      shipName,
      fleetName,
      systemId: place.systemId,
      systemName: place.name,
      sector: place.sector,
    };
    await tx`INSERT INTO world_events
      (aggregate_type, aggregate_id, event_type, payload, idempotency_key, occurred_at)
      VALUES ('player', ${playerId}, ${type}, ${JSON.stringify(payload)}::text::jsonb,
        ${type + ":" + key}, ${at})
      ON CONFLICT (idempotency_key) DO NOTHING`;
  }

  /** A ship no longer follows the common course of its fleet. */
  private async notifyDeviation(
    tx: TransactionSql,
    playerId: string,
    state: PlayerState,
    trip: TripRow,
    now: Date,
  ): Promise<void> {
    await this.notify(tx, playerId, "fleet.deviation", randomUUID(), now.toISOString(), {
      shipName: state.ships.find((ship) => ship.id === trip.ship_id)?.name ?? "",
      fleetName: (state.fleets ?? []).find((fleet) => fleet.id === trip.fleet_id)?.name ?? "",
      place: trip.destination,
    });
  }

  /** The most dangerous stop and the chance of at least one attack. */
  private async routeRisk(
    shipIds: readonly string[],
    stops: readonly SystemLocation[],
    plan: JourneyPlan,
  ): Promise<{ danger: Danger; attackChance: number }> {
    const order: Danger[] = ["secure", "guarded", "dangerous"];
    let danger: Danger = "secure";
    let safe = 1;
    for (const [index, stop] of stops.entries()) {
      const risk = await this.risk(this.sql, shipIds, stop, plan.legs[index]!.distance);
      if (order.indexOf(risk.danger) > order.indexOf(danger)) danger = risk.danger;
      safe *= 1 - risk.attackChance;
    }
    return { danger, attackChance: Number((1 - safe).toFixed(4)) };
  }

  /** Risk of the journey. It follows from the destination and from how much cargo is aboard. */
  private async risk(
    sql: Sql | TransactionSql,
    shipIds: readonly string[],
    destination: SystemLocation,
    distance: number,
  ): Promise<{ danger: Danger; attackChance: number }> {
    const danger = dangerOf(destination, this.isInhabited(destination));
    const [hold] = await sql<Array<{ share: number }>>`WITH hold AS (
        SELECT id, capacity_weight_grams FROM inventory_containers
        WHERE owner_type = 'ship' AND owner_id = ANY(${shipIds}::text[])
      ), cargo AS (
        SELECT sum(stack.quantity::float8 * item.unit_weight_grams) AS weight
        FROM hold JOIN inventory_stacks stack ON stack.container_id = hold.id
        JOIN item_definitions item
          ON item.item_id = stack.item_id AND item.version = stack.definition_version
      )
      SELECT COALESCE((SELECT weight FROM cargo)
        / NULLIF((SELECT sum(capacity_weight_grams) FROM hold), 0), 0)::float8 AS share`;
    return { danger, attackChance: attackChance(danger, distance, hold?.share ?? 0) };
  }

  /** Decided at departure, but nobody can see the attack before it happens. Hits the leader. */
  private async planAttack(tx: TransactionSql, trips: readonly TripRow[]): Promise<void> {
    const trip = trips[0]!;
    const { danger, attackChance: chance } = await this.risk(
      tx,
      trips.map((entry) => entry.ship_id),
      trip.destination,
      trip.route.distance,
    );
    if (this.random() >= chance) return;
    const { attackFrom, attackTo } = combatConfig;
    const progress = attackFrom + this.random() * (attackTo - attackFrom);
    const start = new Date(trip.started_at).getTime();
    const duration = new Date(trip.arrives_at).getTime() - start;
    await tx`INSERT INTO ship_encounters
      (id, trip_id, player_id, ship_id, danger, state, starts_at)
      VALUES (${randomUUID()}::uuid, ${trip.id}::uuid, ${trip.player_id}, ${trip.ship_id},
        ${danger}, ${JSON.stringify(createEncounter(danger))}::text::jsonb,
        ${new Date(start + duration * progress).toISOString()})`;
  }

  private async lockPlayer(tx: TransactionSql, playerId: string): Promise<PlayerState> {
    const [row] = await tx<Array<{ state: PlayerState }>>`SELECT state FROM player_states
      WHERE player_id = ${playerId} FOR UPDATE`;
    if (!row) throw new AppError("Ship not found", 404, "SHIP_NOT_FOUND");
    return row.state;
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
    state: PlayerState,
    fuel: ReadonlyMap<string, number>,
  ): Promise<void> {
    const ships = state.ships.map((ship) =>
      fuel.has(ship.id) ? { ...ship, fuel: roundFuel(fuel.get(ship.id)!) } : ship,
    );
    // Raising the version makes concurrent optimistic ship changes reload the new fuel level.
    await tx`UPDATE player_states
      SET state = ${JSON.stringify({ ...state, ships, personalShip: ships[0] })}::text::jsonb,
        version = version + 1, updated_at = now() WHERE player_id = ${playerId}`;
  }
}
