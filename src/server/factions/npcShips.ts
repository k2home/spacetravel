import { createHash } from "node:crypto";
import type { Faction } from "./factions.js";

export type NpcRole = "trader" | "miner" | "patrol" | "explorer";

export interface NpcShip {
  readonly id: string;
  readonly name: string;
  readonly role: NpcRole;
  readonly faction: string;
  /** The ship leaves the system at this time. */
  readonly leavesAt: string;
}

/** Provisional values (roadmap section 23). */
export const npcShipConfig = {
  berths: 7,
  /** Share of the time in which a berth is taken. */
  busy: 0.6,
  /** Share of the ships that do what their faction is known for. */
  usualShare: 0.5,
  shortestStayHours: 3,
  longestStayHours: 12,
} as const;

const names = [
  "Morgenstern",
  "Fernweh",
  "Silberpfeil",
  "Nordwind",
  "Heimkehr",
  "Libelle",
  "Wegwarte",
  "Kobalt",
  "Albatros",
  "Seidenstraße",
  "Zenit",
  "Bernstein",
];
const preferred: Readonly<Record<string, NpcRole>> = {
  "trade-league": "trader",
  "science-union": "explorer",
  "miners-guild": "miner",
  "frontier-alliance": "patrol",
};
const roles: readonly NpcRole[] = ["trader", "trader", "miner", "patrol", "explorer"];

/**
 * Ships of a faction in one of its systems. They follow from system and time alone, so nothing is
 * stored, every player sees the same ones and none has to be simulated while nobody looks.
 */
export function npcShipsAt(systemId: string, faction: Faction, now: Date): NpcShip[] {
  const hour = Math.floor(now.getTime() / 3_600_000);
  const { berths, busy, shortestStayHours, longestStayHours } = npcShipConfig;
  return Array.from({ length: berths }, (_, berth): NpcShip | null => {
    const share = (...parts: Array<string | number>) => {
      const seed = ["npc-ship/v1", systemId, berth, ...parts].join("/");
      return createHash("sha256").update(seed).digest().readUInt32BE() / 2 ** 32;
    };
    const span = longestStayHours - shortestStayHours + 1;
    const stay = shortestStayHours + Math.floor(share("stay") * span);
    const offset = Math.floor(share("offset") * stay);
    const visit = Math.floor((hour + offset) / stay);
    if (share(visit, "busy") >= busy) return null;
    const usual = preferred[faction.id];
    return {
      id: `npc:${systemId}:${berth}:${visit}`,
      name: `${names[Math.floor(share(visit, "name") * names.length)]} ${1 + Math.floor(share(visit, "number") * 99)}`,
      role:
        usual && share(visit, "usual") < npcShipConfig.usualShare
          ? usual
          : roles[Math.floor(share(visit, "role") * roles.length)]!,
      faction: faction.name,
      leavesAt: new Date(((visit + 1) * stay - offset) * 3_600_000).toISOString(),
    };
  }).filter((ship) => ship !== null);
}
