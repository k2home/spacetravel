export function readGalaxyCoordinate(params: URLSearchParams, key: string): number {
  const value = Number(params.get(key));
  return Number.isSafeInteger(value) && Math.abs(value) <= 1_000_000 ? value : 0;
}
