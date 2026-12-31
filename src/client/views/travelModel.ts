import type { LocalPlace } from "./places.js";

export type SystemLocation = {
  systemId: string;
  name: string;
  sector: { x: number; y: number; z: number };
  localX: number;
  localY: number;
  localZ: number;
};
export type TripEvent = {
  id: string;
  kind: string;
  at: string;
  detail: {
    place?: "wreck" | "anomaly";
    choice?: string;
    /** Result of a decision in one of the stories. */
    result?: string;
    credits?: number;
    durationFactor?: number;
    fuel?: number;
    hull?: number;
    items?: Array<{ itemName: string; quantity: number }>;
    systemName?: string;
    outcome?: string;
  };
};
export type Trip = {
  id: string;
  shipId: string;
  origin: SystemLocation;
  destination: SystemLocation;
  distance: number;
  fuelUsed: number;
  status: "running" | "paused" | "completed" | "cancelled";
  startedAt: string;
  arrivesAt: string;
  /** Set while the ship waits for a decision about an attack. */
  pausedAt?: string | null;
  finishedAt: string | null;
  /** Stops after `destination`, the last one is the final destination. */
  stops?: SystemLocation[];
  finalArrivesAt?: string;
  refuel?: boolean;
  speedFactor?: number;
  /** Ships of a fleet that travel together share this id. */
  convoyId?: string | null;
  fleetId?: string | null;
  /** Waits for a command, because of an event or the loss of another ship of the fleet. */
  halted?: boolean;
  /** Event that waits for a choice. */
  decision?: (TripEvent & { choices: Array<{ id: string; fuel: number; credits: number }> }) | null;
  events?: TripEvent[];
};
export type FleetRules = {
  speedFactor: number;
  refuel: boolean;
  shareFuel: boolean;
  useSupplies?: boolean;
  restock?: number;
};
export type TravelingFleet = {
  id: string;
  name: string;
  shipIds: string[];
  leaderShipId: string | null;
  rules: FleetRules;
};
export type TravelingShip = {
  shipId: string;
  name: string;
  fuel: number;
  maxFuel: number;
  hull?: number;
  maxHull?: number;
  damageZones?: string[];
  location: SystemLocation;
  place?: LocalPlace | null;
  /** Place in the final destination of the current trip. */
  heading?: LocalPlace | null;
  /** Price of an emergency delivery of fuel, null where it is not needed. */
  emergencyCredits?: number | null;
  /** Price of a full tank here, null without a supply station. */
  fuelPriceMinorUnits?: number | null;
  trip: Trip | null;
};
export type TravelState = {
  serverTime: string;
  ships: TravelingShip[];
  fleets: TravelingFleet[];
  log: Trip[];
};
/** What a travel command moves. */
export type TravelUnit = { kind: "ship" | "fleet"; id: string };
/** The route being planned on the map. It survives the selection of another system. */
export type RoutePlan = {
  unit: TravelUnit | null;
  stops: SystemLocation[];
  refuel: boolean | null;
};

export type ShipGroup = { fleet: TravelingFleet | null; ships: TravelingShip[] };

/** Ships that travel together appear as one entry with the leader first. */
export function groupShips(travel: Pick<TravelState, "ships" | "fleets">): ShipGroup[] {
  const groups = new Map<string, ShipGroup>();
  for (const ship of travel.ships) {
    const convoyId = ship.trip?.convoyId;
    const fleet = convoyId
      ? (travel.fleets.find((entry) => entry.id === ship.trip?.fleetId) ?? null)
      : null;
    const key = fleet ? convoyId! : ship.shipId;
    const group = groups.get(key);
    if (!group) groups.set(key, { fleet, ships: [ship] });
    else if (ship.shipId === fleet?.leaderShipId) group.ships.unshift(ship);
    else group.ships.push(ship);
  }
  return [...groups.values()];
}

/** Final destination of a journey with stops. */
export const finalStop = (trip: Trip): SystemLocation => trip.stops?.at(-1) ?? trip.destination;

/** After a course change a journey starts at a point in open space instead of a system. */
export const startsInOpenSpace = (trip: Trip) => trip.origin.systemId.startsWith("trip:");

/** Share of the journey between 0 and 1 at the given time. */
export function tripProgress(trip: Trip, now: number): number {
  const start = Date.parse(trip.startedAt);
  const end = Date.parse(trip.arrivesAt);
  if (end <= start) return 1;
  const at = trip.pausedAt ? Date.parse(trip.pausedAt) : now;
  return Math.min(1, Math.max(0, (at - start) / (end - start)));
}

export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.ceil(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  if (hours > 0) return `${hours} h ${minutes} min`;
  return minutes > 0 ? `${minutes} min ${total % 60} s` : `${total} s`;
}

/** Position on the 800 × 600 map of the viewed sector. One sector fills the map exactly. */
export function mapPoint(
  location: Pick<SystemLocation, "sector" | "localX" | "localY">,
  viewed: { x: number; y: number },
): { x: number; y: number } {
  return {
    x: 400 + location.localX / 300 + (location.sector.x - viewed.x) * 800,
    y: 300 - location.localY / 400 - (location.sector.y - viewed.y) * 600,
  };
}

/** Edge of a sector in local coordinates, whose origin is the middle of the sector. */
const sectorEdge = 240_000;

/** Where a ship is at the given time, also between two systems. */
export function shipPosition(
  ship: Pick<TravelingShip, "location" | "trip">,
  now: number,
): Pick<SystemLocation, "sector" | "localX" | "localY"> {
  if (!ship.trip) return ship.location;
  const { origin, destination } = ship.trip;
  const progress = tripProgress(ship.trip, now);
  const between = (from: number, to: number) => from + (to - from) * progress;
  const axis = (key: "x" | "y" | "z", local: "localX" | "localY" | "localZ") => {
    const value = between(
      origin.sector[key] * sectorEdge + origin[local],
      destination.sector[key] * sectorEdge + destination[local],
    );
    const sector = Math.round(value / sectorEdge);
    return { sector, local: value - sector * sectorEdge };
  };
  const x = axis("x", "localX");
  const y = axis("y", "localY");
  return {
    sector: { x: x.sector, y: y.sector, z: axis("z", "localZ").sector },
    localX: x.local,
    localY: y.local,
  };
}
