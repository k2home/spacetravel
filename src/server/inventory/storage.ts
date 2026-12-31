import { randomUUID } from "node:crypto";
import type { Sql } from "postgres";
import { AppError } from "../errors.js";
import type { InventoryContainerView, InventoryService } from "./service.js";

/**
 * Provisional balancing values, kept in one place until roadmap section 23 fixes storage limits.
 * One ship cargo unit holds one metric tonne and one cubic metre.
 */
export const storageConfig = {
  cargoUnitWeightGrams: 1_000_000,
  cargoUnitVolumeCm3: 1_000_000,
  personalCapacityUnits: 10,
  /** Every expansion costs one more share than the one before. */
  personalExpansion: { units: 5, most: 6, credits: 500 },
} as const;

export interface StorageShip {
  readonly id: string;
  readonly name: string;
  readonly cargoCapacity: number;
}

export interface PlayerStorageView extends InventoryContainerView {
  readonly name: string | null;
}

/** Cargo units occupied by a container: the scarcer of weight and volume decides. */
export function usedCargoUnits(
  container: Pick<InventoryContainerView, "usedWeightGrams" | "usedVolumeCm3">,
): number {
  return Math.max(
    Math.ceil(container.usedWeightGrams / storageConfig.cargoUnitWeightGrams),
    Math.ceil(container.usedVolumeCm3 / storageConfig.cargoUnitVolumeCm3),
  );
}

/** Provides the personal inventory and the cargo holds of a player's own ships. */
export class PlayerStorageService {
  constructor(
    private readonly sql: Sql,
    private readonly inventory: InventoryService,
  ) {}

  /** `ships` must come from the server-side ship service; ownership is derived from it. */
  async list(playerId: string, ships: readonly StorageShip[]): Promise<PlayerStorageView[]> {
    const owners = [
      {
        type: "player",
        id: playerId,
        name: null,
        units: storageConfig.personalCapacityUnits as number,
      },
      ...ships.map((ship) => ({
        type: "ship",
        id: ship.id,
        name: ship.name,
        units: ship.cargoCapacity,
      })),
    ];
    const ids = await this.sql.begin(async (tx) => {
      const result: Array<{ id: string; name: string | null }> = [];
      // Waits for a running sale. A ship sold since the caller read its list must not get access again.
      const owned = await tx<Array<{ id: string }>>`SELECT ship->>'id' AS id
        FROM (SELECT state FROM player_states WHERE player_id = ${playerId} FOR SHARE) AS player,
          jsonb_array_elements(player.state->'ships') AS ship`;
      for (const owner of owners) {
        if (owner.type === "ship" && !owned.some((ship) => ship.id === owner.id)) continue;
        await tx`INSERT INTO inventory_containers
          (id, owner_type, owner_id, capacity_weight_grams, capacity_volume_cm3)
          VALUES (${randomUUID()}::uuid, ${owner.type}, ${owner.id},
            ${String(owner.units * storageConfig.cargoUnitWeightGrams)},
            ${String(owner.units * storageConfig.cargoUnitVolumeCm3)})
          ON CONFLICT (owner_type, owner_id) DO NOTHING`;
        const [container] = await tx<Array<{ id: string }>>`SELECT id FROM inventory_containers
          WHERE owner_type = ${owner.type} AND owner_id = ${owner.id}`;
        if (!container) throw new Error("Inventory container was not provisioned");
        if (owner.type === "ship") {
          await tx`INSERT INTO inventory_access
            (container_id, principal_type, principal_id, can_view, can_deposit, can_withdraw, granted_by)
            VALUES (${container.id}::uuid, 'player', ${playerId}, true, true, true, 'system')
            ON CONFLICT (container_id, principal_type, principal_id) DO NOTHING`;
        }
        result.push({ id: container.id, name: owner.name });
      }
      return result;
    });
    const views: PlayerStorageView[] = [];
    for (const { id, name } of ids) {
      try {
        const view = await this.inventory.get(id, { type: "player", id: playerId });
        views.push({ ...view, name });
      } catch (error) {
        // The ship was sold after its hold was looked up.
        if (name === null || !(error instanceof AppError) || error.statusCode !== 403) throw error;
      }
    }
    return views;
  }
}
