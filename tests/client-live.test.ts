import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseLiveMessage, retryDelay, throttled } from "../src/client/api/live.js";

describe("live client", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("understands only known messages", () => {
    expect(parseLiveMessage('{"type":"changed","topic":"crew"}')).toBe("crew");
    expect(parseLiveMessage('{"type":"resync"}')).toBeNull();
    for (const other of ['{"type":"beat"}', '{"type":"changed","topic":"x"}', "null", "{", 5]) {
      expect(parseLiveMessage(other)).toBeUndefined();
    }
  });

  it("waits longer after each failed attempt, but never too long", () => {
    expect(retryDelay(0, 0)).toBe(500);
    expect(retryDelay(3, 1)).toBe(8_000);
    expect(retryDelay(500, 1)).toBe(30_000);
  });

  it("merges a burst into one reload now and one afterwards", () => {
    const run = vi.fn();
    const { call, cancel } = throttled(run, 2_000);
    for (let index = 0; index < 5; index += 1) call();
    expect(run).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(2_000);
    expect(run).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(10_000);
    expect(run).toHaveBeenCalledTimes(2);
    call();
    call();
    cancel();
    vi.advanceTimersByTime(10_000);
    expect(run).toHaveBeenCalledTimes(3);
  });
});
