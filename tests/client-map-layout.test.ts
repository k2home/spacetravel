import { describe, expect, it } from "vitest";
import { getPlaceLayout, getSystemOrbitLayout } from "../src/client/components/SystemOrbitMap.js";
import { centerOn, placeLabels, spreadMarkers, zoomAround } from "../src/client/views/mapLayout.js";

describe("map layout", () => {
  const markers = [
    { id: "a", x: 100, y: 100 },
    { id: "b", x: 104, y: 100 },
    { id: "c", x: 104, y: 100 },
    { id: "d", x: 400, y: 300 },
  ];

  it("separates close markers and leaves others in place", () => {
    const placed = spreadMarkers(markers, 1, 24);
    const [a, b, c, d] = ["a", "b", "c", "d"].map((id) => placed.get(id)!);
    for (const [left, right] of [
      [a!, b!],
      [a!, c!],
      [b!, c!],
    ] as const) {
      expect(Math.hypot(left.x - right.x, left.y - right.y)).toBeGreaterThan(18);
    }
    expect(d).toEqual(markers[3]);
    expect(spreadMarkers([...markers].reverse(), 1, 24)).toEqual(placed);
  });

  it("returns to the exact places while zooming in", () => {
    const placed = spreadMarkers(markers.slice(0, 2), 10, 24);
    expect(placed.get("a")).toEqual(markers[0]);
    expect(placed.get("b")).toEqual(markers[1]);
  });

  it("zooms around the pointer within the limits", () => {
    const limits = { min: 1, max: 2.5 };
    const view = { zoom: 1, pan: { x: 10, y: 0 } };
    const next = zoomAround(view, 2, { x: 110, y: 40 }, limits);
    // The map point below the pointer stays there.
    expect((110 - next.pan.x) / next.zoom).toBeCloseTo((110 - view.pan.x) / view.zoom);
    expect((40 - next.pan.y) / next.zoom).toBeCloseTo(40);
    expect(zoomAround(view, 9, { x: 0, y: 0 }, limits).zoom).toBe(2.5);
  });

  it("brings a place into the middle at every zoom", () => {
    expect(centerOn({ x: 400, y: 300 }, 2)).toEqual({ x: 0, y: 0 });
    const pan = centerOn({ x: 500, y: 100 }, 1.5);
    // The same transformation as on the map: around its middle, then moved.
    expect((500 - 400) * 1.5 + pan.x).toBe(0);
    expect((100 - 300) * 1.5 + pan.y).toBe(0);
  });

  it("leaves out names that would cover a star or another name", () => {
    const label = (id: string, x: number, y: number) => ({ id, text: "System-1", x, y });
    const labels = [label("a", 100, 100), label("b", 110, 104), label("c", 300, 100)];
    const ids = (always: string[], stars: Array<{ x: number; y: number; radius: number }> = []) =>
      placeLabels(labels, stars, 12, new Set(always)).map((entry) => entry.id);
    expect(ids([])).toEqual(["a", "c"]);
    expect(ids(["b"])).toEqual(["b", "c"]);
    expect(ids([], [{ x: 300, y: 104, radius: 5 }])).toEqual(["a"]);
    expect(ids(["c"], [{ x: 300, y: 104, radius: 5 }])).toEqual(["c", "a"]);
  });

  it("turns the system map without changing the orbits", () => {
    const planets = [{ id: "p", type: "ice" as const, orbitalIndex: 1 }];
    const [still] = getSystemOrbitLayout(planets);
    const [turned] = getSystemOrbitLayout(planets, Math.PI);
    expect(turned!.radiusX).toBe(still!.radiusX);
    expect(turned!.x + still!.x).toBeCloseTo(760);
    const places = [{ id: "s", kind: "station" as const, label: "S" }];
    expect(getPlaceLayout(places, 2 * Math.PI)[0]!.x).toBeCloseTo(getPlaceLayout(places)[0]!.x);
  });
});
