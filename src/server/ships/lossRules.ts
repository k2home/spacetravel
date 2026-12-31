import type { Danger } from "../combat/rules.js";
import type { ManagedShip } from "./service.js";

/** Provisional balancing values (roadmap section 23). All tuning of lost ships is here. */
export const lossConfig = {
  /** Chance that a defeat destroys the ship, by danger of the area. */
  chance: { secure: 0, guarded: 0, dangerous: 0.3 } satisfies Record<Danger, number>,
  /** Old war machines take no prisoners. */
  dronesFactor: 1.5,
  /** Shields protect up to this share, reached with this many points. */
  shieldShare: 0.5,
  fullShield: 300,
  /** Each damaged part of the ship raises the chance by this share. */
  damageShare: 0.15,
  beaconModuleId: "rescue-beacon",
  beaconFactor: 0.2,
  vaultModuleId: "secure-vault",
  protectedCategories: ["equipment", "consumable", "commodity"],
  rebuildShare: 0.6,
  rebuildDays: 14,
  maxShips: 20,
  substituteName: "Pioneer",
  sweepMs: 60_000,
} as const;

export const isProtected = (category: string) =>
  (lossConfig.protectedCategories as readonly string[]).includes(category);

/** Depends on the area, the enemy, the defence and the condition of the ship. */
export function lossChance(
  danger: Danger,
  ship: Pick<ManagedShip, "maxShield" | "damageZones" | "modules">,
  drones = false,
): number {
  const { shieldShare, fullShield, damageShare, dronesFactor, beaconFactor } = lossConfig;
  const defence = 1 - Math.min(1, ship.maxShield / fullShield) * shieldShare;
  const condition = 1 + ship.damageZones.length * damageShare;
  const beacon = Object.values(ship.modules).includes(lossConfig.beaconModuleId) ? beaconFactor : 1;
  return Math.min(
    1,
    lossConfig.chance[danger] * defence * condition * beacon * (drones ? dronesFactor : 1),
  );
}
