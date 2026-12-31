export type MapPosition = { id: string; x: number; y: number };

/**
 * Moves markers apart that would overlap at this zoom. Distances are in map units, so the markers
 * return to their exact places while zooming in.
 */
export function spreadMarkers(
  markers: readonly MapPosition[],
  zoom: number,
  markerSize = 24,
): Map<string, MapPosition> {
  const distance = markerSize / zoom;
  const placed = [...markers]
    .sort((left, right) => left.id.localeCompare(right.id))
    .map((marker) => ({ ...marker }));
  for (let round = 0; round < 12; round += 1) {
    let moved = false;
    placed.forEach((left, index) => {
      for (const right of placed.slice(index + 1)) {
        const dx = right.x - left.x;
        const dy = right.y - left.y;
        const gap = Math.hypot(dx, dy);
        // A small remainder is invisible and would only cost further rounds.
        if (gap >= distance - 0.1) continue;
        const push = (distance - gap) / 2;
        const [ux, uy] = gap > 0.01 ? [dx / gap, dy / gap] : [1, 0];
        left.x -= ux * push;
        left.y -= uy * push;
        right.x += ux * push;
        right.y += uy * push;
        moved = true;
      }
    });
    if (!moved) break;
  }
  return new Map(placed.map((marker) => [marker.id, marker]));
}

/** Zoom after a wheel step or pinch, keeping the point under the pointer in place. */
export function zoomAround(
  view: { zoom: number; pan: { x: number; y: number } },
  wanted: number,
  point: { x: number; y: number },
  limits: { min: number; max: number },
): { zoom: number; pan: { x: number; y: number } } {
  const zoom = Math.min(limits.max, Math.max(limits.min, wanted));
  const factor = zoom / view.zoom;
  return {
    zoom,
    pan: {
      x: point.x - (point.x - view.pan.x) * factor,
      y: point.y - (point.y - view.pan.y) * factor,
    },
  };
}
