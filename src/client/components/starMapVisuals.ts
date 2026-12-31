/** Scenery of the star map. It is decoration only and always the same for the same sector. */

export type Rgb = readonly [number, number, number];

/** Colours of the gas clouds: two hues that blend into each other. */
const nebulaColors: Record<string, { hues: readonly [Rgb, Rgb]; strength: number }> = {
  core: {
    hues: [
      [214, 142, 84],
      [150, 66, 88],
    ],
    strength: 0.85,
  },
  "spiral-arm": {
    hues: [
      [52, 122, 176],
      [104, 78, 158],
    ],
    strength: 0.6,
  },
  cluster: {
    hues: [
      [60, 146, 156],
      [70, 92, 186],
    ],
    strength: 0.85,
  },
  sparse: {
    hues: [
      [62, 92, 132],
      [70, 70, 112],
    ],
    strength: 0.6,
  },
};
const space: Rgb = [6, 11, 21];

export const starColors: Record<string, string> = {
  "red-dwarf": "#f0522f",
  yellow: "#ffd36b",
  blue: "#78bcff",
  giant: "#ff9a52",
  neutron: "#b79dff",
};

/** Size of a star on the map in map units. */
export const starRadius = (luminosity: number) =>
  Math.max(2.5, Math.min(8, 2 + Math.sqrt(luminosity) * 1.6));

export function sceneSeed(sector: { x: number; y: number; z: number }): number {
  let hash = 0x811c9dc5;
  for (const value of [sector.x, sector.y, sector.z]) {
    hash = Math.imul(hash ^ (value | 0), 0x01000193);
    hash ^= hash >>> 15;
  }
  return hash >>> 0;
}

export function createRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), state | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
}

const smooth = (from: number, to: number, value: number) => {
  const share = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return share * share * (3 - 2 * share);
};

/** Layered noise between 0 and 1 that repeats after 1 in both directions, so tiles have no seams. */
export function createCloudNoise(seed: number, cells: number, octaves: number) {
  const random = createRandom(seed);
  const layers = Array.from({ length: octaves }, (_, octave) => {
    const period = cells * 2 ** octave;
    return { period, values: Float32Array.from({ length: period * period }, random) };
  });
  return (u: number, v: number): number => {
    let sum = 0;
    let weight = 0.5;
    let total = 0;
    for (const { period, values } of layers) {
      const x = (u - Math.floor(u)) * period;
      const y = (v - Math.floor(v)) * period;
      const left = Math.floor(x) % period;
      const top = Math.floor(y) % period;
      const right = (left + 1) % period;
      const bottom = (top + 1) % period;
      const sx = smooth(0, 1, x - Math.floor(x));
      const sy = smooth(0, 1, y - Math.floor(y));
      const upper = values[top * period + left]! * (1 - sx) + values[top * period + right]! * sx;
      const lower =
        values[bottom * period + left]! * (1 - sx) + values[bottom * period + right]! * sx;
      sum += (upper * (1 - sy) + lower * sy) * weight;
      total += weight;
      weight /= 2;
    }
    return sum / total;
  };
}

/** RGBA pixels of a square, seamless tile with gas clouds and dark dust. */
export function nebulaPixels(
  region: string,
  seed: number,
  size: number,
): Uint8ClampedArray<ArrayBuffer> {
  const { hues, strength } = nebulaColors[region] ?? nebulaColors.sparse!;
  const clouds = createCloudNoise(seed, 3, 5);
  const tint = createCloudNoise(seed + 1, 2, 3);
  const dust = createCloudNoise(seed + 2, 4, 4);
  const pixels = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const v = y / size;
      const hue = tint(u, v);
      // Bending the coordinates turns round blobs into filaments.
      const cloud = clouds(u + (hue - 0.5) * 0.3, v + (dust(u, v) - 0.5) * 0.3);
      const glow = (smooth(0.42, 0.82, cloud) * 0.85 + 0.07) * strength;
      const light = glow * (1 - 0.75 * smooth(0.5, 0.72, dust(v + 0.37, u)));
      const blend = smooth(0.35, 0.65, hue);
      const offset = (y * size + x) * 4;
      for (const channel of [0, 1, 2] as const) {
        const color = hues[0][channel] * (1 - blend) + hues[1][channel] * blend;
        pixels[offset + channel] = space[channel] + color * light;
      }
      pixels[offset + 3] = 255;
    }
  }
  return pixels;
}
