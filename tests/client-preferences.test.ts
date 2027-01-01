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
        musicVolume: -10,
        effectsVolume: 40.4,
      }),
    ).toEqual({
      language: "en",
      fontScale: 1.3,
      soundEnabled: false,
      musicVolume: 0,
      effectsVolume: 40,
      ambienceVolume: defaultPreferences.ambienceVolume,
      motion: true,
    });
  });

  it("spreads the single volume of earlier versions", () => {
    expect(normalizePreferences({ soundVolume: 20 })).toMatchObject({
      musicVolume: 20,
      effectsVolume: 20,
      ambienceVolume: 20,
    });
  });

  it("rejects unknown languages and keeps valid intermediate font scales", () => {
    expect(normalizePreferences({ language: "fr", fontScale: 1.15 }).language).toBe("de");
    expect(normalizePreferences({ fontScale: 1.15 }).fontScale).toBe(1.15);
  });
});
