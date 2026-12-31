import { useEffect, useSyncExternalStore } from "react";
import type { ApiResponses } from "../../shared/contracts.js";
import { readApi } from "./http.js";

export type GameRules = ApiResponses["/api/rules"];

const maxAgeMs = 60_000;
let rules: GameRules | null = null;
let askedAt = -Infinity;
const listeners = new Set<() => void>();

async function refresh(): Promise<void> {
  if (Date.now() - askedAt < maxAgeMs) return;
  askedAt = Date.now();
  try {
    rules = await readApi<GameRules>("/api/rules");
    for (const listener of listeners) listener();
  } catch {
    // The next page that needs the rules asks again.
    askedAt = -Infinity;
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Values that administrators can change, for explanations and estimates. Null until known. */
export function useGameRules(): GameRules | null {
  useEffect(() => void refresh(), []);
  return useSyncExternalStore(subscribe, () => rules);
}

/** Fills the numbers into a translated text. Unknown ones appear as a dash. */
export const fillIn = (
  text: string,
  numbers: Readonly<Record<string, number | string | undefined>>,
): string => text.replace(/\{(\w+)\}/g, (_, name: string) => String(numbers[name] ?? "–"));

/** Whole percent of a share. */
export const percentOf = (share: number | undefined): number | undefined =>
  share === undefined ? undefined : Number((share * 100).toFixed(1));
