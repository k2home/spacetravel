export type SystemLocation = {
  systemId: string;
  name: string;
  sector: { x: number; y: number; z: number };
  localX: number;
  localY: number;
  localZ: number;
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
};
export type TravelingShip = {
  shipId: string;
  name: string;
  fuel: number;
  maxFuel: number;
  location: SystemLocation;
  trip: Trip | null;
};
export type TravelState = { serverTime: string; ships: TravelingShip[]; log: Trip[] };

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
