import type { ManagedShip } from "./service.js";

export type ShipSystem = "weapons" | "drive" | "shields" | "sensors" | "lifeSupport";

/** Provisional balancing values (roadmap section 23). Weapons and drive have theirs elsewhere. */
export const failureConfig = {
  /** Share of the shields and of the aim that is left. */
  shields: 0.5,
  sensors: 0.5,
  /** Below this share of the hull the life support fails. */
  lifeSupportBelow: 0.35,
} as const;

const zones = { bow: "weapons", aft: "drive", port: "shields", starboard: "sensors" } as const;

/** Systems that do not work properly until the ship is repaired. */
export function failuresOf(
  ship: Pick<ManagedShip, "hull" | "maxHull" | "damageZones">,
): ShipSystem[] {
  return [
    ...ship.damageZones.map((zone) => zones[zone]),
    ...(ship.hull < ship.maxHull * failureConfig.lifeSupportBelow ? ["lifeSupport" as const] : []),
  ];
}

export const usableShield = (
  ship: Pick<ManagedShip, "hull" | "maxHull" | "damageZones" | "maxShield">,
): number =>
  failuresOf(ship).includes("shields")
    ? Math.round(ship.maxShield * failureConfig.shields)
    : ship.maxShield;
