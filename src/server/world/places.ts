import type { StarSystem } from "./generator.js";
import { bodiesOf, surfaceOf } from "./moons.js";

/** Where in a system a ship is. The galaxy map leads to systems, the system map to these places. */
export interface LocalPlace {
  readonly id: string;
  readonly kind: "station" | "orbit" | "landing-zone" | "location";
  /** Type of the planet, moon or location, or the terrain of a landing zone. */
  readonly type: string;
  /** Set for orbits and landing zones. */
  readonly bodyId?: string;
  readonly orbitalIndex?: number;
  readonly moonIndex?: number | null;
  /** Position among the landing zones of the planet or moon. */
  readonly zoneIndex?: number;
}

export const STATION_PLACE = "station";

/** Finds a place by its identity. Whether a player knows it has to be checked separately. */
export function placeIn(system: StarSystem, id: string): LocalPlace | null {
  if (id === STATION_PLACE) {
    return system.npcPresence ? { id, kind: "station", type: "station" } : null;
  }
  const location = system.locations.find((entry) => entry.id === id);
  if (location) return { id, kind: "location", type: location.type };
  for (const body of bodiesOf(system)) {
    const { id: bodyId, orbitalIndex, moonIndex } = body;
    const at = { bodyId, orbitalIndex, moonIndex };
    if (bodyId === id) return { id, kind: "orbit", type: body.type, ...at };
    if (!id.startsWith("land_")) continue;
    const { landingZones } = surfaceOf(body);
    const zoneIndex = landingZones.findIndex((zone) => zone.id === id);
    if (zoneIndex >= 0) {
      return { id, kind: "landing-zone", type: landingZones[zoneIndex]!.terrain, ...at, zoneIndex };
    }
  }
  return null;
}
