import { globePixels, globeTexture, type GlobeTexture, type PlanetLook } from "./planetVisuals.js";

const textures = new Map<string, GlobeTexture>();
const urls = new Map<string, string>();
/** A system has fewer bodies than this. */
const kept = 80;

function remember<Value>(store: Map<string, Value>, key: string, make: () => Value): Value {
  const known = store.get(key);
  if (known !== undefined) return known;
  const value = make();
  if (store.size >= kept) store.delete(store.keys().next().value!);
  store.set(key, value);
  return value;
}

const lookKey = ({ id, type, trait }: PlanetLook) => [id, type, trait ?? ""].join("/");

export function paintGlobe(
  canvas: HTMLCanvasElement,
  planet: PlanetLook,
  size: number,
  turn = 0,
): boolean {
  const context = canvas.getContext("2d");
  if (!context) return false;
  const width = size > 200 ? 512 : 256;
  const texture = remember(textures, `${lookKey(planet)}/${width}`, () =>
    globeTexture(planet, width),
  );
  if (canvas.width !== size) canvas.width = canvas.height = size;
  context.putImageData(new ImageData(globePixels(texture, size, turn), size, size), 0, 0);
  return true;
}

/** The globe as an address for images inside of an SVG. Null where nothing can be painted. */
export function globeUrl(planet: PlanetLook, size: number): string | null {
  if (typeof document === "undefined") return null;
  const url = remember(urls, `${lookKey(planet)}/${size}`, () => {
    const canvas = document.createElement("canvas");
    return paintGlobe(canvas, planet, size) ? canvas.toDataURL() : "";
  });
  return url || null;
}
