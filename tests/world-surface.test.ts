import { describe, expect, it } from "vitest";
import {
  PLANET_SURFACE_HEIGHT,
  PLANET_SURFACE_WIDTH,
  generatePlanetSurface,
} from "../src/server/world/surface.js";

describe("planet surface generation", () => {
  it("is deterministic and creates a bounded terrain grid", () => {
    const planetId = "pln_" + "a".repeat(32);
    const first = generatePlanetSurface(planetId, "rocky");
    const second = generatePlanetSurface(planetId, "rocky");
    expect(first).toEqual(second);
    expect(first.terrain).toHaveLength(PLANET_SURFACE_WIDTH * PLANET_SURFACE_HEIGHT);
    expect(first.width).toBe(PLANET_SURFACE_WIDTH);
    expect(first.height).toBe(PLANET_SURFACE_HEIGHT);
    expect(first.landingZones.length).toBeGreaterThan(0);
    expect(first.landingZones.length).toBeLessThanOrEqual(4);
    for (const zone of first.landingZones) {
      expect(zone.x).toBeGreaterThanOrEqual(0);
      expect(zone.x).toBeLessThan(PLANET_SURFACE_WIDTH);
      expect(zone.y).toBeGreaterThanOrEqual(0);
      expect(zone.y).toBeLessThan(PLANET_SURFACE_HEIGHT);
      expect(["water", "cloud"]).not.toContain(zone.terrain);
    }
  });

  it("does not create landing zones on gas giants", () => {
    const surface = generatePlanetSurface("pln_" + "b".repeat(32), "gas-giant");
    expect(surface.canLand).toBe(false);
    expect(surface.landingZones).toEqual([]);
    expect(new Set(surface.terrain)).toEqual(new Set(["cloud"]));
  });

  it("changes terrain when the planet identity changes", () => {
    const first = generatePlanetSurface("pln_" + "c".repeat(32), "ice");
    const second = generatePlanetSurface("pln_" + "d".repeat(32), "ice");
    expect(first.terrain).not.toEqual(second.terrain);
  });

  it("rejects malformed planet identities", () => {
    expect(() => generatePlanetSurface("planet-invalid", "rocky")).toThrow(
      "Invalid planet identity",
    );
  });
});
