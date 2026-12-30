import { randomUUID } from "node:crypto";
import type { Sql, TransactionSql } from "postgres";
import type { MoneyService } from "../economy/service.js";
import { AppError } from "../errors.js";
import type { InventoryService } from "../inventory/service.js";
import { storageConfig, type PlayerStorageService } from "../inventory/storage.js";
import { tradeConfig, type TradeService } from "../market/trade.js";
import type { MiningService } from "../resources/mining.js";
import {
  buildShip,
  fitModule,
  shipModules,
  type ManagedShip,
  type PersonalShipService,
  type ShipClass,
  type ShipSlot,
} from "./service.js";

/** Provisional ship prices in credits (roadmap section 23). Module prices stand in `shipModules`. */
export const shipPrices: Readonly<Record<ShipClass, number>> = {
  scout: 2_000,
  courier: 6_000,
  frigate: 18_000,
};

const slots: readonly ShipSlot[] = ["drive", "reactor", "utility", "cargo"];
const itemOf = (moduleId: string) => "module." + moduleId;
const minorUnits = (credits: number) =>
  (BigInt(credits) * 10n ** BigInt(tradeConfig.currency.fractionDigits)).toString();

export interface ShipyardOverview {
  readonly balanceMinorUnits: string;
  readonly currency: { code: string; name: string; fractionDigits: number };
  readonly shipPrices: Readonly<Record<ShipClass, number>>;
  /** Ships at a trading station. Purchases are delivered to one of them. */
  readonly dockedShipIds: readonly string[];
  /** Modules in the hold of each ship, ready for installation. */
  readonly storedModules: Readonly<Record<string, readonly string[]>>;
}

/** Buys ships and modules and changes the equipment of ships. */
export class ShipyardService {
  constructor(
    private readonly sql: Sql,
    private readonly ships: PersonalShipService,
    private readonly storage: PlayerStorageService,
    private readonly inventory: InventoryService,
    private readonly mining: MiningService,
    private readonly trade: TradeService,
    private readonly money: MoneyService,
  ) {}

  async overview(playerId: string): Promise<ShipyardOverview> {
    const market = await this.trade.overview(playerId);
    const holds = market.containers.filter((container) => container.ownerType === "ship");
    const docked = new Set(market.stations.flatMap((station) => station.containerIds));
    return {
      balanceMinorUnits: market.balanceMinorUnits,
      currency: market.currency,
      shipPrices,
      dockedShipIds: holds.filter((hold) => docked.has(hold.id)).map((hold) => hold.ownerId),
      storedModules: Object.fromEntries(
        holds.map((hold) => [
          hold.ownerId,
          shipModules
            .filter((module) => hold.stacks.some((stack) => stack.itemId === itemOf(module.id)))
            .map((module) => module.id),
        ]),
      ),
    };
  }

  /** The new ship appears next to `deliveryShipId`, which must be docked at a station. */
  async buyShip(input: {
    readonly playerId: string;
    readonly deliveryShipId: string;
    readonly shipClass: ShipClass;
    readonly name: string;
    readonly idempotencyKey: string;
  }): Promise<void> {
    const { playerId, deliveryShipId, shipClass } = input;
    if (!Object.hasOwn(shipPrices, shipClass)) {
      throw new AppError("Invalid ship class", 400, "INVALID_SHIP_CLASS");
    }
    await this.assertDocked(playerId, deliveryShipId);
    await this.sql.begin(async (tx) => {
      const player = await this.lockPlayer(tx, playerId);
      const key = `${input.idempotencyKey}:ship:${shipClass}`;
      if (!(await this.pay(tx, playerId, shipPrices[shipClass], key))) return;
      const ship = buildShip(playerId, player.ships, shipClass, input.name);
      const delivered = await tx`INSERT INTO ship_positions (ship_id, player_id, location)
        SELECT ${ship.id}, ${playerId}, location FROM ship_positions
        WHERE ship_id = ${deliveryShipId} AND player_id = ${playerId}
          AND NOT EXISTS (SELECT 1 FROM ship_trips
            WHERE ship_id = ${deliveryShipId} AND status IN ('running', 'paused'))
        RETURNING ship_id`;
      if (delivered.length !== 1) throw notDocked();
      await this.saveShips(tx, playerId, player.state, [...player.ships, ship]);
    });
  }

  /** Delivers the module into the hold of the given ship. */
  async buyModule(input: {
    readonly playerId: string;
    readonly shipId: string;
    readonly moduleId: string;
    readonly idempotencyKey: string;
  }): Promise<void> {
    const { playerId, shipId, moduleId } = input;
    const module = shipModules.find((entry) => entry.id === moduleId);
    if (!module) throw new AppError("Module not found", 404, "MODULE_NOT_FOUND");
    if (module.cost === 0) {
      throw new AppError("Basic equipment does not need to be bought", 409, "MODULE_IS_FREE");
    }
    await this.assertDocked(playerId, shipId);
    const holdId = await this.hold(playerId, shipId);
    await this.sql.begin(async (tx) => {
      await this.lockPlayer(tx, playerId);
      // Same lock order as market purchases: storage first, then money.
      await tx`SELECT 1 FROM inventory_containers WHERE id = ${holdId}::uuid FOR UPDATE`;
      const key = `${input.idempotencyKey}:module:${moduleId}`;
      if (!(await this.pay(tx, playerId, module.cost, key))) return;
      await this.store(tx, playerId, holdId, moduleId, "module.purchased", key);
    });
  }

  /** Free basic equipment is always available, everything else must be in the ship's hold. */
  async installModule(playerId: string, shipId: string, moduleId: string): Promise<void> {
    const module = shipModules.find((entry) => entry.id === moduleId);
    if (!module) throw new AppError("Module not found", 404, "MODULE_NOT_FOUND");
    await this.refit(playerId, shipId, module.slot, module.id);
  }

  async removeModule(playerId: string, shipId: string, slot: ShipSlot): Promise<void> {
    if (!slots.includes(slot)) throw new AppError("Invalid slot", 400, "VALIDATION_FAILED");
    await this.refit(playerId, shipId, slot, null);
  }

  /** Repeating a confirmed change has no further effect. */
  private async refit(
    playerId: string,
    shipId: string,
    slot: ShipSlot,
    moduleId: string | null,
  ): Promise<void> {
    // Credits the yield of the previous module before it is replaced.
    await this.mining.settle(playerId);
    const holdId = await this.hold(playerId, shipId);
    await this.sql.begin(async (tx) => {
      const player = await this.lockPlayer(tx, playerId);
      const ship = player.ships.find((entry) => entry.id === shipId);
      if (!ship) throw new AppError("Ship not found", 404, "SHIP_NOT_FOUND");
      const previousId = ship.modules[slot];
      if (previousId === moduleId) return;
      const [trip] = await tx`SELECT 1 FROM ship_trips
        WHERE ship_id = ${shipId} AND status IN ('running', 'paused')`;
      if (trip) throw new AppError("The ship is travelling", 409, "SHIP_IN_TRANSIT");
      const refitted = fitModule(ship, slot, moduleId);
      const key = `refit:${randomUUID()}`;
      const isFree = (id: string) => shipModules.some((entry) => entry.id === id && !entry.cost);
      if (moduleId !== null && !isFree(moduleId)) {
        const taken = await this.inventory.takeOne(tx, {
          containerId: holdId,
          actor: { type: "player", id: playerId },
          itemId: itemOf(moduleId),
          operationKey: key + ":in",
          eventType: "module.installed",
          metadata: { shipId, slot },
        });
        if (!taken) {
          throw new AppError("The module is not in the ship's hold", 409, "MODULE_NOT_OWNED");
        }
      }
      if (refitted.cargoCapacity !== ship.cargoCapacity) {
        await tx`UPDATE inventory_containers
          SET capacity_weight_grams = ${String(refitted.cargoCapacity * storageConfig.cargoUnitWeightGrams)},
            capacity_volume_cm3 = ${String(refitted.cargoCapacity * storageConfig.cargoUnitVolumeCm3)},
            revision = revision + 1, updated_at = now()
          WHERE id = ${holdId}::uuid`;
      }
      // Fails if the hold has no room, also when removing the module shrinks the hold.
      if (previousId !== null && !isFree(previousId)) {
        await this.store(tx, playerId, holdId, previousId, "module.removed", key + ":out");
      }
      await this.saveShips(
        tx,
        playerId,
        player.state,
        player.ships.map((entry) => (entry.id === shipId ? refitted : entry)),
      );
    });
  }

  private async store(
    tx: TransactionSql,
    playerId: string,
    holdId: string,
    moduleId: string,
    eventType: string,
    operationKey: string,
  ): Promise<void> {
    const stored = await this.inventory.addFitting(tx, {
      containerId: holdId,
      actor: { type: "player", id: playerId },
      itemId: itemOf(moduleId),
      quantity: 1,
      operationKey,
      eventType,
      metadata: { moduleId },
    });
    if (stored !== 1) {
      throw new AppError("Not enough room in the ship's hold", 409, "CAPACITY_EXCEEDED");
    }
  }

  /** Returns false if this purchase was already completed. */
  private async pay(
    tx: TransactionSql,
    playerId: string,
    credits: number,
    key: string,
  ): Promise<boolean> {
    const { code } = tradeConfig.currency;
    const accounts = await tx<Array<{ id: string; owner_type: string }>>`
      SELECT id, owner_type FROM currency_accounts
      WHERE currency_code = ${code}
        AND ((owner_type = 'treasury' AND owner_id = ${tradeConfig.treasuryId})
          OR (owner_type = 'player' AND owner_id = ${playerId}))`;
    const player = accounts.find((account) => account.owner_type === "player");
    const treasury = accounts.find((account) => account.owner_type === "treasury");
    if (!player || !treasury) throw new Error("Money accounts are missing");
    const { replayed } = await this.money.transferWithin(
      tx,
      player.id,
      treasury.id,
      { type: "player", id: playerId },
      minorUnits(credits),
      key,
    );
    return !replayed;
  }

  /** Also opens the wallet, because it reads the market overview. */
  private async assertDocked(playerId: string, shipId: string): Promise<void> {
    if (!(await this.overview(playerId)).dockedShipIds.includes(shipId)) throw notDocked();
  }

  private async hold(playerId: string, shipId: string): Promise<string> {
    const { ships } = await this.ships.overview(playerId);
    const containers = await this.storage.list(playerId, ships);
    const hold = containers.find(
      (container) => container.ownerType === "ship" && container.ownerId === shipId,
    );
    if (!hold) throw new AppError("Ship not found", 404, "SHIP_NOT_FOUND");
    return hold.id;
  }

  private async lockPlayer(tx: TransactionSql, playerId: string) {
    const [row] = await tx<Array<{ state: Record<string, unknown> }>>`
      SELECT state FROM player_states WHERE player_id = ${playerId} FOR UPDATE`;
    if (!row) throw new AppError("Ship not found", 404, "SHIP_NOT_FOUND");
    return { state: row.state, ships: row.state.ships as ManagedShip[] };
  }

  private async saveShips(
    tx: TransactionSql,
    playerId: string,
    state: Record<string, unknown>,
    ships: readonly ManagedShip[],
  ): Promise<void> {
    const next = { ...state, ships, personalShip: ships[0] };
    await tx`UPDATE player_states SET state = ${JSON.stringify(next)}::text::jsonb,
      version = version + 1, updated_at = now() WHERE player_id = ${playerId}`;
  }
}

function notDocked(): AppError {
  return new AppError("Your ship must be docked at a trading station", 409, "NOT_DOCKED");
}
