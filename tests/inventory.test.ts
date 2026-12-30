import { describe, expect, it } from "vitest";
import {
  capacityPercent,
  fittingQuantity,
  visibleStacks,
} from "../src/client/views/inventoryModel.js";

describe("inventory cargo capacity model", () => {
  it("calculates a bounded capacity percentage", () => {
    expect(capacityPercent(25, 100)).toBe(25);
    expect(capacityPercent(120, 100)).toBe(100);
    expect(capacityPercent(-10, 100)).toBe(0);
    expect(capacityPercent(10, 0)).toBe(0);
    expect(capacityPercent(Number.NaN, 100)).toBe(0);
  });
});

describe("inventory item model", () => {
  const stack = {
    id: "a",
    itemId: "ore",
    name: "Eisenerz",
    category: "resource",
    quantity: 10,
    unitWeightGrams: 100,
    unitVolumeCm3: 50,
  };
  const target = {
    id: "hold",
    capacityWeightGrams: 1_000,
    capacityVolumeCm3: 300,
    usedWeightGrams: 0,
    usedVolumeCm3: 0,
  };

  it("limits transfers by the scarcer of weight and volume", () => {
    expect(fittingQuantity(stack, target)).toBe(6);
    expect(fittingQuantity(stack, { ...target, usedWeightGrams: 750 })).toBe(2);
    expect(fittingQuantity(stack, { ...target, usedVolumeCm3: 300 })).toBe(0);
    expect(fittingQuantity(stack, { ...target, usedVolumeCm3: 900 })).toBe(0);
    expect(fittingQuantity({ ...stack, unitWeightGrams: 0, unitVolumeCm3: 0 }, target)).toBe(10);
  });

  it("filters and orders stacks without changing the source list", () => {
    const water = { ...stack, id: "b", name: "Wasser", category: "consumable", quantity: 40 };
    const source = [water, stack];
    const all = { search: "", category: "", order: "name" as const };
    expect(visibleStacks(source, all)).toEqual([stack, water]);
    expect(visibleStacks(source, { ...all, order: "quantity" })).toEqual([water, stack]);
    expect(visibleStacks(source, { ...all, search: " eisen " })).toEqual([stack]);
    expect(visibleStacks(source, { ...all, category: "consumable" })).toEqual([water]);
    expect(source).toEqual([water, stack]);
  });
});
