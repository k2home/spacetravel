/** Everything about sound that can be decided without a browser. */
export type Channel = "music" | "effects" | "ambience";
export type Scene = "ship" | "station" | "planet" | "space";
export type Effect =
  | "click"
  | "confirm"
  | "error"
  | "notification"
  | "launch"
  | "trade"
  | "build"
  | "mining"
  | "combat"
  | "scan"
  | "message";

const scenes: ReadonlyArray<readonly [string, Scene]> = [
  ["/galaxy", "space"],
  ["/system", "space"],
  ["/planet", "planet"],
  ["/stations", "station"],
  ["/market", "station"],
  ["/missions", "station"],
  ["/factions", "station"],
];

/** The place that belongs to a page. Everything else happens aboard the own ship. */
export function sceneFor(path: string): Scene {
  return scenes.find(([start]) => path === start || path.startsWith(start + "/"))?.[1] ?? "ship";
}

const sent: ReadonlyArray<readonly [string, Effect | null]> = [
  // The player did not ask for this one.
  ["/api/notifications/", null],
  ["/api/navigation/refuel", "confirm"],
  ["/api/navigation", "launch"],
  ["/api/fleets", "confirm"],
  ["/api/encounters", "combat"],
  ["/api/mining", "mining"],
  ["/api/exploration/sale", "trade"],
  ["/api/exploration", "scan"],
  ["/api/market", "trade"],
  ["/api/trades", "trade"],
  ["/api/shipyard/ships/repair", "build"],
  ["/api/shipyard/ships", "trade"],
  ["/api/shipyard", "build"],
  ["/api/ships/modules", "build"],
  ["/api/bases", "build"],
  ["/api/crafting", "build"],
  ["/api/research/blueprints/purchase", "trade"],
  ["/api/research", "build"],
  ["/api/crew/development", "build"],
  ["/api/crew/ships", "trade"],
  ["/api/incidents", "trade"],
  ["/api/social/messages", "message"],
];

/** The sound after the server has accepted a command. Previews with GET stay silent. */
export function effectFor(path: string): Effect | null {
  const found = sent.find(([start]) => path.startsWith(start));
  return found ? found[1] : "confirm";
}

/** Chords as frequencies in hertz: wide, slow and without a clear major or minor. */
export const chords: ReadonlyArray<readonly number[]> = [
  [55, 110, 164.81, 246.94, 329.63],
  [43.65, 87.31, 174.61, 220, 329.63],
  [65.41, 98, 196, 246.94, 293.66],
  [49, 98, 146.83, 220, 329.63],
];
export const chordSeconds = 18;

/** Loudness is perceived roughly in squares, so the middle of a control sounds half as loud. */
export function gainFor(percent: number): number {
  return (Math.min(100, Math.max(0, percent)) / 100) ** 2;
}
