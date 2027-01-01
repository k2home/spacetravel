import { describe, expect, it } from "vitest";
import { getMoonLayout, getSystemOrbitLayout } from "../src/client/components/SystemOrbitMap.js";

describe("procedural star system visualization", () => {
  it("places every generated planet on a distinct, deterministic orbit", () => {
    const planets = [
      { id: "outer", type: "ice" as const, orbitalIndex: 2 },
      { id: "inner", type: "rocky" as const, orbitalIndex: 0 },
      { id: "middle", type: "gas-giant" as const, orbitalIndex: 1 },
    ];
    const layout = getSystemOrbitLayout(planets);

    expect(layout.map((planet) => planet.id)).toEqual(["inner", "middle", "outer"]);
    expect(layout.map((planet) => planet.radiusX)).toEqual([78, 134, 190]);
    expect(layout.every((planet) => Number.isFinite(planet.x) && Number.isFinite(planet.y))).toBe(
      true,
    );
    expect(getSystemOrbitLayout(planets)).toEqual(layout);
  });

  it("keeps all ten generated orbital tracks inside the system viewport", () => {
    const planets = Array.from({ length: 10 }, (_, orbitalIndex) => ({
      id: "planet-" + orbitalIndex,
      type: "rocky" as const,
      orbitalIndex,
    }));
    const layout = getSystemOrbitLayout(planets);

    expect(layout).toHaveLength(10);
    expect(layout.every((planet) => planet.x >= 40 && planet.x <= 720)).toBe(true);
    expect(layout.every((planet) => planet.y >= 40 && planet.y <= 380)).toBe(true);
    expect(new Set(layout.map((planet) => planet.radiusX)).size).toBe(10);
  });

  it("lets planets and moons move on their orbits, the inner ones faster", () => {
    const planets = [0, 3].map((orbitalIndex) => ({
      id: "planet-" + orbitalIndex,
      type: "rocky" as const,
      orbitalIndex,
      moons: [{ id: "moon-" + orbitalIndex, type: "ice" as const, moonIndex: 0 }],
    }));
    const still = getSystemOrbitLayout(planets);
    const moved = getSystemOrbitLayout(planets, 0, 5);
    const angle = (index: number, layout: typeof still) =>
      Math.atan2((layout[index]!.y - 210) / 0.48, layout[index]!.x - 380);
    const [inner, outer] = [0, 1].map((index) => angle(index, moved) - angle(index, still));
    expect(moved.map((planet) => planet.radiusX)).toEqual(still.map((planet) => planet.radiusX));
    expect(inner).toBeGreaterThan(outer!);
    expect(outer).toBeGreaterThan(0);
    expect(getMoonLayout(still[0]!, 0, 5)[0]!.x).not.toBe(getMoonLayout(still[0]!)[0]!.x);
  });

  it("returns an empty layout for systems without planets", () => {
    expect(getSystemOrbitLayout([])).toEqual([]);
  });
});
