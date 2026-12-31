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

/** Movement of the map that brings a point of the 800 × 600 map into the middle of the view. */
export function centerOn(point: { x: number; y: number }, zoom: number): { x: number; y: number } {
  return { x: (400 - point.x) * zoom, y: (300 - point.y) * zoom };
}

export type MapLabel = { id: string; text: string; x: number; y: number };

/**
 * Labels that fit without covering a star or another label. The first ones have priority,
 * and those in `always` are kept in any case. Labels are centred on `x` with their middle at `y`.
 */
export function placeLabels(
  labels: readonly MapLabel[],
  stars: ReadonlyArray<{ x: number; y: number; radius: number }>,
  fontSize: number,
  always: ReadonlySet<string>,
): MapLabel[] {
  const box = (label: MapLabel) => ({
    left: label.x - label.text.length * fontSize * 0.31,
    right: label.x + label.text.length * fontSize * 0.31,
    top: label.y - fontSize * 0.6,
    bottom: label.y + fontSize * 0.6,
  });
  const taken = stars.map(({ x, y, radius }) => ({
    left: x - radius,
    right: x + radius,
    top: y - radius,
    bottom: y + radius,
  }));
  const ordered = [
    ...labels.filter((label) => always.has(label.id)),
    ...labels.filter((label) => !always.has(label.id)),
  ];
  return ordered.filter((label) => {
    const area = box(label);
    const free = taken.every(
      (other) =>
        area.right <= other.left ||
        area.left >= other.right ||
        area.bottom <= other.top ||
        area.top >= other.bottom,
    );
    if (!free && !always.has(label.id)) return false;
    taken.push(area);
    return true;
  });
}
