/** What a player can be told outside of the game. Every kind can be chosen on its own. */
export const alertKinds = [
  "danger",
  "travel",
  "work",
  "trade",
  "people",
  "crew",
  "progress",
] as const;
export type AlertKind = (typeof alertKinds)[number];
export type AlertLanguage = "de" | "en";
