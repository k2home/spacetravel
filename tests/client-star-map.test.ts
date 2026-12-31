import { describe, expect, it } from "vitest";
import {
  createCloudNoise,
  nebulaPixels,
  sceneSeed,
  starRadius,
} from "../src/client/components/starMapVisuals.js";
import { shipPosition, type SystemLocation, type Trip } from "../src/client/views/travelModel.js";

describe("scenery of the star map", () => {
  it("looks the same for the same sector and different for another", () => {
    const seed = sceneSeed({ x: 1, y: -2, z: 3 });
    expect(sceneSeed({ x: 1, y: -2, z: 3 })).toBe(seed);
    expect(sceneSeed({ x: -2, y: 1, z: 3 })).not.toBe(seed);
    expect(nebulaPixels("core", seed, 16)).toEqual(nebulaPixels("core", seed, 16));
    expect(nebulaPixels("core", seed, 16)).not.toEqual(nebulaPixels("cluster", seed, 16));
  });

  it("repeats without seams", () => {
    const noise = createCloudNoise(7, 3, 4);
    for (const at of [0.1, 0.5, 0.93]) {
      expect(noise(1, at)).toBeCloseTo(noise(0, at));
      expect(noise(0.9999, at)).toBeCloseTo(noise(0, at), 1);
      expect(noise(at, 1.25)).toBeCloseTo(noise(at, 0.25));
    }
  });

  it("stays dark enough for markers and names in every region", () => {
    for (const region of ["core", "spiral-arm", "cluster", "sparse", "unknown"]) {
      const pixels = nebulaPixels(region, 11, 48);
      const average = pixels.reduce((sum, value, index) => sum + (index % 4 < 3 ? value : 0), 0);
      expect(average / (48 * 48 * 3), region).toBeLessThan(70);
      expect(pixels[3]).toBe(255);
    }
  });

  it("keeps stars within the size of their marker", () => {
    expect(starRadius(0)).toBe(2.5);
    expect(starRadius(100)).toBe(8);
  });
});

describe("position of the own ship", () => {
  const place = (x: number, localX: number): SystemLocation => ({
    systemId: `s${x}`,
    name: "S",
    sector: { x, y: 0, z: 0 },
    localX,
    localY: 1_000,
    localZ: 0,
  });
  const trip = {
    origin: place(0, 100_000),
    destination: place(1, 60_000),
    startedAt: "2026-12-31T10:00:00Z",
    arrivesAt: "2026-12-31T11:00:00Z",
  } as Trip;
  const at = (time: string) =>
    shipPosition({ location: trip.origin, trip }, Date.parse(`2026-12-31T${time}Z`));

  it("is the system of a waiting ship", () => {
    const location = place(4, 5);
    expect(shipPosition({ location, trip: null }, 0)).toBe(location);
  });

  it("crosses into the next sector on the way", () => {
    expect(at("10:00:00")).toMatchObject({ sector: { x: 0 }, localX: 100_000, localY: 1_000 });
    // 200,000 units lie between both systems, the sector ends after 20,000 of them.
    expect(at("10:30:00")).toMatchObject({ sector: { x: 1 }, localX: -40_000 });
    expect(at("12:00:00")).toMatchObject({ sector: { x: 1 }, localX: 60_000 });
  });
});
