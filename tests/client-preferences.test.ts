import { describe, expect, it } from "vitest";
import { defaultPreferences, normalizePreferences } from "../src/client/preferences/model.js";

describe("client preferences", () => {
  it("uses safe defaults for missing or malformed stored data", () => {
    expect(normalizePreferences(null)).toEqual(defaultPreferences);
    expect(normalizePreferences("not-an-object")).toEqual(defaultPreferences);
  });

  it("normalizes persisted values and clamps numeric settings", () => {
    expect(
      normalizePreferences({
        language: "en",
        fontScale: 9,
        soundEnabled: false,
        soundVolume: -10,
      }),
    ).toEqual({
      language: "en",
      fontScale: 1.3,
      soundEnabled: false,
      soundVolume: 0,
    });
  });

  it("rejects unknown languages and keeps valid intermediate font scales", () => {
    expect(normalizePreferences({ language: "fr", fontScale: 1.15 }).language).toBe("de");
    expect(normalizePreferences({ fontScale: 1.15 }).fontScale).toBe(1.15);
  });
});
