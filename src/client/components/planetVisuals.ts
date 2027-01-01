import { createCloudNoise, createRandom, type Rgb } from "./starMapVisuals.js";

/** Pictures of planets. They are decoration, made in the browser and always the same for a planet. */

export type PlanetType = "rocky" | "gas-giant" | "ice" | "ocean";
type Trait = "ringed" | "volcanic" | "crystalline" | "living";
export type SurfaceTerrain =
  "rock" | "dust" | "crater" | "ice" | "snow" | "water" | "sand" | "vegetation" | "cloud";
export type PlanetLook = {
  readonly id: string;
  readonly type: string;
  readonly trait?: Trait | null | undefined;
};
type Pixels = Uint8ClampedArray<ArrayBuffer>;

export function planetSeed(id: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < id.length; index += 1) {
    hash = Math.imul(hash ^ id.charCodeAt(index), 0x01000193);
  }
  return hash >>> 0;
}

/** From dark and low to bright and high. Every planet uses one of the rows of its type. */
const ramps: Record<PlanetType, ReadonlyArray<readonly Rgb[]>> = {
  rocky: [
    [
      [58, 40, 42],
      [142, 84, 62],
      [208, 148, 106],
      [240, 206, 166],
    ],
    [
      [42, 46, 58],
      [98, 104, 120],
      [156, 160, 170],
      [222, 222, 224],
    ],
    [
      [56, 46, 34],
      [134, 110, 72],
      [194, 168, 116],
      [236, 220, 178],
    ],
  ],
  "gas-giant": [
    [
      [126, 78, 56],
      [206, 146, 98],
      [240, 206, 156],
      [255, 236, 208],
    ],
    [
      [30, 76, 108],
      [64, 138, 168],
      [128, 198, 208],
      [212, 242, 240],
    ],
    [
      [74, 50, 108],
      [140, 92, 156],
      [210, 152, 188],
      [250, 218, 224],
    ],
  ],
  ice: [
    [
      [74, 118, 156],
      [142, 192, 220],
      [206, 234, 246],
      [250, 254, 255],
    ],
    [
      [74, 96, 150],
      [150, 172, 220],
      [212, 222, 246],
      [252, 252, 255],
    ],
  ],
  ocean: [
    [
      [8, 38, 84],
      [18, 84, 138],
      [42, 142, 176],
      [112, 206, 208],
    ],
    [
      [10, 46, 74],
      [20, 98, 116],
      [52, 152, 150],
      [140, 214, 188],
    ],
  ],
};
const land: readonly Rgb[] = [
  [222, 198, 138],
  [204, 180, 118],
  [84, 138, 80],
  [50, 102, 64],
];
const atmospheres: Record<PlanetType, Rgb> = {
  rocky: [226, 166, 122],
  "gas-giant": [255, 212, 158],
  ice: [170, 226, 255],
  ocean: [98, 200, 255],
};
const traitAtmospheres: Partial<Record<Trait, Rgb>> = {
  volcanic: [255, 122, 62],
  crystalline: [206, 142, 255],
  living: [116, 255, 196],
};
const basalt: readonly Rgb[] = [
  [22, 18, 24],
  [50, 40, 46],
  [86, 70, 70],
  [126, 106, 100],
];
const crystal: readonly Rgb[] = [
  [40, 26, 72],
  [88, 62, 142],
  [146, 116, 204],
  [226, 208, 255],
];

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
const smooth = (from: number, to: number, value: number) => {
  const share = clamp01((value - from) / (to - from));
  return share * share * (3 - 2 * share);
};
function ramp(colors: readonly Rgb[], value: number): Rgb {
  const place = clamp01(value) * (colors.length - 1);
  const index = Math.min(colors.length - 2, Math.floor(place));
  return mix(colors[index]!, colors[index + 1]!, place - index);
}
const mix = (from: Rgb, to: Rgb, share: number): Rgb => [
  from[0] + (to[0] - from[0]) * share,
  from[1] + (to[1] - from[1]) * share,
  from[2] + (to[2] - from[2]) * share,
];
/** High only along thin lines, like cracks and lava flows. */
const crack = (noise: number, width: number) => 1 - smooth(0, width, Math.abs(noise - 0.5));

const planetType = (type: string): PlanetType => (type in ramps ? (type as PlanetType) : "rocky");
export const atmosphereOf = ({ type, trait }: Pick<PlanetLook, "type" | "trait">): Rgb =>
  (trait && traitAtmospheres[trait]) ?? atmospheres[planetType(type)];

export interface GlobeTexture {
  readonly width: number;
  readonly height: number;
  /** Red, green, blue and how much of it also glows at night. */
  readonly data: Pixels;
  readonly atmosphere: Rgb;
  readonly ringed: boolean;
}

/** The whole surface, unrolled. Left and right edge fit together. */
export function globeTexture(planet: PlanetLook, width = 256): GlobeTexture {
  const height = width / 2;
  const seed = planetSeed(planet.id);
  const type = planetType(planet.type);
  const colors = ramps[type][seed % ramps[type].length]!;
  const broad = createCloudNoise(seed, 4, 5);
  const fine = createCloudNoise(seed + 1, 9, 4);
  const clouds = createCloudNoise(seed + 2, 5, 4);
  const random = createRandom(seed + 3);
  const bands = 5 + random() * 5;
  const storm = { u: random(), v: 0.3 + random() * 0.4, size: 0.05 + random() * 0.05 };
  const sea = planet.trait === "living" ? 0.48 : 0.56;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    const v = (y + 0.5) / height;
    let previous: number | null = null;
    for (let x = 0; x < width; x += 1) {
      const u = (x + 0.5) / width;
      const detail = fine(u, v / 2);
      const level = broad(u + (detail - 0.5) * 0.06, v / 2);
      let color: Rgb;
      let glow = 0;
      if (type === "gas-giant") {
        const flow = v * bands + (level - 0.5) * 1.6 + (detail - 0.5) * 0.35;
        color = ramp(colors, 0.5 + 0.34 * Math.sin(flow * 2 * Math.PI) + (detail - 0.5) * 0.7);
        const away = Math.abs(u - storm.u);
        const distance = Math.hypot(Math.min(away, 1 - away) / 2, v - storm.v) / storm.size;
        color = mix(color, colors[3]!, 0.75 * (1 - smooth(0.55, 1.2, distance + detail * 0.3)));
      } else if (type === "ocean") {
        const shore = level + (detail - 0.5) * 0.18;
        color =
          shore > sea
            ? ramp(land, (shore - sea) * 4.2)
            : ramp(colors, smooth(sea - 0.3, sea, shore));
        if (planet.trait === "living") glow = crack(detail, 0.05) * (shore > sea ? 0.9 : 0.35);
        if (glow > 0) color = mix(color, [116, 255, 196], glow * 0.7);
        color = mix(color, [240, 248, 252], smooth(0.4, 0.46, Math.abs(v - 0.5) + detail * 0.06));
        color = mix(color, [250, 253, 255], smooth(0.52, 0.72, clouds(u, v / 2)) * 0.85);
      } else {
        const height = 0.5 + (level - 0.5) * 2.4 + (detail - 0.5) * 1.1;
        // Mountains throw a little shadow.
        const shade =
          1 + Math.max(-0.4, Math.min(0.4, (height - (previous ?? height)) * width * 0.014));
        previous = height;
        color = ramp(colors, height);
        if (type === "ice") color = mix(color, colors[0]!, crack(level, 0.035) * 0.6);
        if (planet.trait === "volcanic") {
          glow = crack(level, 0.045) * smooth(0.35, 0.6, detail);
          color = mix(ramp(basalt, height), [255, 132, 42], glow);
        } else if (planet.trait === "crystalline") {
          glow = crack(detail, 0.05) * 0.8;
          color = mix(ramp(crystal, height), [188, 246, 255], glow);
        }
        color = [color[0] * shade, color[1] * shade, color[2] * shade];
      }
      data.set([color[0], color[1], color[2], glow * 255], (y * width + x) * 4);
    }
  }
  return {
    width,
    height,
    data,
    atmosphere: atmosphereOf(planet),
    ringed: planet.trait === "ringed",
  };
}

const light = [-0.56, -0.44, 0.7] as const;
/** How far the rings are turned in the picture and how much they are seen from the side. */
const ring = { turn: -0.35, tilt: 0.3, from: 1.35, to: 2.05 };

/** The lit globe with its glow on a transparent square. `turn` is the share of a full rotation. */
export function globePixels(texture: GlobeTexture, size: number, turn = 0): Pixels {
  const pixels = new Uint8ClampedArray(size * size * 4);
  const radius = size * (texture.ringed ? 0.23 : 0.4);
  const { atmosphere } = texture;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const px = (x + 0.5 - size / 2) / radius;
      const py = (y + 0.5 - size / 2) / radius;
      const distance = Math.hypot(px, py);
      const cover = clamp01((1 - distance) * radius + 0.5);
      // Outside the globe only its glow is left.
      const halo = Math.exp(-Math.max(0, distance - 1) * 9) * 0.42;
      const lit = clamp01(0.55 + (px * light[0] + py * light[1]) * 0.6);
      let color = atmosphere;
      let alpha = distance > 1.24 ? 0 : halo * lit * (1 - smooth(1.05, 1.24, distance));
      if (cover > 0) {
        const edge = Math.min(distance, 0.999) / (distance || 1);
        const nx = px * edge;
        const ny = py * edge;
        const nz = Math.sqrt(1 - nx * nx - ny * ny);
        const u = Math.atan2(nx, nz) / (2 * Math.PI) + 0.5 + turn;
        const v = Math.asin(ny) / Math.PI + 0.5;
        const column = (u - Math.floor(u)) * texture.width;
        const row = Math.min(texture.height - 1.001, v * texture.height);
        const [west, north] = [Math.floor(column), Math.floor(row)];
        const east = (west + 1) % texture.width;
        const sample = (channel: number) => {
          const at = (x: number, y: number) =>
            texture.data[(y * texture.width + (x % texture.width)) * 4 + channel]!;
          const [sx, sy] = [column - west, row - north];
          return (
            (at(west, north) * (1 - sx) + at(east, north) * sx) * (1 - sy) +
            (at(west, north + 1) * (1 - sx) + at(east, north + 1) * sx) * sy
          );
        };
        const facing = nx * light[0] + ny * light[1] + nz * light[2];
        const day = 0.07 + 1.05 * smooth(-0.15, 0.95, facing);
        const glow = sample(3) / 255;
        const rim = (1 - nz) ** 2.4 * (0.25 + 0.75 * smooth(-0.3, 0.5, facing));
        const surface = [0, 1, 2].map(
          (channel) => sample(channel) * Math.max(day, glow) + atmosphere[channel]! * rim * 0.9,
        ) as unknown as Rgb;
        color = mix(color, surface, cover);
        alpha = alpha * (1 - cover) + cover;
      }
      if (texture.ringed) {
        const along = px * Math.cos(ring.turn) + py * Math.sin(ring.turn);
        const across = (py * Math.cos(ring.turn) - px * Math.sin(ring.turn)) / ring.tilt;
        const away = Math.hypot(along, across);
        const inside =
          smooth(ring.from, ring.from + 0.05, away) * (1 - smooth(ring.to - 0.05, ring.to, away));
        if (inside > 0 && (across > 0 || cover < 1)) {
          const stripe = 0.55 + 0.45 * Math.sin(away * 34) * Math.sin(away * 13 + 1);
          const share = inside * stripe * 0.85 * (across > 0 ? 1 : 1 - cover);
          color = mix(
            color,
            [255, 226, 178],
            alpha > 0 ? share / (share + alpha * (1 - share)) : 1,
          );
          alpha = share + alpha * (1 - share);
        }
      }
      pixels.set([color[0], color[1], color[2], alpha * 255], (y * size + x) * 4);
    }
  }
  return pixels;
}

/** Colour and height of the ground. */
const terrains: Record<SurfaceTerrain, { color: Rgb; height: number }> = {
  rock: { color: [134, 124, 122], height: 0.85 },
  dust: { color: [164, 122, 92], height: 0.5 },
  crater: { color: [86, 68, 68], height: 0.18 },
  ice: { color: [158, 206, 232], height: 0.85 },
  snow: { color: [222, 236, 246], height: 0.5 },
  water: { color: [22, 92, 142], height: 0 },
  sand: { color: [212, 182, 122], height: 0.42 },
  vegetation: { color: [72, 130, 82], height: 0.72 },
  cloud: { color: [0, 0, 0], height: 0.5 },
};

export type SurfacePicture = {
  readonly width: number;
  readonly height: number;
  readonly terrain: readonly SurfaceTerrain[];
};

const coast = 0.2;

/** Takes the corners off the square fields. */
function soften(surface: SurfacePicture): Array<{ color: Rgb; height: number }> {
  const clamp = (value: number, size: number) => Math.min(size - 1, Math.max(0, value));
  return surface.terrain.map((_, index) => {
    const x = index % surface.width;
    const y = Math.floor(index / surface.width);
    const color: [number, number, number] = [0, 0, 0];
    let height = 0;
    for (const [dy, share] of blur) {
      for (const [dx, part] of blur) {
        const field =
          terrains[
            surface.terrain[
              clamp(y + dy, surface.height) * surface.width + clamp(x + dx, surface.width)
            ]!
          ];
        const weight = share * part;
        height += field.height * weight;
        for (const channel of [0, 1, 2] as const) color[channel] += field.color[channel] * weight;
      }
    }
    return { color, height };
  });
}
const blur = [
  [-1, 0.25],
  [0, 0.5],
  [1, 0.25],
] as const;

/** The map of a surface seen from above, `scale` pixels for each field. */
export function surfacePixels(planet: PlanetLook, surface: SurfacePicture, scale: number): Pixels {
  const columns = surface.width * scale;
  const rows = surface.height * scale;
  const seed = planetSeed(planet.id);
  const type = planetType(planet.type);
  const gas = type === "gas-giant";
  const colors = ramps[type][seed % ramps[type].length]!;
  const broad = createCloudNoise(seed, 6, 5);
  const fine = createCloudNoise(seed + 1, 16, 4);
  const heights = new Float32Array(columns * rows);
  const pixels = new Uint8ClampedArray(columns * rows * 4);
  const fields = soften(surface);
  const fieldAt = (x: number, y: number) =>
    fields[
      Math.min(surface.height - 1, Math.max(0, y)) * surface.width +
        Math.min(surface.width - 1, Math.max(0, x))
    ]!;
  for (let y = 0; y < rows; y += 1) {
    const v = y / columns;
    for (let x = 0; x < columns; x += 1) {
      const u = x / columns;
      const index = y * columns + x;
      const wide = broad(u, v);
      const detail = fine(u, v);
      let color: Rgb;
      if (gas) {
        const flow = (y / rows) * 4 + (wide - 0.5) * 2.4 + (detail - 0.5) * 0.3;
        const level = 0.5 + 0.36 * Math.sin(flow * 2 * Math.PI) + (detail - 0.5) * 0.5;
        color = ramp(colors, level);
        heights[index] = level * 0.35;
      } else {
        // Bent coordinates turn the fields into natural coasts and ridges.
        const fx = (x + 0.5) / scale - 0.5 + (wide - 0.5) * 3 + (detail - 0.5) * 1.2;
        const fy = (y + 0.5) / scale - 0.5 + (broad(v + 0.37, u) - 0.5) * 3;
        const left = Math.floor(fx);
        const top = Math.floor(fy);
        const sx = fx - left;
        const sy = fy - top;
        const a = fieldAt(left, top);
        const b = fieldAt(left + 1, top);
        const c = fieldAt(left, top + 1);
        const d = fieldAt(left + 1, top + 1);
        color = mix(mix(a.color, b.color, sx), mix(c.color, d.color, sx), sy);
        const ground =
          (a.height * (1 - sx) + b.height * sx) * (1 - sy) +
          (c.height * (1 - sx) + d.height * sx) * sy;
        const height = ground + (detail - 0.5) * 0.45 + (wide - 0.5) * 0.35;
        heights[index] = height;
        if (type === "ocean") {
          color =
            height > coast
              ? ramp(land, (height - coast) * 1.8)
              : ramp(colors, smooth(-0.35, coast + 0.15, height));
        } else {
          // The colours of the globe shine through, so both pictures belong together.
          color = mix(color, ramp(colors, 0.5 + (height - 0.5) * 1.3), 0.65);
        }
        if (planet.trait === "volcanic") color = ramp(basalt, heights[index]!);
        if (planet.trait === "crystalline") color = ramp(crystal, heights[index]!);
      }
      pixels.set([color[0], color[1], color[2], 255], index * 4);
    }
  }
  if (type === "rocky" || type === "ice") digCraters(heights, columns, rows, scale, seed);
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < columns; x += 1) {
      const index = y * columns + x;
      const height = heights[index]!;
      const slope =
        heights[y * columns + Math.min(columns - 1, x + 1)]! -
        heights[y * columns + Math.max(0, x - 1)]! +
        heights[Math.min(rows - 1, y + 1) * columns + x]! -
        heights[Math.max(0, y - 1) * columns + x]!;
      const wet = type === "ocean" ? 1 - smooth(coast - 0.01, coast + 0.01, height) : 0;
      let shade = 1 + Math.max(-0.5, Math.min(0.5, slope * scale * 0.32)) * (1 - wet);
      if (planet.trait === "ringed") {
        // Shadow of the rings.
        const stripe =
          Math.sin((x * 0.35 + y) / scale / 1.9) * Math.sin((x * 0.35 + y) / scale / 5);
        shade *= 1 - 0.3 * smooth(0.25, 0.7, stripe);
      }
      const offset = index * 4;
      const detail = fine(x / columns, y / columns);
      let glow: Rgb = [0, 0, 0];
      let share = 0;
      if (type === "ocean") {
        // Shallow water shines along the coasts.
        share = smooth(coast - 0.09, coast, height) * wet * 0.75;
        glow = [92, 226, 232];
        if (planet.trait === "living") {
          const spark = crack(detail, 0.035) * (wet > 0.5 ? 0.3 : 0.75);
          if (spark > share) [glow, share] = [[116, 255, 196], spark];
        }
      } else if (planet.trait === "volcanic") {
        share = crack(broad(x / columns, y / columns), 0.022) * smooth(0.3, 0.55, detail);
        glow = [255, 138, 46];
      } else if (planet.trait === "crystalline") {
        share = crack(detail, 0.018) * 0.85;
        glow = [190, 246, 255];
      } else if (type === "ice") {
        share = crack(broad(x / columns, y / columns), 0.01) * 0.5;
        glow = [60, 150, 205];
      }
      for (const channel of [0, 1, 2] as const) {
        const ground = pixels[offset + channel]! * shade;
        pixels[offset + channel] = ground + (glow[channel] - ground) * share;
      }
    }
  }
  return pixels;
}

function digCraters(
  heights: Float32Array,
  columns: number,
  rows: number,
  scale: number,
  seed: number,
) {
  const random = createRandom(seed + 7);
  for (let count = 12 + Math.floor(random() * 22); count > 0; count -= 1) {
    const radius = scale * (0.4 + random() ** 3 * 2.6);
    const cx = random() * columns;
    const cy = random() * rows;
    const reach = radius * 1.5;
    for (let y = Math.max(0, Math.floor(cy - reach)); y < Math.min(rows, cy + reach); y += 1) {
      for (let x = Math.max(0, Math.floor(cx - reach)); x < Math.min(columns, cx + reach); x += 1) {
        const distance = Math.hypot(x - cx, y - cy) / radius;
        const rim = Math.exp(-(((distance - 1) / 0.18) ** 2)) * 0.22;
        const bowl = distance < 1 ? (distance * distance - 1) * 0.3 : 0;
        heights[y * columns + x]! += rim + bowl;
      }
    }
  }
}
