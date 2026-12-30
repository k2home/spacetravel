import { describe, expect, it } from "vitest";
import { shipUpgradeDeckSlots } from "../src/client/components/ShipUpgradeDeckPreview.js";

describe("2.5D ship upgrade deck reference", () => {
  it("defines unique module bay identities and four-corner deck geometry", () => {
    const ids = shipUpgradeDeckSlots.map((slot) => slot.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(["drive", "reactor", "cargo", "utility"]);

      const corners = slot.points.trim().split(/\s+/);
      const corners = slot.points.trim().split(/\\s+/);
      expect(corners).toHaveLength(4);
        expect(corner).toMatch(/^\d+,\d+$/);
        expect(corner).toMatch(/^\\d+,\\d+$/);
      }
      expect(slot.label.length).toBeGreaterThan(0);
    }
  });
});
