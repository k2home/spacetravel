import { describe, expect, it } from "vitest";
import { shipDesigns } from "../src/client/components/ShipSchematic.js";

describe("procedural ship top-down design references", () => {
  it("provides distinct hull and wing silhouettes for all initial ship classes", () => {
    const designs = Object.values(shipDesigns);
    expect(designs).toHaveLength(6);
    expect(new Set(designs.map((design) => design.hull)).size).toBe(6);
    expect(new Set(designs.map((design) => design.wings)).size).toBe(6);
  });

  it("defines non-empty hull, wing, and cockpit geometry", () => {
    for (const design of Object.values(shipDesigns)) {
      expect(design.hull.length).toBeGreaterThan(40);
      expect(design.wings.length).toBeGreaterThan(20);
      expect(design.cockpit.length).toBeGreaterThan(10);
      expect(design.engines.length).toBeGreaterThan(0);
    }
  });
});
