export function readGalaxyCoordinate(params: URLSearchParams, key: string): number {
  const value = Number(params.get(key));
  return Number.isSafeInteger(value) && Math.abs(value) <= 1_000_000 ? value : 0;
}

export type GalaxyMapEvent = {
  systemId: string;
  sector: { x: number; y: number; z: number };
};

export function getSectorEventSystemIds(
  events: readonly GalaxyMapEvent[],
  coordinates: { x: number; y: number; z: number } | undefined,
  systemIds: readonly string[],
): Set<string> {
  if (!coordinates || systemIds.length === 0) return new Set();
  const availableSystems = new Set(systemIds);
  return new Set(
    events
      .filter(
        (event) =>
          event.sector.x === coordinates.x &&
          event.sector.y === coordinates.y &&
          event.sector.z === coordinates.z &&
          availableSystems.has(event.systemId),
      )
      .map((event) => event.systemId),
  );
}
