import { createHash } from "node:crypto";
import type { SectorCoordinates } from "./generator.js";

/**
 * Names follow from the position of a system, so the published sector generators stay untouched.
 * Every sector has its own second name, and no two systems of a sector share the first one. That
 * makes each name unique in the whole galaxy without a look at the others.
 */

/** At least as many as a sector can have systems (96). Their number is a power of two. */
const firstNames = (
  "Achernar Acrux Adhara Alcor Alcyone Aldebaran Algol Alioth Alkaid Almach Alnair Alnilam Alphard " +
  "Altair Aludra Ankaa Antares Arcturus Ariadne Arneb Ascella Atlas Atria Auriga Aurora Avior " +
  "Bellatrix Benetnasch Beteigeuze Biham Calypso Canopus Capella Caph Carina Castor Celaeno Chara " +
  "Corvus Cursa Cygna Dabih Daphne Deneb Diadem Dione Draco Dubhe Electra Elnath Eltanin Enif Eos " +
  "Errai Europa Freya Furud Gacrux Galatea Gemma Gienah Hadar Hamal Helios Hesperia Hydra Hyperion " +
  "Izar Juno Kastra Keid Kepler Kochab Kore Kraz Larissa Leda Lesath Lyra Maia Markab Megrez Meissa " +
  "Merak Merope Miaplacidus Mimosa Mintaka Mira Mirach Mirfak Mizar Naos Nashira Nereide Nova " +
  "Nunki Okul Orion Pallas Pandora Peacock Phact Phecda Pherkad Phoebe Pleione Polaris Pollux " +
  "Porrima Procyon Rasalas Regulus Rigel Sabik Sadira Saiph Scheat Sirius Spica Taygeta Thalia " +
  "Theia Thuban Titania Triton Vega Zaurak"
).split(" ");

const pairs = (starts: string, ends: readonly string[]) =>
  starts.split(" ").flatMap((start) => ends.map((end) => start + end));
/** Three lists with 64 parts each. All parts of a list have the same length. */
const opening = pairs("T V K S M D N L B G R H C P F Z", ["al", "or", "el", "ar"]);
const middle = pairs("v r l n d t m s b g k z h w p f", ["a", "e", "i", "o"]);
const closing = pairs("r l n m t d s v", ["an", "is", "on", "ar", "us", "en", "or", "ia"]);

/** Sectors near the centre have short names. The size of a box must fit into its parts. */
const boxes = [
  { radius: 40, height: 19, parts: 3 },
  { radius: 255, height: 31, parts: 4 },
  { radius: 2_047, height: 31, parts: 5 },
  { radius: 1_000_000, height: 1_000_000, parts: 11 },
] as const;

/** A different number for each sector of a box. Neighbours get numbers that look unrelated. */
function sectorNumber({ x, y, z }: SectorCoordinates): { value: bigint; parts: number } {
  const box = boxes.find(
    ({ radius, height }) => Math.abs(x) <= radius && Math.abs(y) <= radius && Math.abs(z) <= height,
  );
  if (!box) throw new Error("Sector outside of the galaxy");
  const width = BigInt(box.radius * 2 + 1);
  const layers = BigInt(box.height * 2 + 1);
  const bits = BigInt(box.parts * 6);
  const mask = (1n << bits) - 1n;
  let value =
    (BigInt(x + box.radius) * width + BigInt(y + box.radius)) * layers + BigInt(z + box.height);
  // Odd factors and shifts can be reversed, so different numbers stay different.
  for (const factor of [0x9e3779b97f4a7c15n, 0xbf58476d1ce4e5b9n]) {
    value = (value * factor + 0x2545f491n) & mask;
    value ^= value >> (bits / 2n);
  }
  return { value, parts: box.parts };
}

/** Speaking name of a sector, for example "Talvoran". */
export function sectorName(sector: SectorCoordinates): string {
  const { value, parts } = sectorNumber(sector);
  let text = "";
  for (let index = 0; index < parts; index += 1) {
    const digit = Number((value >> BigInt((parts - 1 - index) * 6)) & 63n);
    text += (index === 0 ? opening : index === parts - 1 ? closing : middle)[digit]!;
  }
  return text;
}

/** `index` is the position of the system in its generated sector. */
export function systemName(sector: SectorCoordinates, index: number, inhabited: boolean): string {
  if (!inhabited) {
    // Nobody lives here who could have given the system a name.
    const { value, parts } = sectorNumber(sector);
    const code = value
      .toString(32)
      .toUpperCase()
      .padStart(Math.ceil((parts * 6) / 5), "0");
    return `${code}-${String(index + 1).padStart(2, "0")}`;
  }
  const name = sectorName(sector);
  const digest = createHash("sha256")
    .update("spacetravel/names/v1/" + name)
    .digest();
  const step = digest.readUInt8(1) | 1;
  return `${firstNames[(digest.readUInt8(0) + index * step) % firstNames.length]!} ${name}`;
}

const givenOpenings = (
  "Abend Adler Anker Bernstein Dämmer Eis Falken Feder Fern Feuer Freuden Frost Funken Gold Hoffnungs " +
  "Kometen Kristall Licht Mond Morgen Nebel Nord Perlen Polar Raben Regenbogen Schatten Silber " +
  "Sonnen Stern Sturm Sturmvogel Traum Wander Wind Winter Wolken Zauber"
).split(" ");
const givenEndings = (
  "bucht fels feste garten grund hafen hain heim hort insel krone küste licht pforte quell rast " +
  "ruh schein stein steg tal tor turm ufer wacht warte weide wiege winkel zuflucht"
).split(" ");

/**
 * A name for a system that got its first base, for example "Silberhafen". It is a single word and
 * can therefore never be the same as the name of an inhabited system.
 */
export function givenName(random: () => number): string {
  const pick = (list: readonly string[]) => list[Math.floor(random() * list.length)]!;
  for (;;) {
    const [start, end] = [pick(givenOpenings), pick(givenEndings)];
    if (start.toLowerCase() !== end) return start + end;
  }
}

export const nameLists = { firstNames, opening, middle, closing };
