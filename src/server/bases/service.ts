import { randomUUID } from "node:crypto";
import type { Sql, TransactionSql } from "postgres";
import type { MoneyService } from "../economy/service.js";
import { AppError } from "../errors.js";
import type { InventoryService, InventoryStackView } from "../inventory/service.js";
import { storageConfig, usedCargoUnits, type PlayerStorageService } from "../inventory/storage.js";
import { tradeConfig, type TradeService } from "../market/trade.js";
import { toLocation, type SystemLocation, type TravelService } from "../navigation/travel.js";
import type { PersonalShipService } from "../ships/service.js";
import type { StarSystem } from "../world/generator.js";
import type { GalaxyWorldService } from "../world/service.js";
import { generatePlanetSurface, type PlanetType } from "../world/surface.js";
import {
  baseConfig,
  baseCosts,
  moduleCosts,
  produce,
  type BaseModuleKind,
  type BaseSiteKind,
  type BuildCost,
} from "./rules.js";

interface ClaimRow {
  planet_id: string;
  owner_type: "player" | "crew";
  owner_id: string;
  system_id: string;
  location: SystemLocation;
  planet_type: PlanetType;
  orbital_index: number;
  status: "reserved" | "owned";
  attempt_id: string;
  ship_id: string;
  fee: string;
  started_at: Date | string;
  completes_at: Date | string;
}
interface BaseRow {
  id: string;
  planet_id: string;
  site: string;
  site_kind: BaseSiteKind;
  name: string;
  operating: boolean;
  settled_at: Date | string;
}
interface ModuleRow {
  id: string;
  base_id: string;
  kind: BaseModuleKind;
  finishes_at: Date | string;
  completed: boolean;
}

export interface CostView {
  readonly creditsMinorUnits: string;
  readonly seconds: number;
  readonly materials: ReadonlyArray<{ itemId: string; name: string; quantity: number }>;
}
export interface SiteView {
  readonly id: string;
  readonly kind: BaseSiteKind;
}
export interface BaseView {
  readonly id: string;
  readonly name: string;
  readonly kind: BaseSiteKind;
  readonly operating: boolean;
  readonly containerId: string;
  readonly capacityUnits: number;
  readonly usedUnits: number;
  readonly stacks: readonly InventoryStackView[];
  readonly modules: ReadonlyArray<{
    readonly id: string;
    readonly kind: BaseModuleKind;
    readonly completed: boolean;
    readonly finishesAt: string;
  }>;
  readonly production: {
    readonly itemName: string;
    readonly unitsPerHour: number;
    readonly hourlyCostMinorUnits: string;
  } | null;
}
export interface OwnPlanetView {
  readonly planetId: string;
  readonly systemId: string;
  readonly systemName: string;
  readonly sector: SystemLocation["sector"];
  readonly orbitalIndex: number;
  readonly type: PlanetType;
  readonly status: ClaimRow["status"];
  readonly completesAt: string;
  readonly freeSites: readonly SiteView[];
  readonly bases: readonly BaseView[];
}

export interface GoodsInput {
  /** Chosen by the client. A repetition with the same id moves nothing twice. */
  readonly id: string;
  readonly baseId: string;
  /** Own inventory or hold of an own ship in the system. */
  readonly containerId: string;
  readonly stackId: string;
  readonly quantity: number;
}

/**
 * Claims planets and runs bases on them. Everything follows stored times, so construction and
 * production continue while nobody is online.
 */
export class BaseService {
  constructor(
    private readonly sql: Sql,
    private readonly galaxy: GalaxyWorldService,
    private readonly ships: PersonalShipService,
    private readonly travel: TravelService,
    private readonly storage: PlayerStorageService,
    private readonly inventory: InventoryService,
    private readonly trade: TradeService,
    private readonly money: MoneyService,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async overview(playerId: string) {
    await this.settle(playerId);
    const market = await this.trade.overview(playerId);
    const names = await this.itemNames();
    const travelling = (await this.travel.overview(playerId)).ships;
    const claims = await this.sql<ClaimRow[]>`SELECT *, fee_minor_units::text AS fee
      FROM planet_claims WHERE owner_type = 'player' AND owner_id = ${playerId}
      ORDER BY status DESC, started_at, planet_id`;
    const planets: OwnPlanetView[] = [];
    for (const claim of claims) planets.push(await this.planetView(claim, names));

    const docked = travelling.filter((ship) => !ship.trip);
    const systems = new Map(docked.map((ship) => [ship.location.systemId, ship.location]));
    const nearby = [];
    for (const location of systems.values()) {
      const system = this.galaxy.getSystem(location.sector, location.systemId);
      if (!(await this.galaxy.isCharted(system))) {
        nearby.push({ systemName: location.name, charted: false, ships: [], planets: [] });
        continue;
      }
      const taken = await this.sql<
        Array<{ planet_id: string; status: ClaimRow["status"]; owner_name: string | null }>
      >`SELECT claim.planet_id, claim.status,
          coalesce(account.player_name, crew.name) AS owner_name
        FROM planet_claims claim
        LEFT JOIN accounts account ON claim.owner_type = 'player' AND account.id::text = claim.owner_id
        LEFT JOIN crews crew ON claim.owner_type = 'crew' AND crew.id::text = claim.owner_id
        WHERE claim.system_id = ${location.systemId}`;
      nearby.push({
        systemName: location.name,
        charted: true,
        ships: docked
          .filter((ship) => ship.location.systemId === location.systemId)
          .map((ship) => ({
            id: ship.shipId,
            name: ship.name,
            beacons: (
              market.containers.find((entry) => entry.ownerId === ship.shipId)?.stacks ?? []
            )
              .filter((stack) => stack.itemId === baseConfig.beaconItemId)
              .reduce((sum, stack) => sum + stack.quantity, 0),
          })),
        planets: system.planets.map((planet) => {
          const claim = taken.find((entry) => entry.planet_id === planet.id);
          return {
            planetId: planet.id,
            orbitalIndex: planet.orbitalIndex,
            type: planet.type,
            feeMinorUnits: minorUnits(baseConfig.planets[planet.type].claimCredits),
            sites: sitesOf(planet.id, planet.type).length,
            claim: claim ? { status: claim.status, ownerName: claim.owner_name } : null,
          };
        }),
      });
    }
    const cost = (value: BuildCost): CostView => ({
      creditsMinorUnits: minorUnits(value.credits),
      seconds: value.seconds,
      materials: Object.entries(value.materials).map(([itemId, quantity]) => ({
        itemId,
        name: names.get(itemId) ?? itemId,
        quantity,
      })),
    });
    return {
      serverTime: this.now().toISOString(),
      currency: tradeConfig.currency,
      balanceMinorUnits: market.balanceMinorUnits,
      claimSeconds: baseConfig.claimSeconds,
      maxModules: baseConfig.maxModules,
      costs: {
        surface: cost(baseCosts.surface),
        orbital: cost(baseCosts.orbital),
        storage: cost(moduleCosts.storage),
        extractor: cost(moduleCosts.extractor),
      },
      planets,
      nearby,
      /** Storages that can exchange goods with a base in the same system. */
      containers: market.containers.map((container) => {
        const carrier = carrierOf(container, market.containers);
        const ship = docked.find((entry) => entry.shipId === carrier);
        return {
          id: container.id,
          shipId: container.ownerType === "ship" ? container.ownerId : null,
          name: container.name,
          systemId: ship?.location.systemId ?? null,
          stacks: container.stacks,
        };
      }),
    };
  }

  /** Reserves a planet. It becomes property if the ship stays until the end. */
  async claim(playerId: string, shipId: string, planetId: string): Promise<void> {
    await this.settle(playerId);
    const { location, system } = await this.shipSystem(playerId, shipId);
    const planet = system.planets.find((entry) => entry.id === planetId);
    if (!planet) throw new AppError("Your ship must be in this system", 409, "SHIP_NOT_PRESENT");
    if (!(await this.galaxy.isCharted(system))) {
      throw new AppError("This system has to be scanned first", 409, "SYSTEM_UNCHARTED");
    }
    const holdId = await this.hold(playerId, shipId);
    await this.sql.begin(async (tx) => {
      await this.lockShip(tx, playerId, system.id, shipId);
      const attemptId = randomUUID();
      const startedAt = this.now();
      const fee = minorUnits(baseConfig.planets[planet.type].claimCredits);
      const reserved = await tx`INSERT INTO planet_claims
        (planet_id, owner_type, owner_id, system_id, location, planet_type, orbital_index, status,
         attempt_id, ship_id, fee_minor_units, started_at, completes_at)
        VALUES (${planet.id}, 'player', ${playerId}, ${system.id},
          ${JSON.stringify(location)}::text::jsonb, ${planet.type}, ${planet.orbitalIndex},
          'reserved', ${attemptId}::uuid, ${shipId}, ${fee}, ${startedAt.toISOString()},
          ${later(startedAt, baseConfig.claimSeconds)})
        ON CONFLICT DO NOTHING RETURNING planet_id`;
      if (reserved.length === 0) {
        const [existing] = await tx<ClaimRow[]>`SELECT * FROM planet_claims
          WHERE planet_id = ${planet.id}`;
        // A repeated request changes nothing.
        if (existing?.owner_type === "player" && existing.owner_id === playerId) return;
        if (existing) throw new AppError("This planet is already taken", 409, "PLANET_TAKEN");
        throw new AppError("Only one claim at a time is possible", 409, "CLAIM_LIMIT");
      }
      const beacon = await this.inventory.take(tx, {
        containerId: holdId,
        actor: { type: "player", id: playerId },
        itemId: baseConfig.beaconItemId,
        quantity: 1,
        operationKey: `claim:${attemptId}:beacon`,
        eventType: "items.consumed",
        metadata: { planetId: planet.id },
      });
      if (!beacon) {
        throw new AppError("The ship needs a claim beacon in its hold", 409, "INSUFFICIENT_ITEMS");
      }
      await this.trade.charge(tx, playerId, fee, `claim:${attemptId}:fee`);
    });
  }

  /** Building starts at once, the materials come from the hold of a ship in the system. */
  async build(
    playerId: string,
    input: {
      readonly shipId: string;
      readonly planetId: string;
      readonly site: string;
      readonly name: string;
    },
  ): Promise<void> {
    const name = baseName(input.name);
    await this.settle(playerId);
    const holdId = await this.hold(playerId, input.shipId);
    await this.sql.begin(async (tx) => {
      await this.lockPlayer(tx, playerId);
      const claim = await this.ownPlanet(tx, playerId, input.planetId);
      const site = sitesOf(claim.planet_id, claim.planet_type).find(
        (entry) => entry.id === input.site,
      );
      if (!site) throw new AppError("Building site not found", 404, "SITE_NOT_FOUND");
      const [taken] = await tx`SELECT 1 FROM bases
        WHERE planet_id = ${claim.planet_id} AND site = ${site.id}`;
      if (taken) return;
      await this.assertPresent(tx, playerId, claim.system_id, input.shipId);
      const id = randomUUID();
      const startedAt = this.now();
      const cost = baseCosts[site.kind];
      await tx`INSERT INTO bases (id, planet_id, site, site_kind, name, settled_at, created_at)
        VALUES (${id}::uuid, ${claim.planet_id}, ${site.id}, ${site.kind}, ${name},
          ${later(startedAt, cost.seconds)}, ${startedAt.toISOString()})`;
      await tx`INSERT INTO inventory_containers
        (id, owner_type, owner_id, capacity_weight_grams, capacity_volume_cm3)
        VALUES (${randomUUID()}::uuid, 'base', ${id}, 0, 0)`;
      await this.construct(tx, playerId, holdId, id, id, "core", cost, startedAt);
    });
  }

  async extend(
    playerId: string,
    input: {
      /** Chosen by the client and kept for a repetition. */
      readonly id: string;
      readonly shipId: string;
      readonly baseId: string;
      readonly kind: string;
    },
  ): Promise<void> {
    if (input.kind !== "storage" && input.kind !== "extractor") {
      throw new AppError("Unknown module", 400, "VALIDATION_FAILED");
    }
    const kind = input.kind;
    await this.settle(playerId);
    const holdId = await this.hold(playerId, input.shipId);
    await this.sql.begin(async (tx) => {
      await this.lockPlayer(tx, playerId);
      const { claim } = await this.ownBase(tx, playerId, input.baseId);
      const modules = await tx<ModuleRow[]>`SELECT * FROM base_modules
        WHERE base_id = ${input.baseId}::uuid`;
      const [known] = await tx<ModuleRow[]>`SELECT * FROM base_modules
        WHERE id = ${input.id}::uuid`;
      if (known?.base_id === input.baseId && known.kind === kind) return;
      if (known) throw new AppError("This id is already in use", 409, "IDEMPOTENCY_CONFLICT");
      if (modules.some((module) => !module.completed)) {
        throw new AppError("Another construction is still running", 409, "BASE_BUSY");
      }
      if (modules.filter((module) => module.kind !== "core").length >= baseConfig.maxModules) {
        throw new AppError("The base has no room for more modules", 409, "MODULE_LIMIT");
      }
      await this.assertPresent(tx, playerId, claim.system_id, input.shipId);
      const cost = moduleCosts[kind];
      await this.construct(tx, playerId, holdId, input.baseId, input.id, kind, cost, this.now());
    });
  }

  /** A resting base neither produces nor costs anything. */
  async setOperating(playerId: string, baseId: string, operating: boolean): Promise<void> {
    await this.settle(playerId);
    await this.sql.begin(async (tx) => {
      const { base } = await this.ownBase(tx, playerId, baseId);
      if (base.operating === operating) return;
      const now = this.now();
      // The first hour starts now. Time without operation is not made up for.
      const from = Math.max(now.getTime(), new Date(base.settled_at).getTime());
      await tx`UPDATE bases SET operating = ${operating},
        settled_at = ${new Date(from).toISOString()} WHERE id = ${baseId}::uuid`;
    });
  }

  async rename(playerId: string, baseId: string, nameInput: string): Promise<void> {
    const name = baseName(nameInput);
    await this.sql.begin(async (tx) => {
      await this.ownBase(tx, playerId, baseId);
      await tx`UPDATE bases SET name = ${name} WHERE id = ${baseId}::uuid`;
    });
  }

  async store(playerId: string, input: GoodsInput): Promise<void> {
    await this.move(playerId, input, "in");
  }

  async take(playerId: string, input: GoodsInput): Promise<void> {
    await this.move(playerId, input, "out");
  }

  /** Completes claims and constructions and books production. Safe to run in several processes. */
  async settle(playerId?: string): Promise<void> {
    await this.travel.settleArrivals(playerId);
    const now = this.now();
    const mine =
      playerId === undefined
        ? this.sql``
        : this.sql`AND claim.owner_type = 'player' AND claim.owner_id = ${playerId}`;
    const claims = await this.sql<Array<{ planet_id: string }>>`SELECT planet_id
      FROM planet_claims claim WHERE status = 'reserved' AND completes_at <= ${now.toISOString()}
      ${mine} ORDER BY completes_at, planet_id`;
    for (const { planet_id } of claims) await this.completeClaim(planet_id);
    const bases = await this.sql<Array<{ id: string }>>`SELECT base.id FROM bases base
      JOIN planet_claims claim ON claim.planet_id = base.planet_id
      WHERE (EXISTS (SELECT 1 FROM base_modules module WHERE module.base_id = base.id
          AND NOT module.completed AND module.finishes_at <= ${now.toISOString()})
        OR (base.operating
          AND base.settled_at <= ${new Date(now.getTime() - 3_600_000).toISOString()}
          AND EXISTS (SELECT 1 FROM base_modules module
            WHERE module.base_id = base.id AND module.kind = 'extractor')))
      ${mine} ORDER BY base.id`;
    for (const { id } of bases) await this.settleBase(id);
  }

  private async completeClaim(planetId: string): Promise<void> {
    const [owner] = await this.sql<Array<{ owner_id: string }>>`SELECT owner_id
      FROM planet_claims WHERE planet_id = ${planetId}`;
    if (!owner) return;
    await this.sql.begin(async (tx) => {
      // A departure locks the same row.
      await this.lockPlayer(tx, owner.owner_id);
      const [claim] = await tx<ClaimRow[]>`SELECT *, fee_minor_units::text AS fee
        FROM planet_claims WHERE planet_id = ${planetId} AND status = 'reserved'
          AND owner_id = ${owner.owner_id} AND completes_at <= ${this.now().toISOString()}
        FOR UPDATE`;
      if (!claim) return;
      const [stayed] = await tx`SELECT 1 FROM ship_positions position
        JOIN player_states player ON player.player_id::text = position.player_id
        WHERE position.ship_id = ${claim.ship_id} AND position.player_id = ${claim.owner_id}
          AND EXISTS (SELECT 1 FROM jsonb_array_elements(player.state->'ships') AS ship
            WHERE ship->>'id' = position.ship_id)
          AND NOT EXISTS (SELECT 1 FROM ship_trips trip WHERE trip.ship_id = position.ship_id
            AND trip.started_at >= ${iso(claim.started_at)}
            AND trip.started_at < ${iso(claim.completes_at)})`;
      if (stayed) {
        await tx`UPDATE planet_claims SET status = 'owned' WHERE planet_id = ${planetId}`;
      } else {
        await tx`DELETE FROM planet_claims WHERE planet_id = ${planetId}`;
        // The beacon is lost, the fee is not.
        const key = `claim:${claim.attempt_id}:refund`;
        await this.trade.payReward(tx, claim.owner_id, claim.fee, key);
      }
      await this.notify(
        tx,
        claim,
        stayed ? "claim.completed" : "claim.failed",
        claim.attempt_id,
        this.now(),
      );
    });
  }

  private async settleBase(id: string): Promise<void> {
    await this.sql.begin(async (tx) => {
      const [base] = await tx<BaseRow[]>`SELECT * FROM bases WHERE id = ${id}::uuid FOR UPDATE`;
      if (!base) return;
      const [claim] = await tx<ClaimRow[]>`SELECT * FROM planet_claims
        WHERE planet_id = ${base.planet_id}`;
      const now = this.now();
      const finished = await tx<ModuleRow[]>`UPDATE base_modules SET completed = true
        WHERE base_id = ${id}::uuid AND NOT completed AND finishes_at <= ${now.toISOString()}
        RETURNING *`;
      const modules = await tx<ModuleRow[]>`SELECT * FROM base_modules
        WHERE base_id = ${id}::uuid AND completed`;
      if (finished.length) {
        const units = capacityUnits(modules);
        await tx`UPDATE inventory_containers SET revision = revision + 1, updated_at = now(),
            capacity_weight_grams = ${String(units * storageConfig.cargoUnitWeightGrams)},
            capacity_volume_cm3 = ${String(units * storageConfig.cargoUnitVolumeCm3)}
          WHERE owner_type = 'base' AND owner_id = ${id}`;
      }
      for (const module of finished) {
        await this.notify(
          tx,
          claim!,
          "construction.finished",
          module.id,
          new Date(module.finishes_at),
          { baseName: base.name, module: module.kind },
        );
      }
      const extractors = modules.filter((module) => module.kind === "extractor");
      if (base.operating && extractors.length) {
        await this.bookProduction(tx, base, claim!, extractors, now);
      }
    });
  }

  private async bookProduction(
    tx: TransactionSql,
    base: BaseRow,
    claim: ClaimRow,
    extractors: readonly ModuleRow[],
    now: Date,
  ): Promise<void> {
    const container = await this.container(tx, base.id);
    await tx`SELECT 1 FROM inventory_containers WHERE id = ${container}::uuid FOR UPDATE`;
    const accounts = await tx<Array<{ id: string; owner_type: string; balance: string }>>`
      SELECT id, owner_type, balance_minor_units::text AS balance FROM currency_accounts
      WHERE currency_code = ${tradeConfig.currency.code}
        AND ((owner_type = 'treasury' AND owner_id = ${tradeConfig.treasuryId})
          OR (owner_type = ${claim.owner_type} AND owner_id = ${claim.owner_id}))
      ORDER BY id FOR UPDATE`;
    const treasury = accounts.find((account) => account.owner_type === "treasury");
    const wallet = accounts.find((account) => account.owner_type === claim.owner_type);
    if (!treasury || !wallet) throw new Error("Money accounts are missing");
    const { resource, unitsPerHour } = baseConfig.planets[claim.planet_type];
    const from = new Date(base.settled_at);
    const result = produce({
      fromMs: from.getTime(),
      toMs: now.getTime(),
      extractorsReadyMs: extractors.map((module) => new Date(module.finishes_at).getTime()),
      unitsPerHour,
      hourlyCost: BigInt(minorUnits(baseConfig.extractorHourlyCredits)),
      balance: BigInt(wallet.balance),
    });
    if (result.settledMs === from.getTime()) return;
    await tx`UPDATE bases SET settled_at = ${new Date(result.settledMs).toISOString()}
      WHERE id = ${base.id}::uuid`;
    if (result.units === 0) return;
    const key = `base:${base.id}:${from.getTime()}`;
    const stored = await this.inventory.addFitting(tx, {
      containerId: container,
      actor: owner(claim),
      itemId: resource,
      quantity: result.units,
      operationKey: key + ":goods",
      eventType: "base.produced",
      metadata: { baseId: base.id },
      authorizedAs: { type: "base", id: base.id },
    });
    if (stored === 0) return;
    // A full storage stops the extractors, so only what was produced has a price.
    const units = BigInt(result.units);
    const cost = (result.cost * BigInt(stored) + units - 1n) / units;
    await this.money.transferWithin(
      tx,
      wallet.id,
      treasury.id,
      owner(claim),
      cost.toString(),
      key + ":cost",
    );
  }

  private async construct(
    tx: TransactionSql,
    playerId: string,
    holdId: string,
    baseId: string,
    moduleId: string,
    kind: BaseModuleKind,
    cost: BuildCost,
    startedAt: Date,
  ): Promise<void> {
    await tx`INSERT INTO base_modules (id, base_id, kind, started_at, finishes_at)
      VALUES (${moduleId}::uuid, ${baseId}::uuid, ${kind}, ${startedAt.toISOString()},
        ${later(startedAt, cost.seconds)})`;
    for (const [itemId, quantity] of Object.entries(cost.materials)) {
      const taken = await this.inventory.take(tx, {
        containerId: holdId,
        actor: { type: "player", id: playerId },
        itemId,
        quantity,
        operationKey: `construction:${moduleId}:${itemId}`,
        eventType: "items.consumed",
        metadata: { baseId, kind },
      });
      if (!taken) {
        throw new AppError("The ship's hold lacks materials", 409, "INSUFFICIENT_ITEMS");
      }
    }
    await this.trade.charge(
      tx,
      playerId,
      minorUnits(cost.credits),
      `construction:${moduleId}:cost`,
    );
  }

  private async move(playerId: string, input: GoodsInput, direction: "in" | "out"): Promise<void> {
    await this.settle(playerId);
    const containers = await this.storage.list(
      playerId,
      (await this.ships.overview(playerId)).ships,
    );
    const container = containers.find((entry) => entry.id === input.containerId);
    if (!container) throw new AppError("Inventory not found", 404, "INVENTORY_NOT_FOUND");
    await this.sql.begin(async (tx) => {
      await this.lockPlayer(tx, playerId);
      const { claim } = await this.ownBase(tx, playerId, input.baseId);
      await this.assertPresent(tx, playerId, claim.system_id, carrierOf(container, containers));
      const baseContainer = await this.container(tx, input.baseId);
      const player = { type: "player", id: playerId } as const;
      const base = { type: "base", id: input.baseId } as const;
      await this.inventory.transferWithin(tx, {
        sourceId: direction === "in" ? container.id : baseContainer,
        targetId: direction === "in" ? baseContainer : container.id,
        actor: player,
        sourceActor: direction === "in" ? player : base,
        targetActor: direction === "in" ? base : player,
        stackId: input.stackId,
        quantity: input.quantity,
        idempotencyKey: `base-goods:${playerId}:${input.id}`,
      });
    });
  }

  private async planetView(
    claim: ClaimRow,
    names: ReadonlyMap<string, string>,
  ): Promise<OwnPlanetView> {
    const rows = await this.sql<BaseRow[]>`SELECT * FROM bases
      WHERE planet_id = ${claim.planet_id} ORDER BY created_at, id`;
    const modules = await this.sql<ModuleRow[]>`SELECT * FROM base_modules
      WHERE base_id = ANY(${rows.map((row) => row.id)}::uuid[]) ORDER BY started_at, id`;
    const bases: BaseView[] = [];
    for (const row of rows) {
      const own = modules.filter((module) => module.base_id === row.id);
      const stock = await this.sql.begin(async (tx) =>
        this.inventory.getWithin(tx, await this.container(tx, row.id), {
          type: "base",
          id: row.id,
        }),
      );
      const extractors = own.filter((module) => module.kind === "extractor" && module.completed);
      const { resource, unitsPerHour } = baseConfig.planets[claim.planet_type];
      bases.push({
        id: row.id,
        name: row.name,
        kind: row.site_kind,
        operating: row.operating,
        containerId: stock.id,
        capacityUnits: Math.round(stock.capacityWeightGrams / storageConfig.cargoUnitWeightGrams),
        usedUnits: usedCargoUnits(stock),
        stacks: stock.stacks,
        modules: own.map((module) => ({
          id: module.id,
          kind: module.kind,
          completed: module.completed,
          finishesAt: iso(module.finishes_at),
        })),
        production: extractors.length
          ? {
              itemName: names.get(resource) ?? resource,
              unitsPerHour: extractors.length * unitsPerHour,
              hourlyCostMinorUnits: minorUnits(
                extractors.length * baseConfig.extractorHourlyCredits,
              ),
            }
          : null,
      });
    }
    return {
      planetId: claim.planet_id,
      systemId: claim.system_id,
      systemName: claim.location.name,
      sector: claim.location.sector,
      orbitalIndex: claim.orbital_index,
      type: claim.planet_type,
      status: claim.status,
      completesAt: iso(claim.completes_at),
      freeSites:
        claim.status === "owned"
          ? sitesOf(claim.planet_id, claim.planet_type).filter(
              (site) => !rows.some((row) => row.site === site.id),
            )
          : [],
      bases,
    };
  }

  private async ownPlanet(
    tx: TransactionSql,
    playerId: string,
    planetId: string,
  ): Promise<ClaimRow> {
    const [claim] = await tx<ClaimRow[]>`SELECT * FROM planet_claims
      WHERE planet_id = ${planetId} AND owner_type = 'player' AND owner_id = ${playerId}
        AND status = 'owned' FOR UPDATE`;
    if (!claim) throw new AppError("This planet is not yours", 404, "PLANET_NOT_FOUND");
    return claim;
  }

  private async ownBase(tx: TransactionSql, playerId: string, baseId: string) {
    const [base] = await tx<BaseRow[]>`SELECT base.* FROM bases base
      JOIN planet_claims claim ON claim.planet_id = base.planet_id
      WHERE base.id = ${baseId}::uuid AND claim.owner_type = 'player'
        AND claim.owner_id = ${playerId} FOR UPDATE OF base`;
    if (!base) throw new AppError("Base not found", 404, "BASE_NOT_FOUND");
    const [claim] = await tx<ClaimRow[]>`SELECT * FROM planet_claims
      WHERE planet_id = ${base.planet_id}`;
    return { base, claim: claim! };
  }

  private async lockPlayer(tx: TransactionSql, playerId: string): Promise<void> {
    await tx`SELECT 1 FROM player_states WHERE player_id = ${playerId}::uuid FOR UPDATE`;
  }

  private async lockShip(tx: TransactionSql, playerId: string, systemId: string, shipId: string) {
    await this.lockPlayer(tx, playerId);
    await this.assertPresent(tx, playerId, systemId, shipId);
  }

  private async assertPresent(
    tx: TransactionSql,
    playerId: string,
    systemId: string,
    shipId: string,
  ): Promise<void> {
    if (!(await this.travel.shipsInSystem(tx, playerId, systemId)).includes(shipId)) {
      throw new AppError("Your ship must be in this system", 409, "SHIP_NOT_PRESENT");
    }
  }

  private async shipSystem(
    playerId: string,
    shipId: string,
  ): Promise<{ location: SystemLocation; system: StarSystem }> {
    const { ships } = await this.travel.overview(playerId);
    const ship = ships.find((entry) => entry.shipId === shipId);
    if (!ship) throw new AppError("Ship not found", 404, "SHIP_NOT_FOUND");
    if (ship.trip) throw new AppError("Your ship must be in this system", 409, "SHIP_NOT_PRESENT");
    const system = this.galaxy.getSystem(ship.location.sector, ship.location.systemId);
    return { location: toLocation(ship.location.sector, system), system };
  }

  /** Also opens the wallet, because it reads the market overview. */
  private async hold(playerId: string, shipId: string): Promise<string> {
    const { containers } = await this.trade.overview(playerId);
    const hold = containers.find((entry) => entry.ownerType === "ship" && entry.ownerId === shipId);
    if (!hold) throw new AppError("Ship not found", 404, "SHIP_NOT_FOUND");
    return hold.id;
  }

  private async container(tx: TransactionSql, baseId: string): Promise<string> {
    const [container] = await tx<Array<{ id: string }>>`SELECT id FROM inventory_containers
      WHERE owner_type = 'base' AND owner_id = ${baseId}`;
    if (!container) throw new Error("The base has no storage");
    return container.id;
  }

  private async itemNames(): Promise<ReadonlyMap<string, string>> {
    const rows = await this.sql<Array<{ item_id: string; display_name: string }>>`
      SELECT DISTINCT ON (item_id) item_id, display_name FROM item_definitions
      ORDER BY item_id, version DESC`;
    return new Map(rows.map((row) => [row.item_id, row.display_name]));
  }

  private async notify(
    tx: TransactionSql,
    claim: ClaimRow,
    type: "claim.completed" | "claim.failed" | "construction.finished",
    key: string,
    at: Date,
    details: Record<string, string> = {},
  ): Promise<void> {
    if (claim.owner_type !== "player") return;
    const payload = {
      systemId: claim.system_id,
      systemName: claim.location.name,
      sector: claim.location.sector,
      orbit: claim.orbital_index + 1,
      ...details,
    };
    await tx`INSERT INTO world_events
      (aggregate_type, aggregate_id, event_type, payload, idempotency_key, occurred_at)
      VALUES ('player', ${claim.owner_id}, ${type}, ${JSON.stringify(payload)}::text::jsonb,
        ${type + ":" + key}, ${at.toISOString()})
      ON CONFLICT (idempotency_key) DO NOTHING`;
  }
}

/** Landing zones on the surface and places in orbit. A gas giant only has the latter. */
export function sitesOf(planetId: string, type: PlanetType): SiteView[] {
  return [
    ...generatePlanetSurface(planetId, type).landingZones.map((zone) => ({
      id: zone.id,
      kind: "surface" as const,
    })),
    ...Array.from({ length: baseConfig.orbitalSites }, (_, index) => ({
      id: "orbit-" + (index + 1),
      kind: "orbital" as const,
    })),
  ];
}

function capacityUnits(completed: readonly ModuleRow[]): number {
  if (!completed.some((module) => module.kind === "core")) return 0;
  const storages = completed.filter((module) => module.kind === "storage").length;
  return baseConfig.coreStorageUnits + storages * baseConfig.storageModuleUnits;
}

/** The personal inventory is carried aboard the player's first ship. */
function carrierOf(
  container: { readonly ownerType: string; readonly ownerId: string },
  containers: ReadonlyArray<{ readonly ownerType: string; readonly ownerId: string }>,
): string {
  if (container.ownerType === "ship") return container.ownerId;
  return containers.find((entry) => entry.ownerType === "ship")?.ownerId ?? "";
}

function baseName(value: string): string {
  const name = value.trim().replace(/\s+/g, " ");
  if (name.length < 1 || name.length > 40) {
    throw new AppError("Invalid name", 400, "VALIDATION_FAILED");
  }
  return name;
}

const owner = (claim: ClaimRow) => ({ type: claim.owner_type, id: claim.owner_id });
const iso = (value: Date | string) => new Date(value).toISOString();
const later = (from: Date, seconds: number) =>
  new Date(from.getTime() + seconds * 1_000).toISOString();
const minorUnits = (credits: number) =>
  (BigInt(credits) * 10n ** BigInt(tradeConfig.currency.fractionDigits)).toString();
