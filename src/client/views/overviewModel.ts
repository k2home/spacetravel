import type { ApiResponses } from "../../shared/contracts.js";

export type Overview = ApiResponses["/api/overview"];
export type GuideStep = Overview["guide"][number]["step"];
export type OverviewShip = Overview["ships"][number];
type Trip = NonNullable<OverviewShip["trip"]>;

/** Where a flying ship ends up in the end. */
export const goalOf = (trip: Trip) => trip.stops?.at(-1) ?? trip.destination;

export const shipLink = (shipId: string, tab?: string) =>
  `/ships?ship=${encodeURIComponent(shipId)}${tab ? `&tab=${tab}` : ""}`;

type MapLocation = Pick<OverviewShip["location"], "systemId" | "sector">;
const systemQuery = ({ sector, systemId }: MapLocation) =>
  new URLSearchParams({
    x: String(sector.x),
    y: String(sector.y),
    z: String(sector.z),
    systemId,
  }).toString();
export const mapLink = (location: MapLocation) => `/galaxy?${systemQuery(location)}`;
export const systemLink = (location: MapLocation) => `/system?${systemQuery(location)}`;

/** Where a player does each step of the introduction, preferably with a ship that is free. */
export function guideLink(step: GuideStep, overview: Pick<Overview, "ships">): string {
  const ship = overview.ships.find((entry) => !entry.trip) ?? overview.ships[0];
  if (!ship) return "/ships";
  const links: Record<GuideStep, string> = {
    mine: shipLink(ship.shipId, "mining"),
    sell: "/market",
    module: shipLink(ship.shipId, "equipment"),
    travel: mapLink(ship.location),
    scan: systemLink(ship.location),
  };
  return links[step];
}

export type NextStep =
  | { kind: "attack" | "decision" | "halted"; ship: OverviewShip | null; to: string }
  | { kind: "guide"; step: GuideStep; to: string }
  | { kind: "repair" | "refuel" | "idle"; ship: OverviewShip; to: string }
  | { kind: "missions" | "research" | "waiting"; to: string };

/** The most useful thing to do now: first what waits for the player, then what stands still. */
export function nextStep(overview: Overview): NextStep {
  const { ships, activities } = overview;
  const waiting = (test: (trip: Trip) => boolean) =>
    ships.find((ship) => ship.trip && test(ship.trip));
  const map = (ship: OverviewShip) => mapLink(ship.trip ? goalOf(ship.trip) : ship.location);

  if (overview.waitingAttacks > 0) {
    const ship = waiting((trip) => trip.status === "paused" && !trip.decision && !trip.halted);
    return { kind: "attack", ship: ship ?? null, to: ship ? map(ship) : "/galaxy" };
  }
  const deciding = waiting((trip) => Boolean(trip.decision));
  if (deciding) return { kind: "decision", ship: deciding, to: map(deciding) };
  const halted = waiting((trip) => Boolean(trip.halted));
  if (halted) return { kind: "halted", ship: halted, to: map(halted) };

  const step = overview.guide.find((entry) => !entry.done);
  if (step) return { kind: "guide", step: step.step, to: guideLink(step.step, overview) };

  const busy = new Set(activities.map((entry) => entry.shipId));
  const idle = ships.filter((ship) => !ship.trip && !busy.has(ship.shipId));
  const damaged = idle.find((ship) => ship.hull < ship.maxHull * 0.5);
  if (damaged) return { kind: "repair", ship: damaged, to: shipLink(damaged.shipId) };
  const empty = idle.find((ship) => ship.fuel < ship.maxFuel * 0.25);
  if (empty) return { kind: "refuel", ship: empty, to: map(empty) };
  if (overview.activeMissions === 0) return { kind: "missions", to: "/missions" };
  if (idle[0]) return { kind: "idle", ship: idle[0], to: shipLink(idle[0].shipId, "mining") };
  if (!activities.some((entry) => entry.kind === "research"))
    return { kind: "research", to: "/research" };
  return { kind: "waiting", to: "/logbook" };
}
