export function getTerrainVisualSeed(planetId: string, tileIndex: number): number {
  let hash = 0x811c9dc5;
  const input = planetId + ":" + tileIndex;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function shadeTerrainColor(color: number, offset: number): number {
  const clamp = (value: number) => Math.max(0, Math.min(255, value));
  const red = clamp(((color >>> 16) & 0xff) + offset);
  const green = clamp(((color >>> 8) & 0xff) + offset);
  const blue = clamp((color & 0xff) + offset);
  return (red << 16) | (green << 8) | blue;
}
