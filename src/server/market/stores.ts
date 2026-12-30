import { randomUUID } from "node:crypto";
import type { Sql, TransactionSql } from "postgres";
import { AppError } from "../errors.js";
import type { InventoryContainerView, InventoryService } from "../inventory/service.js";
import { storageConfig } from "../inventory/storage.js";

/** Provisional values (roadmap section 23). Paid once, there is no rent that can run out. */
export const stationStorageConfig = {
  baseUnits: 20,
  unitsPerExpansion: 20,
  maxExpansions: 9,
  openingMinorUnits: 20_000,
  /** The n-th expansion costs n times this amount. */
  expansionMinorUnits: 30_000,
} as const;

export interface StationStorageView {
  readonly stationId: string;
  readonly container: InventoryContainerView;
  readonly expansions: number;
  /** Price of the next expansion, or null at full size. */
  readonly expansionMinorUnits: string | null;
}

export type Charge = (
  tx: TransactionSql,
  playerId: string,
  amountMinorUnits: string,
  key: string,
) => Promise<void>;

const units = (expansions: number) =>
  stationStorageConfig.baseUnits + expansions * stationStorageConfig.unitsPerExpansion;

/** A player's own storage at a station. It stays when the ships leave. */
export class StationStorageService {
  constructor(
    private readonly sql: Sql,
    private readonly inventory: InventoryService,
  ) {}

  async list(playerId: string): Promise<StationStorageView[]> {
    const rows = await this.sql<
      Array<{ container_id: string; station_id: string; expansions: number }>
    >`SELECT container_id, station_id, expansions FROM station_storages
      WHERE player_id = ${playerId} ORDER BY created_at, container_id`;
    return Promise.all(
      rows.map(async (row) => ({
        stationId: row.station_id,
        container: await this.inventory.get(row.container_id, { type: "player", id: playerId }),
        expansions: row.expansions,
        expansionMinorUnits:
          row.expansions < stationStorageConfig.maxExpansions
            ? String(stationStorageConfig.expansionMinorUnits * (row.expansions + 1))
            : null,
      })),
    );
  }

  /** Opens the storage once. A repeated call changes nothing and costs nothing. */
  async open(playerId: string, stationId: string, charge: Charge): Promise<void> {
    const ownerId = stationId + ":" + playerId;
    const units = stationStorageConfig.baseUnits;
    await this.sql.begin(async (tx) => {
      const id = randomUUID();
      const created = await tx`INSERT INTO inventory_containers
        (id, owner_type, owner_id, capacity_weight_grams, capacity_volume_cm3)
        VALUES (${id}::uuid, 'station', ${ownerId},
          ${String(units * storageConfig.cargoUnitWeightGrams)},
          ${String(units * storageConfig.cargoUnitVolumeCm3)})
        ON CONFLICT (owner_type, owner_id) DO NOTHING RETURNING id`;
      if (created.length === 0) return;
      await tx`INSERT INTO inventory_access
        (container_id, principal_type, principal_id, can_view, can_deposit, can_withdraw, granted_by)
        VALUES (${id}::uuid, 'player', ${playerId}, true, true, true, 'system')`;
      await tx`INSERT INTO station_storages (container_id, station_id, player_id)
        VALUES (${id}::uuid, ${stationId}::uuid, ${playerId})`;
      const price = String(stationStorageConfig.openingMinorUnits);
      await charge(tx, playerId, price, "station-storage:" + id);
    });
  }

  /** `expansions` is the number the player saw, so that a repeated call does not pay twice. */
  async expand(
    playerId: string,
    stationId: string,
    expansions: number,
    charge: Charge,
  ): Promise<void> {
    await this.sql.begin(async (tx) => {
      const [storage] = await tx<Array<{ container_id: string; expansions: number }>>`
        SELECT container_id, expansions FROM station_storages
        WHERE station_id = ${stationId}::uuid AND player_id = ${playerId} FOR UPDATE`;
      if (!storage) throw new AppError("Storage not found", 404, "STORAGE_NOT_FOUND");
      if (storage.expansions !== expansions) return;
      if (expansions >= stationStorageConfig.maxExpansions) {
        throw new AppError("The storage has reached its full size", 409, "STORAGE_FULL_SIZE");
      }
      const next = expansions + 1;
      await tx`UPDATE station_storages SET expansions = ${next}
        WHERE container_id = ${storage.container_id}::uuid`;
      await tx`UPDATE inventory_containers SET
          capacity_weight_grams = ${String(units(next) * storageConfig.cargoUnitWeightGrams)},
          capacity_volume_cm3 = ${String(units(next) * storageConfig.cargoUnitVolumeCm3)},
          revision = revision + 1, updated_at = now()
        WHERE id = ${storage.container_id}::uuid`;
      const price = String(stationStorageConfig.expansionMinorUnits * next);
      await charge(tx, playerId, price, `station-storage:${storage.container_id}:${next}`);
    });
  }
}
