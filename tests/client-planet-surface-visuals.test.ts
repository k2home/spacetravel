import { describe, expect, it } from "vitest";
import {
  getTerrainVisualSeed,
  shadeTerrainColor,
} from "../src/client/components/planetSurfaceVisuals.js";

describe("deterministic planet surface visual details", () => {
  it("derives repeatable tile details from planet identity and tile index", () => {
    expect(getTerrainVisualSeed("pln_example", 42)).toBe(getTerrainVisualSeed("pln_example", 42));
    expect(getTerrainVisualSeed("pln_example", 42)).not.toBe(
      getTerrainVisualSeed("pln_example", 43),
    );
    expect(getTerrainVisualSeed("pln_example", 42)).not.toBe(getTerrainVisualSeed("pln_other", 42));
  });

  it("keeps terrain color variation within RGB channel bounds", () => {
    expect(shadeTerrainColor(0x102030, 12)).toBe(0x1c2c3c);
    expect(shadeTerrainColor(0xfafafa, 12)).toBe(0xffffff);
    expect(shadeTerrainColor(0x050505, -12)).toBe(0x000000);
  });
});
