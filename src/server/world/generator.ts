import { createHash } from "node:crypto";
export const CURRENT_GENERATOR_VERSION = 2;
/** Edge length of the sectors. Systems lie in a flat layer around the galactic plane. */
export const SECTOR_EDGE_UNITS = 240_000;
export const SECTOR_HEIGHT_UNITS = 60_000;

export interface SectorCoordinates {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}
export interface StarSystem {
  readonly id: string;
  readonly seed: string;
  readonly generatorVersion: number;
  readonly name: string;
  readonly localX: number;
  readonly localY: number;
  readonly localZ: number;
  readonly star: {
    readonly generatorVersion: number;
    readonly type: "red-dwarf" | "yellow" | "blue" | "giant" | "neutron";
    readonly luminosity: number;
  };
  readonly planets: readonly {
    readonly id: string;
    readonly generatorVersion: number;
    readonly type: "rocky" | "gas-giant" | "ice" | "ocean";
    readonly orbitalIndex: number;
  }[];
  readonly locations: readonly {
    readonly id: string;
    readonly generatorVersion: number;
    readonly type: "orbital-site" | "settlement" | "anomaly" | "wreck";
  }[];
  readonly npcPresence: boolean;
}
export interface GeneratedSector {
  readonly id: string;
  readonly coordinates: SectorCoordinates;
  readonly seed: string;
  readonly generatorVersion: number;
  readonly galacticRegion: "core" | "spiral-arm" | "cluster" | "sparse";
  readonly systems: readonly StarSystem[];
}
const digest = (v: string) => createHash("sha256").update(v, "utf8").digest("hex");
function stream(seed: string): () => number {
  let n = 0;
  return () => Number.parseInt(digest(seed + ":" + n++).slice(0, 13), 16) / 0x10000000000000;
}
const stableId = (p: string, s: string) => p + "_" + digest(s).slice(0, 32);
export function deriveSectorSeed(rootSeed: string, c: SectorCoordinates, version: number): string {
  if (rootSeed.length < 16 || rootSeed.length > 256)
    throw new Error("Galaxy root seed must contain 16 to 256 characters");
  if (!Number.isSafeInteger(version) || version < 1)
    throw new Error("Generator version must be a positive integer");
  for (const [k, v] of Object.entries(c))
    if (!Number.isSafeInteger(v) || Math.abs(v) > 1_000_000)
      throw new Error("Invalid sector coordinate: " + k);
  return digest(
    "spacetravel/galaxy/v" + version + "/" + rootSeed + "/" + c.x + "," + c.y + "," + c.z,
  );
}
function generateSectorForVersion(
  rootSeed: string,
  c: SectorCoordinates,
  version: number,
): GeneratedSector {
  const seed = deriveSectorSeed(rootSeed, c, version),
    rnd = stream(seed),
    radius = Math.hypot(c.x, c.y),
    angle = Math.atan2(c.y, c.x);
  const spiral = Math.sin(angle * 2.5 - radius * 0.035);
  const planarDensity =
    Math.exp(-radius / 90) * 0.7 +
    Math.max(0, 1 - Math.abs(spiral)) * 0.55 * Math.exp(-radius / 220);
  // Version 1 intentionally retains its original flat-disk distribution.
  // Version 2 models the disk's vertical thickness without rewriting old worlds.
  const verticalDensity = version === 1 ? 1 : Math.exp(-Math.abs(c.z) / 18);
  const density = Math.min(
    1,
    Math.max(version === 1 ? 0.08 : 0.015, planarDensity * verticalDensity),
  );
  const roll = rnd(),
    region: GeneratedSector["galacticRegion"] =
      radius < 28 && (version === 1 || Math.abs(c.z) < 8)
        ? "core"
        : roll < density * 0.45
          ? "cluster"
          : density > 0.42
            ? "spiral-arm"
            : "sparse";
  const count = 24 + Math.floor(rnd() * 73),
    systems: StarSystem[] = [];
  for (let i = 0; i < count; i++) {
    const ss = digest(seed + "/system/" + i),
      r = stream(ss),
      id = stableId("sys", "v" + version + "/" + ss),
      sr = r();
    const starType: StarSystem["star"]["type"] =
      sr < 0.62
        ? "red-dwarf"
        : sr < 0.9
          ? "yellow"
          : sr < 0.97
            ? "blue"
            : sr < 0.995
              ? "giant"
              : "neutron";
    const n = 1 + Math.floor(r() * 10),
      types: StarSystem["planets"][number]["type"][] = ["rocky", "gas-giant", "ice", "ocean"];
    const planets = Array.from({ length: n }, (_, orbitalIndex) => ({
      id: stableId("pln", ss + "/planet/" + orbitalIndex),
      generatorVersion: version,
      type: types[Math.floor(r() * types.length)]!,
      orbitalIndex,
    }));
    const locationCount = 1 + Math.floor(r() * 4),
      locationTypes: StarSystem["locations"][number]["type"][] = [
        "orbital-site",
        "settlement",
        "anomaly",
        "wreck",
      ];
    const locations = Array.from({ length: locationCount }, (_, locationIndex) => ({
      id: stableId("loc", ss + "/location/" + locationIndex),
      generatorVersion: version,
      type: locationTypes[Math.floor(r() * locationTypes.length)]!,
    }));
    systems.push({
      id,
      seed: ss,
      generatorVersion: version,
      name: "System-" + id.slice(-8).toUpperCase(),
      localX: Math.round((r() - 0.5) * SECTOR_EDGE_UNITS),
      localY: Math.round((r() - 0.5) * SECTOR_EDGE_UNITS),
      localZ: Math.round((r() - 0.5) * SECTOR_HEIGHT_UNITS),
      star: {
        generatorVersion: version,
        type: starType,
        luminosity: Number((0.2 + r() * 8).toFixed(4)),
      },
      planets,
      locations,
      npcPresence: r() > (region === "sparse" ? 0.08 : 0.015),
    });
  }
  return {
    id: stableId("sec", "v" + version + "/" + seed),
    coordinates: { ...c },
    seed,
    generatorVersion: version,
    galacticRegion: region,
    systems,
  };
}

export type SectorGenerator = (rootSeed: string, coordinates: SectorCoordinates) => GeneratedSector;

// Never change a published generator implementation: persisted sectors depend on it.
const generateSectorV1: SectorGenerator = (rootSeed, coordinates) =>
  generateSectorForVersion(rootSeed, coordinates, 1);
const generateSectorV2: SectorGenerator = (rootSeed, coordinates) =>
  generateSectorForVersion(rootSeed, coordinates, 2);
const generatorRegistry: ReadonlyMap<number, SectorGenerator> = new Map([
  [1, generateSectorV1],
  [2, generateSectorV2],
]);
export function getSectorGenerator(version: number): SectorGenerator {
  const generator = generatorRegistry.get(version);
  if (!generator) throw new Error("Unsupported world generator version: " + version);
  return generator;
}
export function generateSector(
  rootSeed: string,
  coordinates: SectorCoordinates,
  version = CURRENT_GENERATOR_VERSION,
): GeneratedSector {
  return getSectorGenerator(version)(rootSeed, coordinates);
}
