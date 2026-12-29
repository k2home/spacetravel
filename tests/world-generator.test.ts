import { describe, expect, it } from "vitest";
import { deriveSectorSeed, generateSector } from "../src/server/world/generator.js";
const seed = "test-galaxy-seed-that-is-long-enough",
  coords = { x: 12, y: -4, z: 2 };
describe("procedural galaxy generator", () => {
  it("derives stable seeds independent of generation order", () => {
    const a = deriveSectorSeed(seed, coords, 1);
    generateSector(seed, { x: 90, y: 1, z: -7 });
    expect(deriveSectorSeed(seed, coords, 1)).toBe(a);
  });
  it("generates equivalent data for equal seeds and versions", () =>
    expect(generateSector(seed, coords)).toEqual(generateSector(seed, coords)));
  it("keeps generator versions explicit", () => {
    expect(() => generateSector(seed, coords, 2)).toThrow(/unsupported/i);
    expect(generateSector(seed, coords).systems[0]?.id).toMatch(/^sys_[a-f0-9]{32}$/);
  });
  it("creates bounded 3D sectors and stable system/planet identities", () => {
    const s = generateSector(seed, coords);
    expect(s.coordinates).toEqual(coords);
    expect(s.systems.length).toBeGreaterThanOrEqual(24);
    expect(s.systems.length).toBeLessThanOrEqual(96);
    expect(new Set(s.systems.map((x) => x.id)).size).toBe(s.systems.length);
    for (const x of s.systems) {
      expect(x.planets.length).toBeGreaterThanOrEqual(1);
      expect(x.planets.length).toBeLessThanOrEqual(10);
      expect(new Set(x.planets.map((p) => p.id)).size).toBe(x.planets.length);
    }
  });
  it("rejects malformed seeds, versions and coordinates", () => {
    expect(() => deriveSectorSeed("short", coords, 1)).toThrow(/root seed/i);
    expect(() => deriveSectorSeed(seed, coords, 0)).toThrow(/version/i);
    expect(() => generateSector(seed, { x: 1.5, y: 0, z: 0 })).toThrow(/coordinate/i);
  });
});
