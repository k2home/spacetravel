export interface CargoCapacity {
  readonly cargoUsed: number;
  readonly cargoCapacity: number;
}

export function capacityPercent(used: number, capacity: number): number {
  if (!Number.isFinite(used) || !Number.isFinite(capacity) || capacity <= 0) return 0;
  return Math.min(100, Math.max(0, (used / capacity) * 100));
}

export function sumCargoCapacity(ships: readonly CargoCapacity[]): {
  used: number;
  capacity: number;
  available: number;
} {
  const used = ships.reduce((sum, ship) => sum + ship.cargoUsed, 0);
  const capacity = ships.reduce((sum, ship) => sum + ship.cargoCapacity, 0);
  return { used, capacity, available: Math.max(0, capacity - used) };
}
