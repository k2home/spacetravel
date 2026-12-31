import { randomUUID } from "node:crypto";
import type { Sql } from "postgres";
import { AppError } from "../errors.js";
import { tradeConfig, type TradeService } from "../market/trade.js";
import { storageConfig } from "./storage.js";

/** Price of the next expansion in credits, or null at the largest size. */
export function expansionPrice(units: number): number | null {
  const { personalCapacityUnits, personalExpansion } = storageConfig;
  // The first size may have been changed since the inventory was opened.
  const bought = Math.max(0, Math.round((units - personalCapacityUnits) / personalExpansion.units));
  return bought >= personalExpansion.most ? null : personalExpansion.credits * (bought + 1);
}

/** Lets players enlarge their personal inventory at a station. */
export class PersonalStorageService {
  constructor(
    private readonly sql: Sql,
    private readonly trade: TradeService,
  ) {}

  /** `units` is the size the player has seen, so a repeated request does not buy twice. */
  async expand(playerId: string, units: number): Promise<void> {
    const { stations } = await this.trade.overview(playerId);
    await this.sql.begin(async (tx) => {
      await tx`SELECT 1 FROM player_states WHERE player_id = ${playerId}::uuid FOR UPDATE`;
      const [hold] = await tx<Array<{ id: string; weight: string }>>`
        SELECT id, capacity_weight_grams::text AS weight FROM inventory_containers
        WHERE owner_type = 'player' AND owner_id = ${playerId} FOR UPDATE`;
      if (!hold) throw new AppError("Inventory not found", 404, "INVENTORY_NOT_FOUND");
      if (Number(hold.weight) / storageConfig.cargoUnitWeightGrams !== units) return;
      const price = expansionPrice(units);
      if (price === null) {
        throw new AppError("The inventory has its largest size", 409, "LARGEST_SIZE");
      }
      if (!stations.some((station) => station.operatorType === "npc")) {
        throw new AppError("Your ship must be docked at a station", 409, "NOT_DOCKED");
      }
      const next = units + storageConfig.personalExpansion.units;
      await tx`UPDATE inventory_containers SET revision = revision + 1, updated_at = now(),
        capacity_weight_grams = ${next * storageConfig.cargoUnitWeightGrams},
        capacity_volume_cm3 = ${next * storageConfig.cargoUnitVolumeCm3} WHERE id = ${hold.id}`;
      const amount = BigInt(price) * 10n ** BigInt(tradeConfig.currency.fractionDigits);
      await this.trade.charge(tx, playerId, amount.toString(), "personal-storage:" + randomUUID());
    });
  }
}
