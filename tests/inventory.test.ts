import { describe, expect, it } from "vitest";
import { capacityPercent, sumCargoCapacity } from "../src/client/views/inventoryModel.js";

describe("inventory cargo capacity model", () => {
  it("calculates a bounded capacity percentage", () => {
    expect(capacityPercent(25, 100)).toBe(25);
    expect(capacityPercent(120, 100)).toBe(100);
    expect(capacityPercent(-10, 100)).toBe(0);
    expect(capacityPercent(10, 0)).toBe(0);
    expect(capacityPercent(Number.NaN, 100)).toBe(0);
  });

  it("aggregates only the supplied authoritative ship capacity values", () => {
    expect(
      sumCargoCapacity([
        { cargoUsed: 12, cargoCapacity: 30 },
        { cargoUsed: 8, cargoCapacity: 20 },
      ]),
    ).toEqual({ used: 20, capacity: 50, available: 30 });
  });

  it("does not report negative available capacity for inconsistent data", () => {
    expect(sumCargoCapacity([{ cargoUsed: 15, cargoCapacity: 10 }])).toEqual({
      used: 15,
      capacity: 10,
      available: 0,
    });
  });
});
