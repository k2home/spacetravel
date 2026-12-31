import { randomUUID } from "node:crypto";
import type { Sql, TransactionSql } from "postgres";
import { energyFactor } from "../combat/rules.js";
import { classStat } from "../ships/service.js";
import { richer } from "../crews/technology.js";
import { effectiveLevels } from "../research/network.js";
import { AppError } from "../errors.js";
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

function toView(row: OperationRow): MiningOperationView {
  return {
    id: row.id,
    planetId: row.planet_id,
    resourceName: resourceOf(row.resource_id).name,
    unitsPerHour: row.units_per_hour,
    minedUnits: Number(row.mined_units),
    status: row.status,
    finishReason: row.finish_reason,
    startedAt: new Date(row.started_at).toISOString(),
  };
}

/** Automatic mining. Yield follows from persisted timestamps, so it continues while offline. */
export class MiningService {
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
    const operations = await this.sql<OperationRow[]>`SELECT DISTINCT ON (ship_id) *
      FROM mining_operations WHERE player_id = ${playerId}
      ORDER BY ship_id, (status = 'running') DESC, started_at DESC`;
    return Promise.all(
      ships.map(async (ship) => {
        const position = located.ships.find((entry) => entry.shipId === ship.id);
        if (!position) throw new Error("Ship has no position");
        const operation = operations.find((entry) => entry.ship_id === ship.id);
        return {
          shipId: ship.id,
          name: ship.name,
          systemName: position.location.name,
          inTransit: position.trip !== null,
          operation: operation ? toView(operation) : null,
          deposits: position.trip ? [] : await this.deposits(position.location, ship, mining),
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
      if (!hasModule(ship, deposit.resource.moduleId)) {
        throw new AppError("A suitable mining module is required", 409, "MODULE_REQUIRED");
      }
      await tx`INSERT INTO resource_deposits (planet_id, resource_id, available, updated_at)
        VALUES (${planetId}, ${resourceId}, ${deposit.capacity}, ${now})
        ON CONFLICT (planet_id, resource_id) DO NOTHING`;
      await tx`INSERT INTO mining_operations
        (id, idempotency_key, player_id, ship_id, planet_id, resource_id, units_per_hour,
         capacity, regeneration_per_hour, started_at, settled_at)
        VALUES (${randomUUID()}::uuid, ${idempotencyKey}, ${playerId}, ${shipId}, ${planetId},
          ${resourceId}, ${richer(deposit.unitsPerHour, mining) * miningFactor(ship)}, ${deposit.capacity},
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
      if (!ship || !hold || !hasModule(ship, resource.moduleId)) {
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
    level: number,
  ): Promise<DepositView[]> {
    const deposits = this.generatedDeposits(location);
    const planetIds = [...new Set(deposits.map((deposit) => deposit.planetId))];
    const used = await this.sql<DepositRow[]>`SELECT * FROM resource_deposits
      WHERE planet_id = ANY(${planetIds})`;
    const now = this.now().getTime();
    return deposits.map((deposit) => {
      const row = used.find(
        (entry) =>
          entry.planet_id === deposit.planetId && entry.resource_id === deposit.resource.id,
      );
      return {
        planetId: deposit.planetId,
        planetType: deposit.planetType,
        orbitalIndex: deposit.orbitalIndex,
        moonIndex: deposit.moonIndex,
        resourceId: deposit.resource.id,
        resourceName: deposit.resource.name,
        available: Math.floor(
          row ? regenerated(row.available, deposit, now - time(row.updated_at)) : deposit.capacity,
        ),
        capacity: deposit.capacity,
        unitsPerHour:
          Math.round(richer(deposit.unitsPerHour, level) * miningFactor(ship) * 10) / 10,
        requiredModule: deposit.resource.moduleId,
        moduleInstalled: hasModule(ship, deposit.resource.moduleId),
      };
    });
  }
}

function hasModule(ship: ManagedShip, moduleId: string): boolean {
  return Object.values(ship.modules).includes(moduleId);
}

/** Mining ships and strong reactors work faster. */
const miningFactor = (ship: ManagedShip): number =>
  energyFactor(ship) * (1 + classStat(ship, "mining") / 100);
