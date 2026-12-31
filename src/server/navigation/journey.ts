import { planRoute, type NavigationShipProfile } from "./planner.js";
import {
  distanceBetween,
  spaceOf,
  spaceSpeed,
  travelConfig,
  type SystemLocation,
} from "./space.js";

/** Calculations for journeys over several stops, for one ship or for a fleet. No database access. */

export interface Traveller {
  readonly id: string;
  readonly fuel: number;
  readonly maxFuel: number;
  readonly profile: NavigationShipProfile;
}

export interface JourneyOptions {
  /** Relative to the slowest ship. */
  readonly speedFactor: number;
  readonly refuel: boolean;
  /** Ships of a fleet fill the missing fuel of others. */
  readonly shareFuel: boolean;
}

export interface JourneyLeg {
  readonly distance: number;
  readonly durationSeconds: number;
  /** Consumption per ship. */
  readonly fuel: ReadonlyMap<string, number>;
}

export interface JourneyPlan {
  readonly legs: readonly JourneyLeg[];
  readonly fuel: ReadonlyMap<string, number>;
  readonly affordable: boolean;
  /** Price of the fuel that each ship buys at stops, in minor units. */
  readonly fuelCost: ReadonlyMap<string, number>;
}

export const roundFuel = (value: number) => Math.max(0, Number(value.toFixed(3)));

const node = (id: string, location: SystemLocation) => ({
  id,
  x: location.localX,
  y: location.localY,
  z: location.localZ,
});

function route(
  from: SystemLocation,
  to: SystemLocation,
  profile: NavigationShipProfile,
  speedFactor: number,
) {
  const ship = { ...profile, baseSpeed: profile.baseSpeed * spaceSpeed(spaceOf(to.sector)) };
  return planRoute(
    {
      nodes: [node("from", from), node("to", to)],
      edges: [
        {
          from: "from",
          to: "to",
          // Overlapping systems still need a positive distance.
          distance: Math.max(0.001, distanceBetween(from, to)),
          fuelMultiplier: 1,
          hazard: 0,
        },
      ],
    },
    { startNodeId: "from", destinationNodeId: "to", priority: "fastest", speedFactor, ship },
  );
}

/** All ships arrive together. Faster ships hold back and never burn more than at normal speed. */
export function planLeg(
  travellers: readonly Traveller[],
  from: SystemLocation,
  to: SystemLocation,
  speedFactor: number,
): JourneyLeg {
  const normal = travellers.map((ship) => route(from, to, ship.profile, 1));
  const slowest = Math.max(...normal.map((entry) => entry.durationSeconds));
  const legs = travellers.map((ship, index) =>
    route(
      from,
      to,
      ship.profile,
      Math.max(1, (speedFactor * normal[index]!.durationSeconds) / slowest),
    ),
  );
  return {
    distance: legs[0]!.distance,
    durationSeconds: Math.max(...legs.map((entry) => entry.durationSeconds)),
    fuel: new Map(travellers.map((ship, index) => [ship.id, legs[index]!.fuelRequired])),
  };
}

/** What every ship takes from its tank, or null if the fuel does not suffice. */
export function payFuel(
  travellers: readonly Traveller[],
  needed: ReadonlyMap<string, number>,
  shareFuel: boolean,
): Map<string, number> | null {
  const paid = new Map(
    travellers.map((ship) => [ship.id, Math.min(ship.fuel, needed.get(ship.id) ?? 0)]),
  );
  const total = [...needed.values()].reduce((sum, value) => sum + value, 0);
  let missing = roundFuel(total - [...paid.values()].reduce((sum, value) => sum + value, 0));
  if (missing > 0 && !shareFuel) return null;
  const spare = (ship: Traveller) => ship.fuel - paid.get(ship.id)!;
  for (const ship of [...travellers].sort((left, right) => spare(right) - spare(left))) {
    const given = Math.min(missing, spare(ship));
    paid.set(ship.id, roundFuel(paid.get(ship.id)! + given));
    missing = roundFuel(missing - given);
  }
  return missing > 0 ? null : paid;
}

/** What a supply station charges for this amount of fuel, in minor units. */
export const fuelPrice = (units: number) =>
  Math.ceil(roundFuel(units) * travelConfig.fuelPriceMinorUnits);

/** Inhabited systems fill the tank, others provide the emergency reserve. */
export const fuelAfterStop = (ship: { fuel: number; maxFuel: number }, inhabited: boolean) =>
  inhabited ? ship.maxFuel : Math.max(ship.fuel, ship.maxFuel * travelConfig.emergencyFuelShare);

export function planJourney(
  travellers: readonly Traveller[],
  origin: SystemLocation,
  stops: readonly SystemLocation[],
  options: JourneyOptions,
  inhabited: (location: SystemLocation) => boolean,
): JourneyPlan {
  let ships = [...travellers];
  let from = origin;
  let affordable = true;
  const bought = new Map(travellers.map((ship) => [ship.id, 0]));
  const legs = stops.map((to) => {
    const leg = planLeg(ships, from, to, options.speedFactor);
    const paid = payFuel(ships, leg.fuel, options.shareFuel);
    affordable &&= paid !== null;
    ships = ships.map((ship) => {
      const rest = { ...ship, fuel: paid ? roundFuel(ship.fuel - paid.get(ship.id)!) : 0 };
      if (!options.refuel) return rest;
      // Nobody needs fuel at the last stop.
      if (inhabited(to) && to !== stops.at(-1)) {
        bought.set(ship.id, bought.get(ship.id)! + fuelPrice(ship.maxFuel - rest.fuel));
      }
      return { ...rest, fuel: fuelAfterStop(rest, inhabited(to)) };
    });
    from = to;
    return leg;
  });
  return {
    legs,
    fuel: new Map(
      travellers.map((ship) => [
        ship.id,
        roundFuel(legs.reduce((sum, leg) => sum + leg.fuel.get(ship.id)!, 0)),
      ]),
    ),
    affordable,
    fuelCost: bought,
  };
}

/** Distance the ships cover together at normal speed. */
function range(ships: readonly Traveller[], shareFuel: boolean): number {
  const rate = (ship: Traveller) => ship.profile.fuelPerDistance / ship.profile.fuelEfficiency;
  const sum = (value: (ship: Traveller) => number) =>
    ships.reduce((total, ship) => total + value(ship), 0);
  const reach = shareFuel
    ? sum((ship) => ship.fuel) / sum(rate)
    : Math.min(...ships.map((ship) => ship.fuel / rate(ship)));
  return reach * travelConfig.suggestionReach;
}

/**
 * Adds inhabited systems for refuelling where a section is out of range. Every added stop is the
 * reachable one closest to the next destination. Returns null if there is no such way.
 */
export function suggestStops(
  travellers: readonly Traveller[],
  origin: SystemLocation,
  stops: readonly SystemLocation[],
  shareFuel: boolean,
  inhabited: (location: SystemLocation) => boolean,
  inhabitedNear: (from: SystemLocation, to: SystemLocation, reach: number) => SystemLocation[],
): SystemLocation[] | null {
  const result: SystemLocation[] = [];
  let ships = [...travellers];
  let from = origin;
  const arrive = (location: SystemLocation) => {
    const { fuel } = planLeg(ships, from, location, 1);
    const paid = payFuel(ships, fuel, shareFuel);
    if (!paid) return false;
    ships = ships.map((ship) => {
      const rest = { ...ship, fuel: roundFuel(ship.fuel - paid.get(ship.id)!) };
      return { ...rest, fuel: fuelAfterStop(rest, inhabited(location)) };
    });
    from = location;
    result.push(location);
    return result.length <= travelConfig.maxStops;
  };
  for (const stop of stops) {
    let distance = distanceBetween(from, stop);
    while (distance > range(ships, shareFuel)) {
      const reach = range(ships, shareFuel);
      const [next] = inhabitedNear(from, stop, reach)
        .filter(
          (entry) =>
            distanceBetween(from, entry) <= reach && distanceBetween(entry, stop) < distance,
        )
        .sort((left, right) => distanceBetween(left, stop) - distanceBetween(right, stop));
      if (!next || !arrive(next)) return null;
      distance = distanceBetween(next, stop);
    }
    if (!arrive(stop)) return null;
  }
  return result;
}
