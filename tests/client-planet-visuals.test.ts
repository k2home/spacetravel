import { describe, expect, it } from "vitest";
import {
  globePixels,
  globeTexture,
  surfacePixels,
  type PlanetLook,
} from "../src/client/components/planetVisuals.js";
import { generatePlanetSurface } from "../src/server/world/surface.js";

const id = (digit: string) => "pln_" + digit.repeat(32);
const looks: PlanetLook[] = [
  { id: id("1"), type: "rocky" },
  { id: id("2"), type: "gas-giant", trait: "ringed" },
  { id: id("3"), type: "ice", trait: "crystalline" },
  { id: id("4"), type: "ocean", trait: "living" },
  { id: id("5"), type: "rocky", trait: "volcanic" },
];
const alpha = (pixels: Uint8ClampedArray, size: number, x: number, y: number) =>
  pixels[(y * size + x) * 4 + 3];

describe("pictures of planets", () => {
  it("are the same every time and differ between planets", () => {
    const pictures = looks.map((look) => globePixels(globeTexture(look, 64), 32));
    expect(globePixels(globeTexture(looks[0]!, 64), 32)).toEqual(pictures[0]);
    expect(new Set(pictures.map((pixels) => pixels.join())).size).toBe(looks.length);
  });

  it("show a solid globe on a transparent square", () => {
    for (const look of looks) {
      const pixels = globePixels(globeTexture(look, 64), 32);
      expect(alpha(pixels, 32, 16, 16)).toBe(255);
      expect(alpha(pixels, 32, 0, 0)).toBe(0);
    }
  });

  it("turn without a seam", () => {
    const texture = globeTexture(looks[0]!, 64);
    expect(globePixels(texture, 32, 1)).toEqual(globePixels(texture, 32, 0));
    expect(globePixels(texture, 32, 0.5)).not.toEqual(globePixels(texture, 32, 0));
  });

  it("fill the map of every surface", () => {
    for (const look of looks) {
      const surface = generatePlanetSurface(look.id, look.type as "rocky");
      const pixels = surfacePixels(look, surface, 2);
      expect(pixels).toHaveLength(surface.width * surface.height * 4 * 4);
      expect(pixels.every((value, index) => index % 4 !== 3 || value === 255)).toBe(true);
    }
  });

  it("keep land and sea where the surface has them", () => {
    const planet: PlanetLook = { id: id("6"), type: "ocean" };
    const half = Array.from({ length: 48 * 32 }, (_, index) =>
      index % 48 < 24 ? ("water" as const) : ("vegetation" as const),
    );
    const scale = 2;
    const pixels = surfacePixels(planet, { width: 48, height: 32, terrain: half }, scale);
    const blueness = (x: number) => {
      const offset = (32 * 48 * scale + x * scale) * 4;
      return pixels[offset + 2]! - pixels[offset + 1]!;
    };
    expect(blueness(8)).toBeGreaterThan(0);
    expect(blueness(40)).toBeLessThan(0);
  });
});
