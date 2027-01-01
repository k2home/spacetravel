import { factionById, levelFrom, serviceFactor, stationKindOf } from "../factions/factions.js";
import type { FactionService } from "../factions/service.js";
import type { SystemLocation, TravelService } from "../navigation/travel.js";
import { randomUUID } from "node:crypto";
import type { Sql, TransactionSql } from "postgres";
import { craftingConfig } from "../crafting/recipes.js";
import type { MoneyService } from "../economy/service.js";
import { AppError } from "../errors.js";
import type { InventoryService } from "../inventory/service.js";
import { storageConfig, type PlayerStorageService } from "../inventory/storage.js";
import { tradeConfig, type TradeService } from "../market/trade.js";
import type { MiningService } from "../resources/mining.js";
import { maintenanceCost } from "./costs.js";
import {
  buildShip,
  fitModule,
  shipModules,
  type ManagedShip,
  type PersonalShipService,
  type ShipClass,
  isShipSlot,
  shipClasses,
  slotsOf,
  slotFor,
  type ShipSlot,
} from "./service.js";

/** Provisional ship prices in credits (roadmap section 23). Module prices stand in `shipModules`. */
export const shipPrices: Readonly<Record<ShipClass, number>> = {
  scout: 2_000,
  courier: 6_000,
  miner: 9_000,
  explorer: 12_000,
  freighter: 15_000,
  frigate: 18_000,
};

export const resaleConfig = {
  /** Provisional share of the purchase price paid for a used ship and its modules. */
  share: 0.5,
  /** Provisional: a used blueprint brings little. */
  blueprintShare: 0.2,
} as const;

/** Provisional repair prices in credits. */
export const repairPrices = { hullPoint: 4, damagedZone: 40 } as const;

/** Includes the maintenance of worn parts. */
export function repairCost(
  ship: Pick<ManagedShip, "class" | "hull" | "maxHull" | "damageZones" | "wear">,
): number {
  return Math.ceil(
    (ship.maxHull - ship.hull) * repairPrices.hullPoint +
      ship.damageZones.length * repairPrices.damagedZone +
      maintenanceCost(ship),
  );
}

/** Credits paid for a ship including installed modules, less the repairs it needs. */
export function resaleValue(
  ship: Pick<ManagedShip, "class" | "modules" | "hull" | "maxHull" | "damageZones" | "wear">,
): number {
  const modules = Object.values(ship.modules).reduce(
    (sum, id) => sum + (shipModules.find((module) => module.id === id)?.cost ?? 0),
    0,
  );
  const value = Math.floor((shipPrices[ship.class] + modules) * resaleConfig.share);
  return Math.max(1, value - repairCost(ship));
}

const itemOf = (moduleId: string) => "module." + moduleId;
const minorUnits = (credits: number) =>
  (BigInt(Math.round(credits)) * 10n ** BigInt(tradeConfig.currency.fractionDigits)).toString();

export interface ShipyardOverview {
  readonly balanceMinorUnits: string;
  readonly currency: { code: string; name: string; fractionDigits: number };
  readonly shipPrices: Readonly<Record<ShipClass, number>>;
  /** Places for modules of every class. */
  readonly slots: Readonly<Record<ShipClass, readonly ShipSlot[]>>;
  /** Credits paid for each ship including its installed modules. */
  readonly resaleValues: Readonly<Record<string, number>>;
  readonly repairCosts: Readonly<Record<string, number>>;
  /** Ships at a trading station. Purchases are delivered to one of them. */
  readonly dockedShipIds: readonly string[];
  /** Modules in the hold of each ship, ready for installation. */
  readonly storedModules: Readonly<Record<string, readonly string[]>>;
  /** Factions that regard the player as a friend. Their paints are free to use. */
  readonly friendlyFactions: readonly string[];
  /** Modules that only the stations of one faction sell, and only to allies. */
  readonly factionModules: ReadonlyArray<{
    readonly moduleId: string;
    readonly factionId: string;
    readonly factionName: string;
    readonly allied: boolean;
    /** Ships at a station of this faction. */
    readonly shipIds: readonly string[];
  }>;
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
    private readonly factions: FactionService,
    private readonly travel: TravelService,
  ) {}

  async overview(playerId: string): Promise<ShipyardOverview> {
    const market = await this.trade.overview(playerId);
    const holds = market.containers.filter((container) => container.ownerType === "ship");
    const { ships } = await this.ships.overview(playerId);
    const docked = new Set(
      market.stations
        .filter((station) => station.operatorType === "npc")
        .flatMap((station) => station.containerIds),
    );
    const repairs = await Promise.all(
      ships.map(async (ship) => {
        const factor = await this.repairFactor(this.sql, playerId, ship.id);
        return [ship.id, Math.ceil(repairCost(ship) * factor)] as const;
      }),
    );
    const dockedShipIds = holds.filter((hold) => docked.has(hold.id)).map((hold) => hold.ownerId);
    const owners = await Promise.all(
      dockedShipIds.map(async (id) => [id, await this.stationOwner(this.sql, id)] as const),
    );
    const points = await this.factions.reputations(playerId);
    return {
      balanceMinorUnits: market.balanceMinorUnits,
      currency: market.currency,
      shipPrices,
      slots: Object.fromEntries(
        shipClasses.map((shipClass) => [shipClass, slotsOf(shipClass)]),
      ) as unknown as ShipyardOverview["slots"],
      resaleValues: Object.fromEntries(ships.map((ship) => [ship.id, resaleValue(ship)])),
      repairCosts: Object.fromEntries(repairs),
      dockedShipIds,
      friendlyFactions: await this.factions.friendly(playerId),
      factionModules: shipModules.flatMap((module) =>
        module.factionId
          ? [
              {
                moduleId: module.id,
                factionId: module.factionId,
                factionName: factionById(module.factionId).name,
                allied: (points.get(module.factionId) ?? 0) >= levelFrom("allied"),
                shipIds: owners
                  .filter(([, owner]) => owner === module.factionId)
                  .map(([shipId]) => shipId),
              },
            ]
          : [],
      ),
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

  /** Sells a docked ship with an empty hold. The last ship cannot be sold. */
  async sellShip(input: {
    readonly playerId: string;
    readonly shipId: string;
    readonly idempotencyKey: string;
  }): Promise<void> {
    const { playerId, shipId } = input;
    const key = `${input.idempotencyKey}:ship-sale:${shipId}`;
    const [completed] = await this.sql`SELECT 1 FROM money_operations
      WHERE idempotency_key = ${key}`;
    if (completed) return;
    // Opens the wallet and the station of the system if this is the first visit.
    await this.overview(playerId);
    await this.mining.settle(playerId);
    await this.sql.begin(async (tx) => {
      const player = await this.lockPlayer(tx, playerId);
      // A parallel copy of this command may have finished while we waited for the lock.
      const [replayed] = await tx`SELECT 1 FROM money_operations WHERE idempotency_key = ${key}`;
      if (replayed) return;
      const ship = player.ships.find((entry) => entry.id === shipId);
      if (!ship) throw new AppError("Ship not found", 404, "SHIP_NOT_FOUND");
      if (ship.crewId) throw crewShip();
      // An own ship has to come first, because it carries the personal inventory.
      const remaining = player.ships
        .filter((entry) => entry.id !== shipId)
        .sort((left, right) => Number(Boolean(left.crewId)) - Number(Boolean(right.crewId)));
      if (!remaining[0] || remaining[0].crewId) {
        throw new AppError("Your last ship cannot be sold", 409, "LAST_SHIP");
      }
      const [busy] = await tx`SELECT 1 FROM mining_operations
        WHERE ship_id = ${shipId} AND status = 'running'`;
      if (busy) throw new AppError("Stop mining before selling the ship", 409, "SHIP_BUSY");
      const [job] = await tx`SELECT 1 FROM crafting_jobs
        WHERE ship_id = ${shipId} AND status = 'running'`;
      if (job) throw new AppError("The ship is still crafting", 409, "SHIP_BUSY");
      const docked = await tx<Array<{ ship_id: string; system_id: string }>>`
        SELECT position.ship_id, position.location->>'systemId' AS system_id
        FROM ship_positions position
        WHERE position.player_id = ${playerId}
          AND NOT EXISTS (SELECT 1 FROM ship_trips trip
            WHERE trip.ship_id = position.ship_id AND trip.status IN ('running', 'paused'))`;
      const systemOf = (id: string) => docked.find((entry) => entry.ship_id === id)?.system_id;
      const here = systemOf(shipId);
      const [station] = await tx`SELECT 1 FROM stations station
        JOIN station_services service ON service.station_id = station.id
        WHERE station.system_id = ${here ?? ""} AND station.status = 'operational'
          AND station.operator_type = 'npc'
          AND service.service_type = 'trade' AND service.enabled`;
      if (!station) throw notDocked();
      // The personal inventory travels with the first ship and must not jump between systems.
      if (player.ships[0]!.id === shipId && systemOf(remaining[0].id) !== here) {
        throw new AppError(
          "Your next ship must be in the same system to take over the personal inventory",
          409,
          "NOT_CO_LOCATED",
        );
      }
      const [hold] = await tx<Array<{ id: string }>>`SELECT id FROM inventory_containers
        WHERE owner_type = 'ship' AND owner_id = ${shipId} FOR UPDATE`;
      if (hold) {
        const [cargo] = await tx`SELECT 1 FROM inventory_stacks
          WHERE container_id = ${hold.id}::uuid LIMIT 1`;
        if (cargo) throw new AppError("The ship's hold must be empty", 409, "HOLD_NOT_EMPTY");
        await tx`DELETE FROM inventory_access WHERE container_id = ${hold.id}::uuid`;
      }
      // Position and journeys stay as history, because the journey log refers to them.
      await this.pay(tx, playerId, resaleValue(ship), key, "to-player");
      await this.saveShips(tx, playerId, player.state, remaining);
    });
  }

  /** Every set of modules the ship has had, newest first. */
  async configurations(playerId: string, shipId: string) {
    const { ships } = await this.ships.overview(playerId);
    if (!ships.some((ship) => ship.id === shipId)) {
      throw new AppError("Ship not found", 404, "SHIP_NOT_FOUND");
    }
    const rows = await this.sql<
      Array<{ version: number; modules: ManagedShip["modules"]; changed_at: Date | string }>
    >`SELECT version, modules, changed_at FROM ship_configurations
      WHERE ship_id = ${shipId} ORDER BY version DESC LIMIT 50`;
    return rows.map(({ version, modules, changed_at: changedAt }) => ({
      version,
      modules,
      changedAt: new Date(changedAt).toISOString(),
    }));
  }

  /** Stations repair ships of friends of their faction at a lower price. */
  async repairFactor(sql: Sql | TransactionSql, playerId: string, shipId: string): Promise<number> {
    const id = await this.stationOwner(sql, shipId);
    if (!id) return 1;
    const points = (await this.factions.reputations(playerId, sql)).get(id) ?? 0;
    return serviceFactor(points) * stationKindOf(id).repairFactor;
  }

  /** The faction that owns the system where the ship is. */
  private async stationOwner(
    sql: Sql | TransactionSql,
    shipId: string,
  ): Promise<string | undefined> {
    const [position] = await sql<Array<{ location: SystemLocation }>>`SELECT location
      FROM ship_positions WHERE ship_id = ${shipId}`;
    return position && (await this.factions.controller(position.location, sql)).id;
  }

  /** Fuel for a ship that waits in a system without a supply station. */
  async callForFuel(playerId: string, shipId: string, idempotencyKey: string): Promise<void> {
    await this.trade.openWallet(playerId);
    await this.travel.emergencyRefuel(playerId, shipId, (tx, credits) =>
      this.pay(tx, playerId, credits, `${idempotencyKey}:emergency:${shipId}`),
    );
  }

  /** Restores the hull and all damaged systems at a station with a repair service. */
  async repair(input: {
    readonly playerId: string;
    readonly shipId: string;
    readonly idempotencyKey: string;
  }): Promise<void> {
    const { playerId, shipId } = input;
    await this.assertDocked(playerId, shipId);
    await this.sql.begin(async (tx) => {
      const player = await this.lockPlayer(tx, playerId);
      const ship = player.ships.find((entry) => entry.id === shipId);
      if (!ship) throw new AppError("Ship not found", 404, "SHIP_NOT_FOUND");
      if (repairCost(ship) === 0) return;
      const factor = await this.repairFactor(tx, playerId, shipId);
      const cost = Math.ceil(repairCost(ship) * factor);
      const [station] = await tx`SELECT 1 FROM ship_positions position
        JOIN stations station ON station.system_id = position.location->>'systemId'
        JOIN station_services service ON service.station_id = station.id
        WHERE position.ship_id = ${shipId} AND station.status = 'operational'
          AND service.service_type = 'repair' AND service.enabled
          AND NOT EXISTS (SELECT 1 FROM ship_trips trip
            WHERE trip.ship_id = position.ship_id AND trip.status IN ('running', 'paused'))`;
      if (!station) throw notDocked();
      if (!(await this.pay(tx, playerId, cost, `${input.idempotencyKey}:repair:${shipId}`))) return;
      await this.saveShips(
        tx,
        playerId,
        player.state,
        player.ships.map((entry) =>
          entry.id === shipId
            ? {
                ...entry,
                hull: entry.maxHull,
                damageZones: [],
                wear: 0,
                status: "operational" as const,
              }
            : entry,
        ),
      );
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
    const { factionId } = module;
    if (module.quality !== "standard" && !factionId) {
      throw new AppError("Only workshops make this module", 409, "MODULE_NOT_FOR_SALE");
    }
    if (module.cost === 0) {
      throw new AppError("Basic equipment does not need to be bought", 409, "MODULE_IS_FREE");
    }
    await this.assertDocked(playerId, shipId);
    if (factionId) {
      if ((await this.stationOwner(this.sql, shipId)) !== factionId) {
        throw new AppError("Only stations of this faction sell it", 409, "WRONG_FACTION");
      }
      const points = (await this.factions.reputations(playerId)).get(factionId) ?? 0;
      if (points < levelFrom("allied")) {
        throw new AppError("The faction only sells this to allies", 403, "NOT_ALLIED");
      }
    }
    const holdId = await this.hold(playerId, shipId);
    await this.sql.begin(async (tx) => {
      const player = await this.lockPlayer(tx, playerId);
      if (!player.ships.some((ship) => ship.id === shipId)) {
        throw new AppError("Ship not found", 404, "SHIP_NOT_FOUND");
      }
      // Same lock order as market purchases: storage first, then money.
      await tx`SELECT 1 FROM inventory_containers WHERE id = ${holdId}::uuid FOR UPDATE`;
      const key = `${input.idempotencyKey}:module:${moduleId}`;
      if (!(await this.pay(tx, playerId, module.cost, key))) return;
      await this.store(tx, playerId, holdId, moduleId, "module.purchased", key);
    });
  }

  /** Free basic equipment is always available, everything else must be in the ship's hold. */
  async installModule(
    playerId: string,
    shipId: string,
    moduleId: string,
    slot?: ShipSlot,
  ): Promise<void> {
    const module = shipModules.find((entry) => entry.id === moduleId);
    if (!module) throw new AppError("Module not found", 404, "MODULE_NOT_FOUND");
    if (slot !== undefined && !isShipSlot(slot)) {
      throw new AppError("Invalid slot", 400, "VALIDATION_FAILED");
    }
    await this.refit(playerId, shipId, (ship) => [
      { slot: slot ?? slotFor(ship, module), moduleId },
    ]);
  }

  async removeModule(playerId: string, shipId: string, slot: ShipSlot): Promise<void> {
    if (!isShipSlot(slot)) throw new AppError("Invalid slot", 400, "VALIDATION_FAILED");
    await this.refit(playerId, shipId, () => [{ slot, moduleId: null }]);
  }

  /** Fits a ship with a saved set of modules, completely or not at all. */
  async applyModules(
    playerId: string,
    shipId: string,
    modules: ManagedShip["modules"],
  ): Promise<void> {
    await this.refit(playerId, shipId, (ship) => {
      const slots = slotsOf(ship.class);
      return [
        // Removed modules go to the hold first, from where they may return into another slot.
        ...slots
          .filter((slot) => ship.modules[slot] && ship.modules[slot] !== (modules[slot] ?? null))
          .map((slot) => ({ slot, moduleId: null })),
        ...slots.flatMap((slot) =>
          modules[slot] ? [{ slot, moduleId: modules[slot] as string }] : [],
        ),
      ];
    });
  }

  /** Repeating a confirmed change has no further effect. */
  private async refit(
    playerId: string,
    shipId: string,
    plan: (ship: ManagedShip) => ReadonlyArray<{
      readonly slot: ShipSlot;
      readonly moduleId: string | null;
    }>,
  ): Promise<void> {
    // Credits the yield of the previous module before it is replaced.
    await this.mining.settle(playerId);
    const holdId = await this.hold(playerId, shipId);
    await this.sql.begin(async (tx) => {
      const player = await this.lockPlayer(tx, playerId);
      const ship = player.ships.find((entry) => entry.id === shipId);
      if (!ship) throw new AppError("Ship not found", 404, "SHIP_NOT_FOUND");
      let refitted = ship;
      for (const { slot, moduleId } of plan(ship)) {
        refitted = await this.change(tx, playerId, holdId, refitted, slot, moduleId);
      }
      if (refitted === ship) return;
      await this.saveShips(
        tx,
        playerId,
        player.state,
        player.ships.map((entry) => (entry.id === shipId ? refitted : entry)),
      );
    });
  }

  /** Moves one module between the hold and a slot. */
  private async change(
    tx: TransactionSql,
    playerId: string,
    holdId: string,
    ship: ManagedShip,
    slot: ShipSlot,
    moduleId: string | null,
  ): Promise<ManagedShip> {
    const shipId = ship.id;
    const previousId = ship.modules[slot] ?? null;
    if (previousId === moduleId) return ship;
    if (previousId !== null && ship.crewId) throw crewShip();
    const [trip] = await tx`SELECT 1 FROM ship_trips
      WHERE ship_id = ${shipId} AND status IN ('running', 'paused')`;
    if (trip) throw new AppError("The ship is travelling", 409, "SHIP_IN_TRANSIT");
    if (previousId === craftingConfig.workshopModuleId) {
      const [job] = await tx`SELECT 1 FROM crafting_jobs
        WHERE ship_id = ${shipId} AND status = 'running' AND place = 'ship'`;
      if (job) throw new AppError("The workshop is in use", 409, "SHIP_BUSY");
    }
    const refitted = fitModule(ship, slot, moduleId);
    const key = `refit:${randomUUID()}`;
    const isFree = (id: string) => shipModules.some((entry) => entry.id === id && !entry.cost);
    if (moduleId !== null && !isFree(moduleId)) {
      const taken = await this.inventory.take(tx, {
        containerId: holdId,
        actor: { type: "player", id: playerId },
        itemId: itemOf(moduleId),
        quantity: 1,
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
    return refitted;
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
    direction: "from-player" | "to-player" = "from-player",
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
      direction === "from-player" ? player.id : treasury.id,
      direction === "from-player" ? treasury.id : player.id,
      direction === "from-player"
        ? { type: "player", id: playerId }
        : { type: "system", id: tradeConfig.treasuryId },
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

function crewShip(): AppError {
  return new AppError("This belongs to your crew", 409, "CREW_PROPERTY");
}

function notDocked(): AppError {
  return new AppError("Your ship must be docked at a trading station", 409, "NOT_DOCKED");
}
