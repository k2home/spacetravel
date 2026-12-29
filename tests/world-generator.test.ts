import { describe, expect, it } from "vitest";
import {
  CURRENT_GENERATOR_VERSION,
  deriveSectorSeed,
  generateSector,
  getSectorGenerator,
} from "../src/server/world/generator.js";

const seed = "test-galaxy-seed-that-is-long-enough";
const coords = { x: 12, y: -4, z: 2 };

describe("procedural galaxy generator", () => {
  it("derives stable seeds independent of generation order", () => {
    const expected = deriveSectorSeed(seed, coords, 1);
    generateSector(seed, { x: 90, y: 1, z: -7 });
    expect(deriveSectorSeed(seed, coords, 1)).toBe(expected);
  });

  it("generates equivalent data for equal seeds and versions", () => {
    expect(generateSector(seed, coords, 1)).toEqual(generateSector(seed, coords, 1));
    expect(generateSector(seed, coords, 2)).toEqual(generateSector(seed, coords, 2));
  });

  it("keeps published generator versions available and additive", () => {
    expect(CURRENT_GENERATOR_VERSION).toBe(2);
    expect(getSectorGenerator(1)).toBeTypeOf("function");
    expect(getSectorGenerator(2)).toBeTypeOf("function");
    expect(() => generateSector(seed, coords, 3)).toThrow(/unsupported/i);
    expect(generateSector(seed, coords, 1).seed).toBe(
      "83e30cb0f7633b397f3f09c38418ee553deecc7efd341bf2e51aaf60db87fa68",
    );
    expect(generateSector(seed, coords, 1).systems[0]?.id).toBe(
      "sys_29b3664d68d239bf6e9f2aa0d6fb0545",
    );
    expect(generateSector(seed, coords, 2).systems[0]?.id).not.toBe(
      generateSector(seed, coords, 1).systems[0]?.id,
    );
  });

  it("models vertical disk thickness in v2 without changing v1 output", () => {
    const v1Near = generateSector(seed, { x: 0, y: 0, z: 0 }, 1);
    const v1Far = generateSector(seed, { x: 0, y: 0, z: 50_000 }, 1);
    const v2Near = generateSector(seed, { x: 0, y: 0, z: 0 }, 2);
    const v2Far = generateSector(seed, { x: 0, y: 0, z: 50_000 }, 2);

    expect(v1Near.galacticRegion).toBe("core");
    expect(v1Far.galacticRegion).toBe("core");
    expect(v2Near.galacticRegion).toBe("core");
    expect(v2Far.galacticRegion).toBe("sparse");
  });

  it("creates bounded 3D sectors and stable system/planet identities", () => {
    const sector = generateSector(seed, coords);
    expect(sector.coordinates).toEqual(coords);
    expect(sector.systems.length).toBeGreaterThanOrEqual(24);
    expect(sector.systems.length).toBeLessThanOrEqual(96);
    expect(new Set(sector.systems.map((system) => system.id)).size).toBe(sector.systems.length);

    for (const system of sector.systems) {
      expect(system.star.generatorVersion).toBe(CURRENT_GENERATOR_VERSION);
      expect(
        system.locations.every(
          (location) => location.generatorVersion === CURRENT_GENERATOR_VERSION,
        ),
      ).toBe(true);
      expect(
        system.planets.every((planet) => planet.generatorVersion === CURRENT_GENERATOR_VERSION),
      ).toBe(true);
      expect(system.planets.length).toBeGreaterThanOrEqual(1);
      expect(system.planets.length).toBeLessThanOrEqual(10);
      expect(new Set(system.planets.map((planet) => planet.id)).size).toBe(system.planets.length);
    }
  });

  it("produces the same sector under concurrent generation calls", async () => {
    const expected = generateSector(seed, coords, 2);
    const results = await Promise.all(
      Array.from({ length: 12 }, () => Promise.resolve(generateSector(seed, coords, 2))),
    );
    for (const result of results) expect(result).toEqual(expected);
  });

  it("rejects malformed seeds, versions and coordinates", () => {
    expect(() => deriveSectorSeed("short", coords, 1)).toThrow(/root seed/i);
    expect(() => deriveSectorSeed(seed, coords, 0)).toThrow(/version/i);
    expect(() => generateSector(seed, { x: 1.5, y: 0, z: 0 })).toThrow(/coordinate/i);
  });
});
