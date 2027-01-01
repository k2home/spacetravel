import { randomUUID } from "node:crypto";
import type { Sql, TransactionSql } from "postgres";
import { energyFactor } from "../combat/rules.js";
import { classStat, moduleStat } from "../ships/service.js";
import { richer } from "../crews/technology.js";
import { bareMiningShare, effectiveLevels, personalLevels } from "../research/network.js";
import { AppError } from "../errors.js";
import { marketPrice } from "../../shared/pricing.js";
import type { RegionService } from "../economy/regions.js";
import { goods, targetStock } from "../economy/simulation.js";
import type { InventoryService } from "../inventory/service.js";
import type { PlayerStorageService } from "../inventory/storage.js";
import type { SystemLocation, TravelService } from "../navigation/travel.js";
import type { ManagedShip, PersonalShipService } from "../ships/service.js";
import type { GalaxyWorldService } from "../world/service.js";
import { mineableResources, regenerated, systemDeposits, type Deposit } from "./deposits.js";
import { eachDue } from "../dueWork.js";

export type MiningFinishReason = "stopped" | "cargo_full" | "depleted" | "module_missing";

export interface MiningOperationView {
  readonly id: string;
  readonly planetId: string;
  readonly resourceName: string;
  readonly unitsPerHour: number;
  readonly minedUnits: number;
  readonly status: "running" | "finished";
  readonly finishReason: MiningFinishReason | null;
  readonly startedAt: string;
  /** What is still to come, while the operation is running. */
  readonly forecast: MiningForecast | null;
}

export interface DepositView {
  readonly planetId: string;
  readonly planetType: string;
  readonly orbitalIndex: number;
  readonly moonIndex: number | null;
  readonly resourceId: string;
  readonly resourceName: string;
  readonly available: number;
  readonly capacity: number;
  readonly unitsPerHour: number;
  readonly requiredModule: string;
  readonly moduleInstalled: boolean;
  /** Speed without the module compared to mining with it, 0 if that is not possible. */
  readonly bareShare: number;
  /** What mining brings until the hold is full or the deposit is empty. */
  readonly forecast: MiningForecast;
}

export interface MiningForecast {
  readonly units: number;
  readonly seconds: number;
  /** Whether the hold decides about the end, and not the deposit. */
  readonly fillsHold: boolean;
  /** What stations of the region pay for these units on average. */
  readonly revenueMinorUnits: string | null;
}

export interface ShipMiningView {
  readonly shipId: string;
  readonly name: string;
  readonly systemName: string;
  readonly inTransit: boolean;
  /** Running operation, otherwise the most recent one. */
  readonly operation: MiningOperationView | null;
  /** Only known while the ship is present in the system. */
  readonly deposits: readonly DepositView[];
}

interface OperationRow {
  id: string;
  idempotency_key: string;
  player_id: string;
  ship_id: string;
  planet_id: string;
  resource_id: string;
  units_per_hour: number;
  /** Started without the matching module. */
  bare: boolean;
  capacity: number;
  regeneration_per_hour: number;
  mined_units: string;
  status: "running" | "finished";
  finish_reason: MiningFinishReason | null;
  started_at: Date | string;
  settled_at: Date | string;
}

interface DepositRow {
  planet_id: string;
  resource_id: string;
  available: number;
  updated_at: Date | string;
}

const time = (value: Date | string) => new Date(value).getTime();

function resourceOf(id: string) {
  const resource = mineableResources.find((entry) => entry.id === id);
  if (!resource) throw new Error("Unknown mineable resource: " + id);
  return resource;
}

function toView(row: OperationRow, forecast: MiningForecast | null): MiningOperationView {
  return {
    id: row.id,
    planetId: row.planet_id,
    resourceName: resourceOf(row.resource_id).name,
    unitsPerHour: row.units_per_hour,
    minedUnits: Number(row.mined_units),
    status: row.status,
    finishReason: row.finish_reason,
    startedAt: new Date(row.started_at).toISOString(),
    forecast: row.status === "running" ? forecast : null,
  };
}

/** Automatic mining. Yield follows from persisted timestamps, so it continues while offline. */
export class MiningService {
  /** Set once the economy exists. Without it there are no prices. */
  regions?: Pick<RegionService, "region">;

  constructor(
    private readonly sql: Sql,
    private readonly galaxy: GalaxyWorldService,
    private readonly ships: PersonalShipService,
    private readonly travel: TravelService,
    private readonly inventory: InventoryService,
    private readonly storage: PlayerStorageService,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async overview(playerId: string): Promise<ShipMiningView[]> {
    await this.settle(playerId);
    const { ships } = await this.ships.overview(playerId);
    const located = await this.travel.overview(playerId);
    const { mining } = await effectiveLevels(this.sql, { type: "player", id: playerId });
    const bareShare = bareMiningShare((await personalLevels(this.sql, playerId)).mining);
    const operations = await this.sql<OperationRow[]>`SELECT DISTINCT ON (ship_id) *
      FROM mining_operations WHERE player_id = ${playerId}
      ORDER BY ship_id, (status = 'running') DESC, started_at DESC`;
    const holds = await this.storage.list(playerId, ships);
    const sizes = await this.sql<
      Array<{ item_id: string; weight: string; volume: string }>
    >`SELECT item_id, unit_weight_grams::text AS weight, unit_volume_cm3::text AS volume
      FROM item_definitions
      WHERE active AND item_id = ANY(${mineableResources.map((entry) => entry.itemId)}::text[])`;
    const room = (shipId: string, itemId: string) => {
      const hold = holds.find((entry) => entry.ownerType === "ship" && entry.ownerId === shipId);
      const size = sizes.find((entry) => entry.item_id === itemId);
      if (!hold || !size) return 0;
      const fits = (free: number, unit: number) => (unit > 0 ? free / unit : Infinity);
      const units = Math.min(
        fits(hold.capacityWeightGrams - hold.usedWeightGrams, Number(size.weight)),
        fits(hold.capacityVolumeCm3 - hold.usedVolumeCm3, Number(size.volume)),
      );
      return Number.isFinite(units) ? Math.max(0, Math.floor(units)) : 0;
    };
    return Promise.all(
      ships.map(async (ship) => {
        const position = located.ships.find((entry) => entry.shipId === ship.id);
        if (!position) throw new Error("Ship has no position");
        const operation = operations.find((entry) => entry.ship_id === ship.id);
        const deposits = position.trip
          ? []
          : await this.deposits(position.location, ship, { mining, bareShare }, (itemId) =>
              room(ship.id, itemId),
            );
        const mined = deposits.find(
          (entry) =>
            entry.planetId === operation?.planet_id && entry.resourceId === operation.resource_id,
        );
        return {
          shipId: ship.id,
          name: ship.name,
          systemName: position.location.name,
          inTransit: position.trip !== null,
          operation: operation ? toView(operation, mined?.forecast ?? null) : null,
          deposits,
        };
      }),
    );
  }

  async start(input: {
    readonly playerId: string;
    readonly shipId: string;
    readonly planetId: string;
    readonly resourceId: string;
    readonly idempotencyKey: string;
  }): Promise<void> {
    const { playerId, shipId, planetId, resourceId, idempotencyKey } = input;
    await this.settle(playerId);
    const { ships } = await this.ships.overview(playerId);
    if (!ships.some((ship) => ship.id === shipId)) {
      throw new AppError("Ship not found", 404, "SHIP_NOT_FOUND");
    }
    // Provides positions and completes due trips before the ship is locked.
    await this.travel.overview(playerId);
    const now = this.now().toISOString();
    const { mining } = await effectiveLevels(this.sql, { type: "player", id: playerId });
    const bareShare = bareMiningShare((await personalLevels(this.sql, playerId)).mining);
    await this.sql.begin(async (tx) => {
      // Journeys lock the same row, so a ship can never travel and mine at once.
      const [player] = await tx<Array<{ state: { ships: ManagedShip[] } }>>`
        SELECT state FROM player_states WHERE player_id = ${playerId} FOR UPDATE`;
      const [previous] = await tx<OperationRow[]>`SELECT * FROM mining_operations
        WHERE idempotency_key = ${idempotencyKey}`;
      if (previous) {
        if (
          previous.player_id === playerId &&
          previous.ship_id === shipId &&
          previous.planet_id === planetId &&
          previous.resource_id === resourceId
        ) {
          return;
        }
        throw new AppError(
          "Idempotency key was already used for a different operation",
          409,
          "IDEMPOTENCY_CONFLICT",
        );
      }
      const ship = player?.state.ships.find((entry) => entry.id === shipId);
      if (!ship) throw new AppError("Ship not found", 404, "SHIP_NOT_FOUND");
      const [trip] = await tx`SELECT 1 FROM ship_trips
        WHERE ship_id = ${shipId} AND status IN ('running', 'paused')`;
      if (trip) throw new AppError("The ship is travelling", 409, "SHIP_IN_TRANSIT");
      const [running] = await tx`SELECT 1 FROM mining_operations
        WHERE ship_id = ${shipId} AND status = 'running'`;
      if (running) throw new AppError("The ship is already mining", 409, "SHIP_BUSY");
      const [position] = await tx<Array<{ location: SystemLocation }>>`
        SELECT location FROM ship_positions
        WHERE ship_id = ${shipId} AND player_id = ${playerId}`;
      const deposit = position
        ? this.generatedDeposits(position.location).find(
            (entry) => entry.planetId === planetId && entry.resource.id === resourceId,
          )
        : undefined;
      if (!deposit) {
        throw new AppError("The ship is not at this deposit", 409, "DEPOSIT_NOT_IN_REACH");
      }
      const bare = !hasModule(ship, deposit.resource.moduleId);
      if (bare && bareShare === 0) {
        throw new AppError("A suitable mining module is required", 409, "MODULE_REQUIRED");
      }
      await tx`INSERT INTO resource_deposits (planet_id, resource_id, available, updated_at)
        VALUES (${planetId}, ${resourceId}, ${deposit.capacity}, ${now})
        ON CONFLICT (planet_id, resource_id) DO NOTHING`;
      await tx`INSERT INTO mining_operations
        (id, idempotency_key, player_id, ship_id, planet_id, resource_id, units_per_hour,
         bare, capacity, regeneration_per_hour, started_at, settled_at)
        VALUES (${randomUUID()}::uuid, ${idempotencyKey}, ${playerId}, ${shipId}, ${planetId},
          ${resourceId}, ${richer(deposit.unitsPerHour, mining) * miningFactor(ship) * (bare ? bareShare : 1)},
          ${bare}, ${deposit.capacity},
          ${deposit.regenerationPerHour}, ${now}, ${now})`;
    });
  }

  /** Credits everything mined so far and ends the operation. Repeating the call is harmless. */
  async stop(playerId: string, shipId: string): Promise<void> {
    const [operation] = await this.sql<Array<{ id: string }>>`SELECT id FROM mining_operations
      WHERE player_id = ${playerId} AND ship_id = ${shipId} AND status = 'running'`;
    if (operation) await this.settleOperation(operation.id, true);
  }

  /** Credits the yield of running operations, for one player or for everyone. */
  async settle(playerId?: string): Promise<void> {
    const rows = await this.sql<Array<{ id: string }>>`SELECT id FROM mining_operations
      WHERE status = 'running'
        ${playerId === undefined ? this.sql`` : this.sql`AND player_id = ${playerId}`}
      ORDER BY settled_at, id`;
    await eachDue(
      this.sql,
      playerId === undefined ? "mining" : null,
      rows,
      ({ id }) => id,
      ({ id }) => this.settleOperation(id, false),
    );
  }

  private async settleOperation(id: string, stop: boolean): Promise<void> {
    const [owner] = await this.sql<Array<{ player_id: string; ship_id: string }>>`
      SELECT player_id, ship_id FROM mining_operations WHERE id = ${id}::uuid`;
    if (!owner) return;
    const { ships } = await this.ships.overview(owner.player_id);
    const ship = ships.find((entry) => entry.id === owner.ship_id);
    const hold = (await this.storage.list(owner.player_id, ships)).find(
      (entry) => entry.ownerType === "ship" && entry.ownerId === owner.ship_id,
    );
    await this.sql.begin(async (tx) => {
      const [operation] = await tx<OperationRow[]>`SELECT * FROM mining_operations
        WHERE id = ${id}::uuid AND status = 'running' FOR UPDATE`;
      if (!operation) return;
      const now = this.now();
      const resource = resourceOf(operation.resource_id);
      if (!ship || !hold || !(operation.bare || hasModule(ship, resource.moduleId))) {
        await this.finish(tx, id, "module_missing", now, ship?.name);
        return;
      }
      const elapsed = Math.max(0, now.getTime() - time(operation.settled_at));
      const produced = Math.floor((elapsed / 3_600_000) * operation.units_per_hour + 1e-6);
      let reason: MiningFinishReason | null = stop ? "stopped" : null;
      if (produced > 0) {
        const [deposit] = await tx<DepositRow[]>`SELECT * FROM resource_deposits
          WHERE planet_id = ${operation.planet_id} AND resource_id = ${operation.resource_id}
          FOR UPDATE`;
        if (!deposit) throw new Error("Deposit of a running operation is missing");
        const available = regenerated(
          deposit.available,
          {
            capacity: operation.capacity,
            regenerationPerHour: operation.regeneration_per_hour,
          },
          now.getTime() - time(deposit.updated_at),
        );
        const extractable = Math.min(produced, Math.floor(available));
        const mined = await this.inventory.addFitting(tx, {
          containerId: hold.id,
          actor: { type: "player", id: operation.player_id },
          itemId: resource.itemId,
          quantity: extractable,
          operationKey: `mining:${id}:${operation.mined_units}`,
          eventType: "items.mined",
          metadata: { operationId: id, planetId: operation.planet_id },
        });
        if (mined < extractable) reason = "cargo_full";
        else if (extractable < produced) reason = "depleted";
        await tx`UPDATE resource_deposits
          SET available = ${available - mined}, updated_at = ${now.toISOString()}
          WHERE planet_id = ${operation.planet_id} AND resource_id = ${operation.resource_id}`;
        // The remainder of a started unit carries over to the next settlement.
        const settledAt = new Date(
          time(operation.settled_at) + (produced / operation.units_per_hour) * 3_600_000,
        );
        await tx`UPDATE mining_operations
          SET mined_units = mined_units + ${mined}, settled_at = ${settledAt.toISOString()}
          WHERE id = ${id}::uuid`;
      }
      if (reason) await this.finish(tx, id, reason, now, ship.name);
    });
  }

  private async finish(
    tx: TransactionSql,
    id: string,
    reason: MiningFinishReason,
    now: Date,
    shipName = "",
  ): Promise<void> {
    const [row] = await tx<OperationRow[]>`UPDATE mining_operations
      SET status = 'finished', finish_reason = ${reason}, finished_at = ${now.toISOString()}
      WHERE id = ${id}::uuid RETURNING *`;
    // The player knows about operations they stopped themselves.
    if (!row || reason === "stopped") return;
    const [position] = await tx<Array<{ location: SystemLocation }>>`
      SELECT location FROM ship_positions WHERE ship_id = ${row.ship_id}`;
    if (!position) return;
    const payload = {
      shipName,
      systemId: position.location.systemId,
      systemName: position.location.name,
      sector: position.location.sector,
      resourceName: resourceOf(row.resource_id).name,
      minedUnits: Number(row.mined_units),
      reason,
    };
    await tx`INSERT INTO world_events
      (aggregate_type, aggregate_id, event_type, payload, idempotency_key, occurred_at)
      SELECT 'player', ${row.player_id}, 'mining.finished',
        ${JSON.stringify(payload)}::text::jsonb, ${"mining.finished:" + id}, ${now.toISOString()}
      -- Ships with a standing order only report when it ends or stops.
      WHERE NOT EXISTS (SELECT 1 FROM ship_orders
        WHERE ship_id = ${row.ship_id} AND status = 'running')
      ON CONFLICT (idempotency_key) DO NOTHING`;
  }

  private generatedDeposits(location: SystemLocation): Deposit[] {
    const sector = this.galaxy.previewSector(location.sector, location.generatorVersion);
    const system = sector.systems.find((entry) => entry.id === location.systemId);
    return system ? systemDeposits(system, sector.galacticRegion) : [];
  }

  private async deposits(
    location: SystemLocation,
    ship: ManagedShip,
    { mining, bareShare }: { readonly mining: number; readonly bareShare: number },
    room: (itemId: string) => number,
  ): Promise<DepositView[]> {
    const deposits = this.generatedDeposits(location);
    const planetIds = [...new Set(deposits.map((deposit) => deposit.planetId))];
    const used = await this.sql<DepositRow[]>`SELECT * FROM resource_deposits
      WHERE planet_id = ANY(${planetIds})`;
    const now = this.now().getTime();
    const market = deposits.length
      ? (await this.regions?.region(location.sector, false))?.region
      : undefined;
    return deposits.map((deposit) => {
      const row = used.find(
        (entry) =>
          entry.planet_id === deposit.planetId && entry.resource_id === deposit.resource.id,
      );
      const { itemId } = deposit.resource;
      const available = Math.floor(
        row ? regenerated(row.available, deposit, now - time(row.updated_at)) : deposit.capacity,
      );
      const moduleInstalled = hasModule(ship, deposit.resource.moduleId);
      const pace = moduleInstalled || bareShare === 0 ? 1 : bareShare;
      const unitsPerHour =
        Math.round(richer(deposit.unitsPerHour, mining) * miningFactor(ship) * pace * 10) / 10;
      const fitting = room(itemId);
      const units = Math.min(fitting, available);
      const good = goods[itemId];
      const target = good ? targetStock(itemId) : 0;
      const price =
        good && market
          ? marketPrice(good.price, (market.stocks[itemId] ?? target) + units, target)
          : null;
      return {
        planetId: deposit.planetId,
        planetType: deposit.planetType,
        orbitalIndex: deposit.orbitalIndex,
        moonIndex: deposit.moonIndex,
        resourceId: deposit.resource.id,
        resourceName: deposit.resource.name,
        available,
        capacity: deposit.capacity,
        unitsPerHour,
        requiredModule: deposit.resource.moduleId,
        moduleInstalled,
        bareShare,
        forecast: {
          units,
          seconds: Math.round((units / unitsPerHour) * 3_600),
          fillsHold: fitting <= available,
          revenueMinorUnits: price === null ? null : String(BigInt(price) * BigInt(units)),
        },
      };
    });
  }
}

function hasModule(ship: ManagedShip, moduleId: string): boolean {
  return Object.values(ship.modules).includes(moduleId);
}

/** Mining ships and strong reactors work faster. */
const miningFactor = (ship: ManagedShip): number =>
  energyFactor(ship) * (1 + (classStat(ship, "mining") + moduleStat(ship, "mining")) / 100);
