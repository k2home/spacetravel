import type { ManagedShip } from "../ships/service.js";

export type PirateType = "raider" | "swarm" | "armoured" | "jammer";
export type EnemyType = PirateType | "drones";
export type WeaponKind = "pulse-laser" | "ion-cannon" | "railgun";

export const enemyTypes: readonly EnemyType[] = ["raider", "swarm", "armoured", "jammer", "drones"];

interface Matchup {
  /** Missing where the name follows from the area. */
  readonly name?: string;
  readonly weakness: WeaponKind | null;
  readonly resistance: WeaponKind | null;
}

/** Every weapon has an enemy for which it is the best choice. */
export const enemyMatchups: Readonly<Record<EnemyType, Matchup>> = {
  raider: { weakness: null, resistance: null },
  swarm: { name: "Jägerschwarm", weakness: "pulse-laser", resistance: "railgun" },
  armoured: { name: "Panzerkorvette", weakness: "railgun", resistance: "pulse-laser" },
  jammer: { name: "Störschiff", weakness: "ion-cannon", resistance: null },
  drones: { weakness: "ion-cannon", resistance: null },
};

const weapons: readonly WeaponKind[] = ["pulse-laser", "ion-cannon", "railgun"];

/** Better qualities of a weapon belong to the same kind. */
export const weaponsOf = (ship: Pick<ManagedShip, "modules">): WeaponKind[] =>
  [ship.modules.weapon, ship.modules.weapon2].flatMap((id) =>
    weapons.filter((kind) => id?.split(".")[0] === kind),
  );
