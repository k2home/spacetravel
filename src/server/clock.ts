/**
 * The server clock is the only authority for game timestamps.
 * Clients may send durations or intent, never authoritative timestamps.
 */
export interface Clock {
  now(): Date;
  nowMs(): number;
}

export const systemClock: Clock = Object.freeze({
  now: () => new Date(),
  nowMs: () => Date.now(),
});
