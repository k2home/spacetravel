import { createHash } from "node:crypto";

export const PLANET_SURFACE_GENERATOR_VERSION = 1;
export const PLANET_SURFACE_WIDTH = 48;
export const PLANET_SURFACE_HEIGHT = 32;
export type PlanetType = "rocky" | "gas-giant" | "ice" | "ocean";
export type SurfaceTerrain =
  "rock" | "dust" | "crater" | "ice" | "snow" | "water" | "sand" | "vegetation" | "cloud";
export interface LandingZone {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly terrain: SurfaceTerrain;
}
export interface PlanetSurface {
  readonly planetId: string;
  readonly generatorVersion: number;
  readonly planetType: PlanetType;
  readonly width: number;
  readonly height: number;
  readonly terrain: readonly SurfaceTerrain[];
  readonly canLand: boolean;
  readonly landingZones: readonly LandingZone[];
}
function digest(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}
function randomStream(seed: string): () => number {
  let state = Number.parseInt(digest(seed).slice(0, 8), 16) >>> 0;
  return () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return state / 0x1_0000_0000;
  };
}
function terrainAt(type: PlanetType, elevation: number): SurfaceTerrain {
  if (type === "gas-giant") return "cloud";
  if (type === "rocky") return elevation > 0.55 ? "rock" : elevation > -0.2 ? "dust" : "crater";
  if (type === "ice") return elevation > 0.5 ? "ice" : elevation > -0.25 ? "snow" : "rock";
  return elevation > 0.65 ? "vegetation" : elevation > 0.25 ? "sand" : "water";
}
export function generatePlanetSurface(planetId: string, planetType: PlanetType): PlanetSurface {
  if (!/^pln_[a-f0-9]{32}$/.test(planetId)) throw new Error("Invalid planet identity");
  const random = randomStream(
    "spacetravel/planet-surface/v" + PLANET_SURFACE_GENERATOR_VERSION + "/" + planetId,
  );
  const phaseX = random() * Math.PI * 2;
  const phaseY = random() * Math.PI * 2;
  const phaseDiagonal = random() * Math.PI * 2;
  const terrain: SurfaceTerrain[] = [];
  for (let y = 0; y < PLANET_SURFACE_HEIGHT; y += 1) {
    for (let x = 0; x < PLANET_SURFACE_WIDTH; x += 1) {
      const broad = Math.sin(x * 0.14 + phaseX) * 0.55;
      const vertical = Math.cos(y * 0.19 + phaseY) * 0.45;
      const diagonal = Math.sin((x + y) * 0.075 + phaseDiagonal) * 0.35;
      const detail = random() * 0.3 - 0.15;
      terrain.push(terrainAt(planetType, broad + vertical + diagonal + detail));
    }
  }
  const landingZones: LandingZone[] = [];
  if (planetType !== "gas-giant") {
    const used = new Set<number>();
    for (let attempt = 0; attempt < 36 && landingZones.length < 4; attempt += 1) {
      const x = Math.floor(random() * PLANET_SURFACE_WIDTH);
      const y = Math.floor(random() * PLANET_SURFACE_HEIGHT);
      const index = y * PLANET_SURFACE_WIDTH + x;
      const tile = terrain[index]!;
      if (used.has(index) || tile === "water" || tile === "cloud") continue;
      used.add(index);
      landingZones.push({
        id: "land_" + digest(planetId + ":" + x + ":" + y).slice(0, 24),
        x,
        y,
        terrain: tile,
      });
    }
  }
  return {
    planetId,
    generatorVersion: PLANET_SURFACE_GENERATOR_VERSION,
    planetType,
    width: PLANET_SURFACE_WIDTH,
    height: PLANET_SURFACE_HEIGHT,
    terrain,
    canLand: landingZones.length > 0,
    landingZones,
  };
}
