import { failuresOf } from "../ships/failures.js";
import { createHash, randomInt, randomUUID } from "node:crypto";
import type { Sql, TransactionSql } from "postgres";
import {
  attackChance,
  combatConfig,
  createEncounter,
  encounterWith,
  missionFight,
  dangerOf,
  deterrence,
  shipStatus,
  type Danger,
} from "../combat/rules.js";
import { AppError } from "../errors.js";
import { travelCost, wearFactor } from "../ships/costs.js";
import { lossChance } from "../ships/lossRules.js";
import type { ManagedShip, PersonalShipService } from "../ships/service.js";
import {
  classStat,
  defaultFleetRules,
  moduleStat,
  slotKind,
  type Fleet,
  type FleetRules,
  type ShipSlot,
} from "../ships/service.js";
import type { SectorCoordinates } from "../world/generator.js";
import type { GalaxyWorldService } from "../world/service.js";
import { starTrait, traitConfig } from "../world/traits.js";
import { leaveConvoy, lockConvoy, passOnEvents, resumeTrips } from "./convoy.js";
import {
  fuelAfterStop,
  fuelPrice,
  payFuel,
  planJourney,
  planLeg,
  roundFuel,
  suggestStops,
  type JourneyOptions,
  type JourneyPlan,
  type Traveller,
} from "./journey.js";
import {
  eventChance,
  choicesWithCosts,
  type TripEventChoice,
  type TripEventDetail,
  type TripEventKind,
  type TripEventRow,
  type TripEvents,
} from "./events.js";
import { placeIn, type LocalPlace } from "../world/places.js";
import type { NavigationShipProfile } from "./planner.js";
import {
  distanceBetween,
  positionOnRoute,
  spaceOf,
  toLocation,
  travelConfig,
  type SpaceKind,
  type SystemLocation,
} from "./space.js";
import { eachDue } from "../dueWork.js";

export {
  distanceBetween,
  positionOnRoute,
  toLocation,
  travelConfig,
  type SystemLocation,
} from "./space.js";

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
  /** Place in the destination system, for example a landing zone. */
  readonly placeId?: string | undefined;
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
  /** Waits for a command, because of an event or the loss of another ship of the fleet. */
  readonly halted: boolean;
  /** Event that waits for a choice. */
  readonly decision:
    (TripEventView & { readonly choices: ReturnType<typeof choicesWithCosts> }) | null;
  /** What has happened on the way so far. */
  readonly events: readonly TripEventView[];
}

export interface TripEventView {
  readonly id: string;
  readonly kind: TripEventKind | "attack";
  readonly at: string;
  readonly detail: Omit<TripEventDetail, "items"> & {
    readonly items?: ReadonlyArray<{ readonly itemName: string; readonly quantity: number }>;
    /** Result of an attack. */
    readonly outcome?: string;
  };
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
  readonly hull: number;
  readonly maxHull: number;
  readonly damageZones: readonly string[];
  /** Last confirmed system. While a trip is running this is its origin. */
  readonly location: SystemLocation;
  /** Place in this system. Null while a trip is running or if none was chosen. */
  readonly place: LocalPlace | null;
  /** Place in the final destination of the running trip. */
  readonly heading: LocalPlace | null;
  /** Price of an emergency delivery of fuel, null where it is not needed. */
  readonly emergencyCredits: number | null;
  /** Price of a full tank at the supply station of this system, null where there is none. */
  readonly fuelPriceMinorUnits: number | null;
  readonly trip: TripView | null;
}

export interface TravelOption {
  readonly speedFactor: number;
  readonly distance: number;
  readonly durationSeconds: number;
  readonly fuelRequired: number;
  readonly affordable: boolean;
  readonly ships: ReadonlyArray<{
    readonly shipId: string;
    readonly fuelRequired: number;
    readonly costMinorUnits: number;
    /** Fuel bought at stops on the way. */
    readonly fuelCostMinorUnits: number;
    /** Ships of a crew are paid by its treasury. */
    readonly payer: "player" | "crew";
  }>;
  readonly legs: ReadonlyArray<{
    readonly name: string;
    readonly space: SpaceKind;
    readonly distance: number;
    readonly durationSeconds: number;
    /** Only an expedition computer knows these. */
    readonly danger?: Danger;
    readonly attackChance?: number;
    readonly eventChance?: number;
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

/** `load` is the used share of the hold by weight. */
export function shipProfile(ship: ManagedShip, load = 0): NavigationShipProfile {
  return {
    baseSpeed:
      (travelConfig.baseSpeed *
        wearFactor(ship.wear) *
        (1 + (moduleStat(ship, "speed") + classStat(ship, "speed")) / 100)) /
      (1 + travelConfig.loadPenalty * Math.min(1, load)),
    fuelPerDistance: travelConfig.fuelPerLightUnit,
    fuelEfficiency: 1 + (moduleStat(ship, "fuelEfficiency") + classStat(ship, "economy")) / 100,
    maxSpeedFactor: travelConfig.maxSpeedFactor,
    engineDamage: ship.damageZones.includes("aft") ? travelConfig.damagedEngine : 0,
    navigationLevel: moduleStat(ship, "navigation"),
    strain: Object.entries(ship.modules).reduce(
      (sum, [slot, module]) =>
        sum + (module ? (travelConfig.strain[slotKind(slot as ShipSlot)] ?? 0) : 0),
      1,
    ),
  };
}

interface EventViewRow extends Omit<TripEventRow, "kind" | "detail"> {
  kind: TripEventKind | "attack";
  detail: TripEventDetail & { readonly outcome?: string };
  item_names: Record<string, string> | null;
  convoy_id: string | null;
  destination_id: string;
}

function withoutDuration(stop: PlannedStop): SystemLocation {
  const { systemId, name, generatorVersion, sector, localX, localY, localZ } = stop;
  return { systemId, name, generatorVersion, sector, localX, localY, localZ };
}

function toTripView(row: TripRow, events: readonly EventViewRow[]): TripView {
  const rest = row.stops.reduce((sum, stop) => sum + stop.durationSeconds, 0);
  const own = events.filter(
    (event) =>
      event.trip_id === row.id ||
      (row.convoy_id !== null &&
        event.convoy_id === row.convoy_id &&
        // Events belong to the section of the whole convoy, not only to the leading ship.
        event.destination_id === row.destination.systemId),
  );
  const view = (event: EventViewRow): TripEventView => {
    const { items, ...detail } = event.detail;
    return {
      id: event.id,
      kind: event.kind,
      at: iso(event.happens_at),
      detail: items
        ? {
            ...detail,
            items: items.map(({ itemId, quantity }) => ({
              itemName: event.item_names?.[itemId] ?? itemId,
              quantity,
            })),
          }
        : detail,
    };
  };
  const waiting = own.find((event) => event.status === "waiting" && event.kind !== "attack");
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
    decision:
      waiting && waiting.kind !== "attack" && row.halted
        ? { ...view(waiting), choices: choicesWithCosts(waiting.kind) }
        : null,
    events: own.filter((event) => event.status === "done").map(view),
  };
}

const toStarted = (row: TripRow): StartedTrip => ({
  id: row.id,
  shipId: row.ship_id,
  fuelReserved: Number(row.fuel_reserved),
  startedAt: iso(row.started_at),
});

/** The ships of these trips, the leader first. */
const companyOf = (state: PlayerState, trips: readonly TripRow[]) =>
  state.ships
    .filter((ship) => trips.some((trip) => trip.ship_id === ship.id))
    .sort((left, right) => right.maxHull - left.maxHull || left.id.localeCompare(right.id));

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

const toTraveller = (ship: ManagedShip, load = 0, unused = 0): Traveller => ({
  id: ship.id,
  fuel: roundFuel(ship.fuel + unused),
  maxFuel: ship.maxFuel,
  profile: shipProfile(ship, load),
});

/** Way over a well protected system that lowers the risk. */
export interface SaferRoute {
  readonly stops: readonly SystemLocation[];
  readonly attackChance: number;
  readonly durationSeconds: number;
  readonly fuelRequired: number;
}

/** Credits for an emergency delivery that fills the tank. */
export const emergencyPrice = (fuel: number, maxFuel: number, openSpace = false) =>
  Math.ceil(
    (travelConfig.emergencyCall.base + (maxFuel - fuel) * travelConfig.emergencyCall.perFuel) *
      (openSpace ? travelConfig.openSpaceCallFactor : 1),
  );

/** The crew would not survive a hard acceleration. */
const lacksLifeSupport = (ship: ManagedShip) => failuresOf(ship).includes("lifeSupport");

/** Whether ships on their way can change course now. Ships that wait in space always can. */
function assertManoeuvrable(
  active: readonly TripRow[],
  ships: readonly ManagedShip[],
  at: number,
): void {
  const [trip] = active;
  if (!trip || trip.halted) return;
  if (ships.some((ship) => ship.damageZones.includes("aft"))) {
    throw new AppError("A ship with a damaged drive cannot change course", 409, "DRIVE_DAMAGED");
  }
  const start = new Date(trip.started_at).getTime();
  const share = (at - start) / Math.max(1, new Date(trip.arrives_at).getTime() - start);
  if (share >= travelConfig.approachFrom && share < 1) {
    throw new AppError("The ship is already approaching its destination", 409, "ON_APPROACH");
  }
}

interface JourneyRisk {
  readonly danger: Danger;
  readonly attackChance: number;
  readonly patrols: boolean;
  /** Pirates raid the sector or factions fight there. */
  readonly unrest: boolean;
  /** Chance that a defeat destroys the most endangered ship. */
  readonly lossChance: number;
  /** A mission leads into a certain fight. */
  readonly mission: boolean;
  /** Who waits on the way because of the mission. */
  readonly fight: ReturnType<typeof missionFight> | null;
}

/** Sells fuel. Private ships are paid by the player, others by the crew. */
export interface FuelMarket {
  prepare(playerId: string): Promise<void>;
  /** Units the payer gets, fewer than wanted if the money does not suffice. */
  buy(
    tx: TransactionSql,
    playerId: string,
    crewId: string | undefined,
    units: number,
  ): Promise<number>;
}

/** Travel between star systems. Positions, fuel and arrival times are decided by the server only. */
export class TravelService {
  /** Buys supplies for ships that refuel at an inhabited stop. The player row is locked. */
  restock:
    ((tx: TransactionSql, playerId: string, shipIds: readonly string[]) => Promise<void>) | null =
    null;
  /** Without it fuel is free. */
  fuelMarket: FuelMarket | null = null;

  constructor(
    private readonly sql: Sql,
    private readonly galaxy: GalaxyWorldService,
    private readonly ships: PersonalShipService,
    private readonly now: () => Date = () => new Date(),
    /** Decides about attacks. Between 0 and 1, like Math.random. */
    private readonly random: () => number = secureRandom,
    /** Without it nothing but attacks happens on the way. */
    private readonly events: TripEvents | null = null,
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
      SELECT 'position' AS kind, ship_id, jsonb_build_object('location', location, 'place', place,
          'heading', heading->'place') AS data FROM ship_positions
        WHERE player_id = ${playerId}
      UNION ALL
      SELECT 'trip', ship_id, to_jsonb(ship_trips) FROM ship_trips
        WHERE player_id = ${playerId} AND status IN ('running', 'paused')`;
    const log = await this.sql<TripRow[]>`SELECT * FROM ship_trips
      WHERE player_id = ${playerId} AND status IN ('completed', 'cancelled')
      ORDER BY finished_at DESC, id LIMIT ${travelConfig.tripLogSize}`;
    const trips = [
      ...rows.flatMap((row) => (row.kind === "trip" ? [row.data as TripRow] : [])),
      ...log,
    ];
    const events = await this.eventViews(trips);
    return {
      serverTime: this.now().toISOString(),
      ships: ships.map((ship) => {
        const find = (kind: string) =>
          rows.find((row) => row.kind === kind && row.ship_id === ship.id)?.data;
        const trip = find("trip") as TripRow | undefined;
        const { location, place, heading } = find("position") as {
          location: SystemLocation;
          place: LocalPlace | null;
          heading: LocalPlace | null;
        };
        return {
          shipId: ship.id,
          name: ship.name,
          fuel: ship.fuel,
          maxFuel: ship.maxFuel,
          hull: ship.hull,
          maxHull: ship.maxHull,
          damageZones: ship.damageZones,
          location,
          place: trip ? null : place,
          heading: trip ? heading : null,
          emergencyCredits:
            (trip ? !trip.halted : this.isInhabited(location)) || ship.fuel >= ship.maxFuel
              ? null
              : emergencyPrice(ship.fuel, ship.maxFuel, trip !== undefined),
          fuelPriceMinorUnits:
            !trip && this.isInhabited(location) ? fuelPrice(ship.maxFuel - ship.fuel) : null,
          trip: trip ? toTripView(trip, events) : null,
        };
      }),
      fleets: fleets.map(({ id, name, shipIds, leaderShipId, rules }) => ({
        id,
        name,
        shipIds,
        leaderShipId,
        rules: rules ?? defaultFleetRules,
      })),
      log: log.map((trip) => toTripView(trip, events)),
    };
  }

  /** Finished and waiting events of these trips. Attacks appear once they are over. */
  private async eventViews(trips: readonly TripRow[]): Promise<EventViewRow[]> {
    const ids = trips.map((trip) => trip.id);
    const convoys = trips.flatMap((trip) => trip.convoy_id ?? []);
    return this.sql<EventViewRow[]>`SELECT event.id, event.trip_id, event.kind, event.status,
        event.detail, event.happens_at, trip.convoy_id,
        trip.destination->>'systemId' AS destination_id,
        (SELECT jsonb_object_agg(item_id, display_name) FROM item_definitions
          WHERE item_id IN (SELECT item->>'itemId'
            FROM jsonb_array_elements(event.detail->'items') AS item)) AS item_names
      FROM trip_events event JOIN ship_trips trip ON trip.id = event.trip_id
      WHERE event.status IN ('waiting', 'done') AND (trip.id = ANY(${ids}::uuid[])
        OR trip.convoy_id = ANY(${convoys}::uuid[]))
      UNION ALL
      SELECT encounter.id, encounter.trip_id, 'attack', 'done',
        jsonb_build_object('outcome', encounter.status), encounter.starts_at, trip.convoy_id,
        trip.destination->>'systemId', NULL
      FROM ship_encounters encounter JOIN ship_trips trip ON trip.id = encounter.trip_id
      WHERE encounter.status NOT IN ('pending', 'waiting') AND (trip.id = ANY(${ids}::uuid[])
        OR trip.convoy_id = ANY(${convoys}::uuid[]))
      ORDER BY happens_at, id`;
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

  /** Seconds that each idle ship needs to these systems at normal speed, without stops. */
  async durations(
    playerId: string,
    targets: readonly SystemLocation[],
  ): Promise<ReadonlyMap<string, ReadonlyMap<string, number>>> {
    const { ships } = await this.ships.overview(playerId);
    const idle = (await this.overview(playerId)).ships.filter((ship) => !ship.trip);
    const loads = await this.loads(
      this.sql,
      idle.map(({ shipId }) => shipId),
    );
    return new Map(
      idle.flatMap(({ shipId, location }) => {
        const ship = ships.find((entry) => entry.id === shipId);
        if (!ship) return [];
        const traveller = toTraveller(ship, loads.get(shipId));
        const seconds = targets.map(
          (target) =>
            [
              target.systemId,
              target.systemId === location.systemId
                ? 0
                : planLeg([traveller], location, target, 1).durationSeconds,
            ] as const,
        );
        return [[shipId, new Map(seconds)] as const];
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
    /** 0 without a computer: rough risk only. 1: exact risk and safer routes. 2: every section. */
    navigationLevel: number;
    risk: JourneyRisk;
    options: TravelOption[];
    safer: SaferRoute | null;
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
    assertManoeuvrable(departure.active, ships, this.now().getTime());
    const loads = await this.loads(this.sql, ids);
    const travellers = ships.map((ship) =>
      toTraveller(ship, loads.get(ship.id), departure.unused.get(ship.id)),
    );
    const shareFuel = (fleet?.rules ?? defaultFleetRules).shareFuel && ships.length > 1;
    const inhabited = (location: SystemLocation) => this.isInhabited(location);
    const speeds = travelConfig.speedFactors.filter(
      (factor) => factor <= 1 || !ships.some(lacksLifeSupport),
    );
    const plans = speeds.map((speedFactor) => ({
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
    const navigationLevel = Math.max(...travellers.map((ship) => ship.profile.navigationLevel));
    const { sections, ...risk } = await this.routeRisk(playerId, ships, stops, plans[0]!.plan);
    const coarse = (chance: number) =>
      navigationLevel > 0
        ? chance
        : Number(
            (Math.ceil(chance / travelConfig.coarseRiskStep) * travelConfig.coarseRiskStep).toFixed(
              1,
            ),
          );
    return {
      graphRevision: this.revision(departure, stops, travellers, refuel, shareFuel),
      availableFuel: roundFuel(travellers.reduce((sum, ship) => sum + ship.fuel, 0)),
      navigationLevel,
      risk: { ...risk, attackChance: coarse(risk.attackChance) },
      safer:
        navigationLevel > 0 && !risk.mission
          ? await this.saferRoute(
              playerId,
              ships,
              departure.origin,
              stops,
              risk.attackChance,
              (to) =>
                planJourney(
                  travellers,
                  departure.origin,
                  to,
                  { speedFactor: 1, refuel, shareFuel },
                  inhabited,
                ),
            )
          : null,
      options: plans.map(({ speedFactor, plan }) => ({
        // Every section is billed by itself.
        ships: ships.map((ship) => ({
          shipId: ship.id,
          fuelRequired: plan.fuel.get(ship.id)!,
          costMinorUnits: plan.legs.reduce(
            (sum, leg) => sum + travelCost(ship, leg.durationSeconds),
            0,
          ),
          fuelCostMinorUnits: plan.fuelCost.get(ship.id)!,
          payer: ship.crewId ? ("crew" as const) : ("player" as const),
        })),
        speedFactor,
        distance: Number(plan.legs.reduce((sum, leg) => sum + leg.distance, 0).toFixed(3)),
        durationSeconds: plan.legs.reduce((sum, leg) => sum + leg.durationSeconds, 0),
        fuelRequired: roundFuel([...plan.fuel.values()].reduce((sum, value) => sum + value, 0)),
        affordable: plan.affordable,
        legs: plan.legs.map((leg, index) => ({
          name: stops[index]!.name,
          space: spaceOf(stops[index]!.sector),
          distance: leg.distance,
          durationSeconds: leg.durationSeconds,
          ...(navigationLevel > 1
            ? {
                danger: sections[index]!.danger,
                attackChance: sections[index]!.attackChance,
                eventChance: Number(
                  eventChance(leg.distance, leg.durationSeconds / 3_600).toFixed(4),
                ),
              }
            : {}),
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
      ...(input.placeId === undefined ? [] : [input.placeId]),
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
    const place =
      input.placeId === undefined
        ? null
        : await this.knownPlace(playerId, input.sector, input.systemId, input.placeId);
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
      assertManoeuvrable(departure.active, ships, now.getTime());
      const loads = await this.loads(tx, ids);
      const travellers = ships.map((ship) =>
        toTraveller(ship, loads.get(ship.id), departure.unused.get(ship.id)),
      );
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
      if (speedFactor > 1 && ships.some(lacksLifeSupport)) {
        throw new AppError(
          "A ship with failing life support cannot travel faster",
          409,
          "LIFE_SUPPORT_DAMAGED",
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
      const heading = place && { systemId: input.systemId, place };
      await tx`UPDATE ship_positions
        SET heading = ${heading && JSON.stringify(heading)}::text::jsonb
        WHERE ship_id = ANY(${ids}::text[])`;
      return { trip: toStarted(rows[0]!), replayed: false };
    });
  }

  /** Flies to another place in the same system. This is immediate and costs nothing. */
  async visit(
    playerId: string,
    input: {
      readonly shipId: string;
      readonly fleetId?: string | undefined;
      readonly placeId: string;
    },
  ): Promise<void> {
    const travelling = (await this.overview(playerId)).ships;
    const { ships: own, fleets } = await this.ships.overview(playerId);
    const wanted = selectShips(own, fleets, input.shipId, input.fleetId).ships.map(({ id }) => id);
    const first = travelling.find((ship) => ship.shipId === wanted[0]);
    if (!first || first.trip) {
      throw new AppError("Your ship must be in this system", 409, "SHIP_NOT_PRESENT");
    }
    const { sector, systemId } = first.location;
    const place = await this.knownPlace(playerId, sector, systemId, input.placeId);
    await this.sql.begin(async (tx) => {
      const state = await this.lockPlayer(tx, playerId);
      const ids = selectShips(
        state.ships,
        state.fleets ?? [],
        input.shipId,
        input.fleetId,
      ).ships.map(({ id }) => id);
      const present = await this.shipsInSystem(tx, playerId, systemId);
      if (ids.some((id) => !present.includes(id))) {
        throw new AppError("Your ship must be in this system", 409, "SHIP_NOT_PRESENT");
      }
      await this.assertNotBusy(tx, ids);
      await tx`UPDATE ship_positions SET place = ${JSON.stringify(place)}::text::jsonb,
        heading = NULL WHERE ship_id = ANY(${ids}::text[])`;
    });
  }

  /** The same answer for places that do not exist and for those nobody has charted yet. */
  private async knownPlace(
    playerId: string,
    sector: SectorCoordinates,
    systemId: string,
    placeId: string,
  ): Promise<LocalPlace> {
    const system = this.galaxy.getSystem(sector, systemId);
    const place = placeIn(system, placeId);
    if (!place || (place.kind !== "station" && !(await this.galaxy.isCharted(system)))) {
      throw new AppError("No such place is known here", 404, "LOCATION_NOT_FOUND");
    }
    if (place.kind === "landing-zone") {
      const [row] = await this.sql<Array<{ taken: boolean }>>`
        SELECT place_taken(${place.id}, ${playerId}) AS taken`;
      if (row!.taken) {
        throw new AppError("Another owner's base stands there", 409, "PLACE_TAKEN");
      }
    }
    return place;
  }

  /** Continues the journey of ships that stopped after the loss of another ship. */
  async resume(playerId: string, shipId: string): Promise<void> {
    await this.sql.begin(async (tx) => {
      await this.lockPlayer(tx, playerId);
      const [trip] = await tx<TripRow[]>`SELECT * FROM ship_trips
        WHERE ship_id = ${shipId} AND player_id = ${playerId} AND status = 'paused' AND halted
        FOR UPDATE`;
      if (!trip) return;
      const [event] = await tx`SELECT 1 FROM trip_events event
        JOIN ship_trips other ON other.id = event.trip_id
        WHERE event.status = 'waiting' AND other.status = 'paused'
          AND (other.id = ${trip.id}::uuid OR other.convoy_id = ${trip.convoy_id}::uuid)`;
      if (event) throw new AppError("Decide about the event first", 409, "DECISION_REQUIRED");
      await resumeTrips(
        tx,
        trip.convoy_id
          ? await lockConvoy(tx, trip.convoy_id)
          : [{ ...trip, paused_at: trip.paused_at! }],
        this.now(),
      );
    });
  }

  /** Resolves an event that stopped the ships and continues the journey. */
  async decide(playerId: string, eventId: string, choice: TripEventChoice): Promise<void> {
    await this.sql.begin(async (tx) => {
      const state = await this.lockPlayer(tx, playerId);
      const [event] = await tx<Array<TripEventRow & { ship_id: string }>>`SELECT event.*,
          trip.ship_id FROM trip_events event JOIN ship_trips trip ON trip.id = event.trip_id
        WHERE event.id = ${eventId}::uuid AND trip.player_id = ${playerId}
          AND event.status <> 'planned'`;
      if (!event || !this.events) throw new AppError("Event not found", 404, "EVENT_NOT_FOUND");
      // A repeated request changes nothing.
      if (event.status !== "waiting") return;
      const trips = await this.lockCompany(tx, event.trip_id);
      const ships = companyOf(state, trips);
      const result = await this.events.decide(tx, playerId, event, choice, ships);
      await this.saveShips(tx, playerId, state, result.ships);
      await resumeTrips(
        tx,
        trips.map((trip) => ({ ...trip, paused_at: trip.paused_at! })),
        this.now(),
        result.factor,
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
   * Inhabited systems sell fuel until the tank is full or the money is spent. Everywhere the
   * emergency reserve is free, so no ship is stranded. A full tank makes repeating the call harmless.
   */
  async refuel(playerId: string, shipId: string): Promise<{ fuel: number; maxFuel: number }> {
    const own = (await this.ships.overview(playerId)).ships;
    await this.ensurePositions(playerId, own);
    await this.settleArrivals(playerId);
    const crewId = own.find((ship) => ship.id === shipId)?.crewId;
    if (!crewId) await this.fuelMarket?.prepare(playerId);
    return this.sql.begin(async (tx) => {
      // Crews are always locked before their pilots.
      if (crewId) await tx`SELECT 1 FROM crews WHERE id = ${crewId}::uuid FOR UPDATE`;
      const state = await this.lockPlayer(tx, playerId);
      const { ships } = selectShips(state.ships, [], shipId, undefined);
      const location = await this.lockIdlePosition(tx, playerId, shipId);
      const { fuel, maxFuel } = ships[0]!;
      const target = await this.fuelUp(tx, playerId, ships[0]!, this.isInhabited(location));
      if (target !== fuel) await this.saveFuel(tx, playerId, state, new Map([[shipId, target]]));
      return { fuel: target, maxFuel };
    });
  }

  /** Fuel in the tank after a stop. */
  private async fuelUp(
    tx: TransactionSql,
    playerId: string,
    ship: ManagedShip,
    inhabited: boolean,
  ): Promise<number> {
    const missing = roundFuel(ship.maxFuel - ship.fuel);
    if (!inhabited || !this.fuelMarket || missing <= 0) return fuelAfterStop(ship, inhabited);
    const units = await this.fuelMarket.buy(tx, playerId, ship.crewId, missing);
    return fuelAfterStop({ ...ship, fuel: roundFuel(ship.fuel + units) }, false);
  }

  /**
   * Fills the tank far from any supply station. `pay` charges the credits and returns false for a
   * repeated request.
   */
  async emergencyRefuel(
    playerId: string,
    shipId: string,
    pay: (tx: TransactionSql, credits: number) => Promise<boolean>,
  ): Promise<void> {
    await this.ensurePositions(playerId, (await this.ships.overview(playerId)).ships);
    await this.settleArrivals(playerId);
    await this.sql.begin(async (tx) => {
      const state = await this.lockPlayer(tx, playerId);
      const { ships } = selectShips(state.ships, [], shipId, undefined);
      const [halted] = await tx`SELECT 1 FROM ship_trips WHERE ship_id = ${shipId}
        AND player_id = ${playerId} AND status = 'paused' AND halted FOR UPDATE`;
      if (!halted && this.isInhabited(await this.lockIdlePosition(tx, playerId, shipId))) {
        throw new AppError("This system has a supply station", 409, "SUPPLY_AVAILABLE");
      }
      const { fuel, maxFuel } = ships[0]!;
      if (fuel >= maxFuel || !(await pay(tx, emergencyPrice(fuel, maxFuel, halted !== undefined))))
        return;
      await this.saveFuel(tx, playerId, state, new Map([[shipId, maxFuel]]));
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

  /**
   * Ships of other players in the systems where the player has a docked ship. Everything else in
   * the galaxy stays hidden, so no client receives more than it can see.
   */
  async nearby(playerId: string): Promise<{
    systems: Array<{
      systemId: string;
      count: number;
      ships: Array<{ id: string; name: string; class: string; owner: string }>;
    }>;
  }> {
    await this.settleArrivals(playerId);
    const rows = await this.sql<
      Array<{
        system_id: string;
        id: string;
        name: string;
        class: string;
        owner: string;
        count: number;
      }>
    >`WITH own AS (
        SELECT DISTINCT position.location->>'systemId' AS system_id FROM ship_positions position
        WHERE position.player_id = ${playerId} AND NOT EXISTS (SELECT 1 FROM ship_trips trip
          WHERE trip.ship_id = position.ship_id AND trip.status IN ('running', 'paused'))
      ), visible AS (
        SELECT own.system_id, position.ship_id AS id, position.player_id AS owner_id
        FROM own JOIN ship_positions position ON position.location->>'systemId' = own.system_id
        WHERE position.player_id <> ${playerId} AND NOT EXISTS (SELECT 1 FROM ship_trips trip
          WHERE trip.ship_id = position.ship_id AND trip.status IN ('running', 'paused'))
      ), named AS (
        SELECT system_id, visible.id, ship->>'name' AS name, ship->>'class' AS class,
          account.player_name AS owner
        FROM visible
        JOIN accounts account ON account.id = visible.owner_id::uuid AND account.status = 'active'
        JOIN player_states player ON player.player_id = account.id
        JOIN LATERAL jsonb_array_elements(player.state->'ships') AS ship
          ON ship->>'id' = visible.id
        UNION ALL
        SELECT system_id, visible.id, crew_ship.state->>'name', crew_ship.state->>'class', crew.name
        FROM visible
        JOIN crew_ships crew_ship ON crew_ship.ship_id = visible.id
        JOIN crews crew ON crew.id = crew_ship.crew_id
        WHERE NOT EXISTS (SELECT 1 FROM crew_members member
          WHERE member.crew_id = crew.id AND member.player_id = ${playerId})
      ), others AS (
        SELECT *, count(*) OVER (PARTITION BY system_id)::int AS count,
          row_number() OVER (PARTITION BY system_id ORDER BY lower(owner), id) AS place
        FROM named
      )
      SELECT system_id, id, name, class, owner, count FROM others
      WHERE place <= ${travelConfig.nearbyLimit} ORDER BY system_id, place`;
    const systems = new Map<
      string,
      {
        systemId: string;
        count: number;
        ships: Array<{ id: string; name: string; class: string; owner: string }>;
      }
    >();
    for (const { system_id: systemId, count, ...ship } of rows) {
      const system = systems.get(systemId) ?? { systemId, count, ships: [] };
      system.ships.push(ship);
      systems.set(systemId, system);
    }
    return { systems: [...systems.values()] };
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
          AND NOT EXISTS (SELECT 1 FROM trip_events event
            WHERE event.trip_id = ship_trips.id AND event.status = 'planned')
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
        -- Ships with a standing order only report when it ends or stops.
        WHERE NOT EXISTS (SELECT 1 FROM ship_orders
          WHERE ship_orders.ship_id = arrived.ship_id AND status = 'running')
        ON CONFLICT (idempotency_key) DO NOTHING
      )
      UPDATE ship_positions SET location = arrived.destination, updated_at = arrived.arrives_at
      FROM arrived WHERE ship_positions.ship_id = arrived.ship_id
      RETURNING ship_positions.ship_id`;
    return rows.length + advanced;
  }

  /** Fleets, routes with several stops and journeys with events, player by player. */
  private async advanceJourneys(playerId?: string): Promise<number> {
    const due = await this.sql<Array<{ player_id: string }>>`SELECT DISTINCT trip.player_id
      FROM ship_trips trip
      LEFT JOIN ship_encounters encounter
        ON encounter.trip_id = trip.id AND encounter.status = 'pending'
      LEFT JOIN LATERAL (SELECT min(happens_at) AS happens_at FROM trip_events
        WHERE trip_id = trip.id AND status = 'planned') event ON true
      WHERE trip.status = 'running' AND (trip.convoy_id IS NOT NULL OR trip.stops <> '[]'::jsonb
          OR event.happens_at IS NOT NULL)
        AND LEAST(trip.arrives_at, encounter.starts_at, event.happens_at)
          <= ${this.now().toISOString()}
        ${playerId === undefined ? this.sql`` : this.sql`AND trip.player_id = ${playerId}`}
      ORDER BY trip.player_id LIMIT 500`;
    let arrivals = 0;
    const advance = async (id: string) => {
      arrivals += await this.sql.begin(async (tx) => {
        // Crews pay for the fuel of their ships and are always locked before the pilots.
        await tx`SELECT 1 FROM crews WHERE id IN (SELECT ship.crew_id FROM ship_trips trip
            JOIN crew_ships ship ON ship.ship_id = trip.ship_id
            WHERE trip.player_id = ${id} AND trip.status = 'running' AND trip.refuel)
          ORDER BY id FOR UPDATE`;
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
    };
    await eachDue(
      this.sql,
      playerId === undefined ? "journey" : null,
      due,
      (row) => row.player_id,
      (row) => advance(row.player_id),
    );
    return arrivals;
  }

  /** Handles the earliest due event. Returns the number of arrived ships, null if none is due. */
  private async nextEvent(tx: TransactionSql, playerId: string): Promise<number | null> {
    const now = this.now().toISOString();
    const [event] = await tx<
      Array<
        TripRow & { encounter_id: string | null; starts_at: Date; planned: TripEventRow | null }
      >
    >`SELECT trip.*, encounter.id AS encounter_id, encounter.starts_at,
        to_jsonb(event.*) AS planned FROM ship_trips trip
      LEFT JOIN ship_encounters encounter
        ON encounter.trip_id = trip.id AND encounter.status = 'pending'
      LEFT JOIN LATERAL (SELECT * FROM trip_events
        WHERE trip_id = trip.id AND status = 'planned'
        ORDER BY happens_at, id LIMIT 1) event ON true
      WHERE trip.player_id = ${playerId} AND trip.status = 'running'
        AND (trip.convoy_id IS NOT NULL OR trip.stops <> '[]'::jsonb OR event.id IS NOT NULL)
        AND LEAST(trip.arrives_at, encounter.starts_at, event.happens_at) <= ${now}
      ORDER BY LEAST(trip.arrives_at, encounter.starts_at, event.happens_at), trip.id LIMIT 1`;
    if (!event) return null;
    const trips = await this.lockCompany(tx, event.id);
    const ids = trips.map((trip) => trip.id);
    const state = await this.lockPlayer(tx, playerId);
    const { fleets = [] } = state;
    const members = companyOf(state, trips);
    const fleet = fleets.find((entry) => entry.id === event.fleet_id);
    const name = (trips.length > 1 && fleet?.name) || (members[0]?.name ?? "");
    const eventAt = event.planned ? new Date(event.planned.happens_at).getTime() : Infinity;
    const attackAt = event.encounter_id === null ? Infinity : new Date(event.starts_at).getTime();
    if (event.planned && eventAt <= attackAt) {
      if (!this.events) throw new Error("Travel events are not available");
      const result = await this.events.happen(tx, playerId, event.planned, event, members);
      if (result) {
        await this.saveShips(tx, playerId, state, result.ships);
        return 0;
      }
      const at = new Date(eventAt).toISOString();
      await tx`UPDATE ship_trips SET status = 'paused', halted = true, paused_at = ${at}
        WHERE id = ANY(${ids}::uuid[])`;
      await this.notify(tx, playerId, "trip.decision", event.planned.id, at, {
        shipName: name,
        place: event.destination,
      });
      return 0;
    }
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
      if (event.refuel && inhabited) {
        await this.restock?.(
          tx,
          playerId,
          members.map((ship) => ship.id),
        );
      }
      const loads = await this.loads(
        tx,
        members.map((ship) => ship.id),
      );
      const travellers: Traveller[] = [];
      for (const ship of members) {
        const fuel = event.refuel ? await this.fuelUp(tx, playerId, ship, inhabited) : ship.fuel;
        travellers.push(toTraveller({ ...ship, fuel }, loads.get(ship.id)));
      }
      const rows = await this.startLeg(tx, {
        playerId,
        state,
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
    const [order] = await tx`SELECT 1 FROM ship_orders
      WHERE ship_id = ${event.ship_id} AND status = 'running'`;
    if (order) return trips.length;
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
          AND NOT EXISTS (SELECT 1 FROM trip_events event
            WHERE event.trip_id = trip.id AND event.status = 'planned')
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

  private systemAt(location: SystemLocation) {
    return this.galaxy
      .previewSector(location.sector, location.generatorVersion)
      .systems.find((entry) => entry.id === location.systemId);
  }

  isInhabited(location: SystemLocation): boolean {
    return this.systemAt(location)?.npcPresence ?? false;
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
    await passOnEvents(tx, ids, others[0]);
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
    const ships = companyOf(input.state, rows);
    const danger = await this.planAttack(tx, rows, ships);
    await this.events?.plan(tx, rows[0]!, ships, danger);
    return rows;
  }

  private async notify(
    tx: TransactionSql,
    playerId: string,
    type:
      "trip.completed" | "trip.halted" | "trip.decision" | "encounter.started" | "fleet.deviation",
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
    playerId: string,
    ships: readonly ManagedShip[],
    stops: readonly SystemLocation[],
    plan: JourneyPlan,
  ): Promise<
    JourneyRisk & {
      readonly sections: ReadonlyArray<{ readonly danger: Danger; readonly attackChance: number }>;
    }
  > {
    const sections: Array<{ danger: Danger; attackChance: number }> = [];
    const order: Danger[] = ["secure", "guarded", "dangerous"];
    let danger: Danger = "secure";
    let safe = 1;
    let patrols = false;
    let unrest = false;
    let mission = false;
    let fight: JourneyRisk["fight"] = null;
    for (const [index, stop] of stops.entries()) {
      const risk = await this.risk(this.sql, playerId, ships, stop, plan.legs[index]!.distance);
      if (order.indexOf(risk.danger) > order.indexOf(danger)) danger = risk.danger;
      sections.push({
        danger: risk.danger,
        attackChance: Number(risk.attackChance.toFixed(4)),
      });
      safe *= 1 - risk.attackChance;
      patrols ||= risk.patrols;
      unrest ||= risk.unrest;
      mission ||= risk.missionId !== null;
      fight ??= risk.fight;
    }
    return {
      danger,
      lossChance: Number(Math.max(...ships.map((ship) => lossChance(danger, ship))).toFixed(4)),
      attackChance: Number((1 - safe).toFixed(4)),
      patrols,
      unrest,
      mission,
      fight,
      sections,
    };
  }

  /** Looks for one protected system before the destination that shortens the dangerous section. */
  private async saferRoute(
    playerId: string,
    ships: readonly ManagedShip[],
    origin: SystemLocation,
    stops: readonly SystemLocation[],
    attackChanceNow: number,
    plan: (stops: readonly SystemLocation[]) => JourneyPlan,
  ): Promise<SaferRoute | null> {
    if (attackChanceNow === 0 || stops.length >= travelConfig.maxStops) return null;
    const to = stops.at(-1)!;
    const from = stops.at(-2) ?? origin;
    const direct = distanceBetween(from, to);
    const danger = dangerOf(to, this.isInhabited(to));
    const chance = (between: SystemLocation) =>
      1 -
      (1 - attackChance(dangerOf(between, true), distanceBetween(from, between), 1)) *
        (1 - attackChance(danger, distanceBetween(between, to), 1));
    const candidates = [from, positionOnRoute("", from, to, 0.5), to]
      .map((place) => place.sector)
      .filter(
        (sector, index, all) =>
          all.findIndex(
            (other) => other.x === sector.x && other.y === sector.y && other.z === sector.z,
          ) === index,
      )
      .flatMap((sector) =>
        this.galaxy
          .previewSector(sector)
          .systems.filter(
            (system) =>
              system.npcPresence && system.id !== to.systemId && system.id !== from.systemId,
          )
          .map((system) => toLocation(sector, system)),
      )
      .filter(
        (between) =>
          distanceBetween(from, between) + distanceBetween(between, to) <=
          direct * travelConfig.saferDetour,
      )
      .map((between) => ({ between, chance: chance(between) }))
      .sort((left, right) => left.chance - right.chance);
    if (!candidates[0]) return null;
    const route = [...stops.slice(0, -1), candidates[0].between, to];
    const journey = plan(route);
    if (!journey.affordable) return null;
    const risk = await this.routeRisk(playerId, ships, route, journey);
    if (risk.attackChance > attackChanceNow * travelConfig.saferRiskShare) return null;
    return {
      stops: route,
      attackChance: risk.attackChance,
      durationSeconds: journey.legs.reduce((sum, leg) => sum + leg.durationSeconds, 0),
      fuelRequired: roundFuel([...journey.fuel.values()].reduce((sum, value) => sum + value, 0)),
    };
  }

  /** Used share of each hold by weight. Heavy ships fly slower. */
  private async loads(
    sql: Sql | TransactionSql,
    shipIds: readonly string[],
  ): Promise<Map<string, number>> {
    const rows = await sql<Array<{ ship_id: string; share: number }>>`
      SELECT hold.owner_id AS ship_id,
        COALESCE(sum(stack.quantity::float8 * item.unit_weight_grams)
          / NULLIF(hold.capacity_weight_grams, 0), 0)::float8 AS share
      FROM inventory_containers hold
      JOIN inventory_stacks stack ON stack.container_id = hold.id
      JOIN item_definitions item
        ON item.item_id = stack.item_id AND item.version = stack.definition_version
      WHERE hold.owner_type = 'ship' AND hold.owner_id = ANY(${shipIds}::text[])
      GROUP BY hold.id`;
    return new Map(rows.map((row) => [row.ship_id, row.share]));
  }

  /** Risk of the journey. It follows from the destination and from how much cargo is aboard. */
  private async risk(
    sql: Sql | TransactionSql,
    playerId: string,
    ships: readonly ManagedShip[],
    destination: SystemLocation,
    distance: number,
  ): Promise<Omit<JourneyRisk, "mission" | "lossChance"> & { readonly missionId: string | null }> {
    const danger = dangerOf(destination, this.isInhabited(destination));
    const [hold] = await sql<Array<{ share: number }>>`WITH hold AS (
        SELECT id, capacity_weight_grams FROM inventory_containers
        WHERE owner_type = 'ship' AND owner_id = ANY(${ships.map((ship) => ship.id)}::text[])
      ), cargo AS (
        SELECT sum(stack.quantity::float8 * item.unit_weight_grams) AS weight
        FROM hold JOIN inventory_stacks stack ON stack.container_id = hold.id
        JOIN item_definitions item
          ON item.item_id = stack.item_id AND item.version = stack.definition_version
      )
      SELECT COALESCE((SELECT weight FROM cargo)
        / NULLIF((SELECT sum(capacity_weight_grams) FROM hold), 0), 0)::float8 AS share`;
    const patrols = await this.patrolsHunt(sql, destination, danger);
    const { sector, systemId } = destination;
    const incidents = await sql<Array<{ kind: string }>>`SELECT kind FROM world_incidents
      WHERE status = 'active' AND kind IN ('raid', 'war') AND sector_x = ${sector.x}
        AND sector_y = ${sector.y} AND sector_z = ${sector.z}`;
    const [mission] = await sql<Array<{ id: string; mission_type: string; offer_key: string }>>`
      SELECT id, mission_type, offer_key FROM missions
      WHERE player_id = ${playerId} AND status = 'active' AND mission_type IN ('hunt', 'escort')
        AND target->>'systemId' = ${systemId}
        AND NOT EXISTS (SELECT 1 FROM ship_encounters encounter
          WHERE encounter.player_id = missions.player_id AND encounter.status IN ('won', 'rescued')
            AND encounter.state->>'missionId' = missions.id::text)
      ORDER BY accepted_at, id LIMIT 1`;
    const system = this.systemAt(destination);
    const hidden = system !== undefined && starTrait(system) === "dark-cloud";
    const chance =
      attackChance(danger, distance, hold?.share ?? 0, deterrence(ships)) *
      (hidden ? traitConfig.darkCloud.attackFactor : 1) *
      (patrols ? combatConfig.huntedFactor : 1) *
      (incidents.some(({ kind }) => kind === "raid") ? combatConfig.raidFactor : 1) *
      (incidents.some(({ kind }) => kind === "war") ? combatConfig.warFactor : 1);
    const fight = mission
      ? missionFight(
          { type: mission.mission_type, offerKey: mission.offer_key },
          destination,
          this.isInhabited(destination),
        )
      : null;
    return {
      danger: fight?.danger ?? danger,
      fight,
      attackChance: mission ? 1 : Math.min(1, chance),
      patrols,
      unrest: incidents.length > 0,
      missionId: mission?.id ?? null,
    };
  }

  /** After an attack the security forces of a territory chase pirates in its sector for a while. */
  private async patrolsHunt(
    sql: Sql | TransactionSql,
    { sector }: SystemLocation,
    danger: Danger,
  ): Promise<boolean> {
    if (danger !== "guarded") return false;
    const now = this.now().getTime();
    const [attack] = await sql`SELECT 1 FROM ship_encounters encounter
      JOIN ship_trips trip ON trip.id = encounter.trip_id
      WHERE encounter.status <> 'pending' AND encounter.danger = 'guarded'
        AND encounter.starts_at > ${new Date(now - combatConfig.huntHours * 3_600_000).toISOString()}
        AND encounter.starts_at <= ${new Date(now).toISOString()}
        AND trip.destination->'sector' = ${JSON.stringify(sector)}::text::jsonb LIMIT 1`;
    return attack !== undefined;
  }

  /** Decided at departure, but nobody can see the attack before it happens. Hits the leader. */
  private async planAttack(
    tx: TransactionSql,
    trips: readonly TripRow[],
    ships: readonly ManagedShip[],
  ): Promise<Danger> {
    const trip = trips[0]!;
    const {
      danger,
      attackChance: chance,
      missionId,
      fight,
    } = await this.risk(tx, trip.player_id, ships, trip.destination, trip.route.distance);
    if (this.random() >= chance) return danger;
    const { attackFrom, attackTo } = combatConfig;
    const progress = attackFrom + this.random() * (attackTo - attackFrom);
    const start = new Date(trip.started_at).getTime();
    const duration = new Date(trip.arrives_at).getTime() - start;
    const encounter = fight
      ? { ...encounterWith(danger, fight.type, this.random()), missionId }
      : createEncounter(danger, this.random(), this.random());
    await tx`INSERT INTO ship_encounters
      (id, trip_id, player_id, ship_id, danger, state, starts_at)
      VALUES (${randomUUID()}::uuid, ${trip.id}::uuid, ${trip.player_id}, ${trip.ship_id},
        ${danger}, ${JSON.stringify(encounter)}::text::jsonb,
        ${new Date(start + duration * progress).toISOString()})`;
    return danger;
  }

  /** The trip and all others of its convoy. */
  private lockCompany(tx: TransactionSql, tripId: string) {
    return tx<TripRow[]>`SELECT * FROM ship_trips WHERE status IN ('running', 'paused')
      AND (id = ${tripId}::uuid
        OR convoy_id = (SELECT convoy_id FROM ship_trips WHERE id = ${tripId}::uuid))
      ORDER BY id FOR UPDATE`;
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
    await this.saveShips(
      tx,
      playerId,
      state,
      state.ships.flatMap((ship) =>
        fuel.has(ship.id) ? [{ ...ship, fuel: roundFuel(fuel.get(ship.id)!) }] : [],
      ),
    );
  }

  private async saveShips(
    tx: TransactionSql,
    playerId: string,
    state: PlayerState,
    changed: readonly ManagedShip[],
  ): Promise<void> {
    const ships = state.ships.map((ship) => {
      const next = changed.find((entry) => entry.id === ship.id);
      return next ? { ...next, status: shipStatus(next) } : ship;
    });
    // Raising the version makes concurrent optimistic ship changes reload the new state.
    await tx`UPDATE player_states
      SET state = ${JSON.stringify({ ...state, ships, personalShip: ships[0] })}::text::jsonb,
        version = version + 1, updated_at = now() WHERE player_id = ${playerId}`;
  }
}
