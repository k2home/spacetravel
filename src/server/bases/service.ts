import { baseMilestones, effectiveLevels } from "../research/network.js";
import { randomUUID } from "node:crypto";
import type { Sql, TransactionSql } from "postgres";
import { craftingConfig, recipes } from "../crafting/recipes.js";
import type { CrewRight, CrewService } from "../crews/service.js";
import { developmentConfig, quicker, richer, staffAt, staffFactor } from "../crews/technology.js";
import type { MoneyService } from "../economy/service.js";
import type { FactionService } from "../factions/service.js";
import { dangerOf } from "../combat/rules.js";
import { AppError } from "../errors.js";
import type { InventoryService, InventoryStackView } from "../inventory/service.js";
import { storageConfig, usedCargoUnits, type PlayerStorageService } from "../inventory/storage.js";
import { tradeConfig, type TradeService } from "../market/trade.js";
import { toLocation, type SystemLocation, type TravelService } from "../navigation/travel.js";
import type { PersonalShipService } from "../ships/service.js";
import type { StarSystem } from "../world/generator.js";
import type { GalaxyWorldService } from "../world/service.js";
import { bodyName } from "../../shared/bodyNames.js";
import { bodiesOf, surfaceOf, type Body } from "../world/moons.js";
import type { PlanetType } from "../world/surface.js";
import { baseEffects, planetTrait, type PlanetTrait } from "../world/traits.js";
import { openBaseMarket, renameBaseMarket } from "./market.js";
import { defenseConfig, defenseOf, hireGuards, type Defense } from "./defense.js";
import { notifyOwner } from "./notices.js";
import {
  baseConfig,
  baseMarketConfig,
  termsOf,
  baseCosts,
  moduleCosts,
  produce,
  type BaseModuleKind,
  type BaseSiteKind,
  type BuildCost,
} from "./rules.js";
import { eachDue } from "../dueWork.js";

interface ClaimRow {
  planet_id: string;
  owner_type: "player" | "crew";
  owner_id: string;
  system_id: string;
  location: SystemLocation;
  planet_type: PlanetType;
  orbital_index: number;
  moon_index: number | null;
  status: "reserved" | "owned";
  attempt_id: string;
  pilot_id: string;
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

interface JobRow {
  id: string;
  base_id: string;
  recipe_id: string;
  item_id: string;
  runs: number;
  quantity: number;
  delivered: number;
  finishes_at: Date | string;
}

/** Who acts on a planet. For a crew its row is locked and the right has been checked. */
interface Party {
  readonly type: "player" | "crew";
  readonly id: string;
  readonly playerId: string;
  readonly playerName: string;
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
  /** Jobs that are running or wait for room in the storage. */
  readonly jobs: ReadonlyArray<{
    readonly id: string;
    readonly itemName: string;
    readonly quantity: number;
    readonly delivered: number;
    readonly finishesAt: string;
  }>;
  /** Share of the usual time that the factories need. */
  readonly jobDurationFactor: number;
  /** Share of the usual running costs of the factories. */
  readonly jobCostFactor: number;
  readonly defense: Defense;
  /** The public market, if the base has a finished trade module. */
  readonly market: { readonly name: string; readonly feeBasisPoints: number } | null;
  /** Raids that the sensors have detected, and the latest result. */
  readonly raid: {
    readonly status: "announced" | "won" | "lost";
    readonly strength: number;
    readonly strikesAt: string;
    readonly stolen: ReadonlyArray<{ readonly itemName: string; readonly quantity: number }>;
  } | null;
  readonly production: {
    readonly itemName: string;
    readonly unitsPerHour: number;
    readonly hourlyCostMinorUnits: string;
  } | null;
}
export interface PlanetBaseView {
  readonly id: string;
  /** Landing zone or place in orbit. */
  readonly site: string;
  readonly kind: BaseSiteKind;
  readonly name: string;
  readonly ownerName: string | null;
  readonly own: boolean;
  readonly modules: ReadonlyArray<{ readonly kind: BaseModuleKind; readonly completed: boolean }>;
}
export interface OwnPlanetView {
  readonly owner: { readonly type: "player" | "crew"; readonly name: string | null };
  /** A contract with the faction of the territory, or null in protected space. */
  readonly protection: {
    readonly factionName: string;
    readonly costMinorUnits: string;
    readonly days: number;
    readonly requiredReputation: number;
    readonly trusted: boolean;
  } | null;
  /** What this player may do here. */
  readonly rights: {
    readonly build: boolean;
    readonly operate: boolean;
    readonly goods: boolean;
    readonly defense: boolean;
  };
  /** The account that pays for constructions. */
  readonly balanceMinorUnits: string;
  readonly planetId: string;
  readonly systemId: string;
  readonly systemName: string;
  readonly sector: SystemLocation["sector"];
  readonly orbitalIndex: number;
  readonly moonIndex: number | null;
  readonly type: PlanetType;
  readonly trait: PlanetTrait | null;
  /** For each base, including what the research of the owner allows. */
  readonly maxModules: number;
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
  /** Called for every new base, in the transaction that builds it. */
  founded:
    ((tx: TransactionSql, playerId: string, location: SystemLocation) => Promise<void>) | null =
    null;

  constructor(
    private readonly sql: Sql,
    private readonly galaxy: GalaxyWorldService,
    private readonly ships: PersonalShipService,
    private readonly travel: TravelService,
    private readonly storage: PlayerStorageService,
    private readonly inventory: InventoryService,
    private readonly trade: TradeService,
    private readonly money: MoneyService,
    private readonly crews: CrewService,
    private readonly factions: FactionService,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async overview(playerId: string) {
    await this.settle(playerId);
    const market = await this.trade.overview(playerId);
    const names = await this.itemNames();
    const travelling = (await this.travel.overview(playerId)).ships;
    const crew = await this.crews.membership(playerId);
    const claims = await this.sql<ClaimRow[]>`SELECT *, fee_minor_units::text AS fee
      FROM planet_claims WHERE (owner_type = 'player' AND owner_id = ${playerId})
        OR (owner_type = 'crew' AND owner_id = ${crew?.id ?? ""})
      ORDER BY owner_type DESC, status DESC, started_at, planet_id`;
    const planets: OwnPlanetView[] = [];
    for (const claim of claims) {
      const shared = claim.owner_type === "crew" ? crew : null;
      const may = (right: CrewRight) => !shared || shared.rights.has(right);
      const protector = await this.protector(claim, playerId);
      planets.push({
        ...(await this.planetView(claim, names)),
        owner: { type: claim.owner_type, name: shared?.name ?? null },
        protection: protector && {
          factionName: protector.name,
          costMinorUnits: minorUnits(defenseConfig.protection.credits),
          days: defenseConfig.protection.days,
          requiredReputation: defenseConfig.protection.reputation,
          trusted: protector.trusted,
        },
        rights: {
          build: may("bases_build"),
          operate: may("bases_operate"),
          goods: may("storage_goods"),
          defense: may("defense"),
        },
        balanceMinorUnits: shared?.treasuryMinorUnits ?? market.balanceMinorUnits,
      });
    }

    const { orbitalSites } = await baseMilestones(this.sql, { type: "player", id: playerId });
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
        planets: bodiesOf(system).map((planet) => {
          const claim = taken.find((entry) => entry.planet_id === planet.id);
          return {
            planetId: planet.id,
            orbitalIndex: planet.orbitalIndex,
            moonIndex: planet.moonIndex,
            type: planet.type,
            trait: planetTrait(planet),
            feeMinorUnits: minorUnits(termsOf(planet.type, planet.moonIndex).claimCredits),
            sites: sitesOf(planet, orbitalSites).length,
            claim: claim ? { status: claim.status, ownerName: claim.owner_name } : null,
          };
        }),
      });
    }
    const levels = await effectiveLevels(this.sql, { type: "player", id: playerId });
    const cost = (value: BuildCost): CostView => ({
      creditsMinorUnits: minorUnits(value.credits),
      seconds: value.seconds,
      materials: Object.entries(value.materials).map(([itemId, quantity]) => ({
        itemId,
        name: names.get(itemId) ?? itemId,
        quantity,
      })),
    });
    const build = (value: BuildCost) =>
      cost({ ...value, seconds: quicker(value.seconds, levels.construction) });
    return {
      serverTime: this.now().toISOString(),
      currency: tradeConfig.currency,
      balanceMinorUnits: market.balanceMinorUnits,
      claimSeconds: baseConfig.claimSeconds,
      beaconItemId: baseConfig.beaconItemId,
      lowestFeeMinorUnits: minorUnits(
        Math.min(
          ...(Object.keys(baseConfig.planets) as PlanetType[]).flatMap((type) =>
            [null, 0].map((moonIndex) => termsOf(type, moonIndex).claimCredits),
          ),
        ),
      ),
      costs: {
        surface: build(baseCosts.surface),
        orbital: build(baseCosts.orbital),
        storage: build(moduleCosts.storage),
        extractor: build(moduleCosts.extractor),
        factory: build(moduleCosts.factory),
        lab: build(moduleCosts.lab),
        defense: build(moduleCosts.defense),
        trade: build(moduleCosts.trade),
      },
      maxMarketFeeBasisPoints: baseMarketConfig.maxFeeBasisPoints,
      guards: {
        max: defenseConfig.maxGuards,
        days: defenseConfig.guardDays,
        /** For one guard and the whole contract. */
        costMinorUnits: minorUnits(defenseConfig.guardCredits),
      },
      maxRuns: craftingConfig.maxRuns,
      /** Costs apply to one run. */
      recipes: recipes.map((recipe) => {
        const seconds = quicker(recipe.seconds, levels.materials);
        return {
          id: recipe.id,
          itemName: names.get(recipe.itemId) ?? recipe.itemId,
          output: recipe.output,
          cost: {
            ...cost({ credits: 0, materials: recipe.materials, seconds }),
            creditsMinorUnits: jobCost(seconds, 1),
          },
        };
      }),
      crew: crew
        ? {
            name: crew.name,
            balanceMinorUnits: crew.treasuryMinorUnits,
            mayClaim: crew.rights.has("bases_build"),
          }
        : null,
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

  /** Everything that stands on a planet or in its orbit. Anyone can see it from a ship. */
  async onPlanet(playerId: string, planetId: string): Promise<{ bases: PlanetBaseView[] }> {
    const rows = await this.sql<
      Array<{
        id: string;
        site: string;
        kind: BaseSiteKind;
        name: string;
        owner_name: string | null;
        own: boolean;
        modules: PlanetBaseView["modules"];
      }>
    >`SELECT base.id, base.site, base.site_kind AS kind, base.name,
        coalesce(account.player_name, crew.name) AS owner_name,
        CASE claim.owner_type WHEN 'player' THEN claim.owner_id = ${playerId}
          ELSE EXISTS (SELECT 1 FROM crew_members member WHERE member.player_id = ${playerId}::uuid
            AND member.crew_id::text = claim.owner_id) END AS own,
        (SELECT json_agg(json_build_object('kind', module.kind, 'completed',
            module.completed OR module.finishes_at <= ${this.now().toISOString()})
            ORDER BY module.started_at, module.id)
          FROM base_modules module WHERE module.base_id = base.id) AS modules
      FROM bases base JOIN planet_claims claim ON claim.planet_id = base.planet_id
      LEFT JOIN accounts account
        ON claim.owner_type = 'player' AND account.id::text = claim.owner_id
      LEFT JOIN crews crew ON claim.owner_type = 'crew' AND crew.id::text = claim.owner_id
      WHERE base.planet_id = ${planetId} ORDER BY base.created_at, base.id`;
    return {
      bases: rows.map(({ owner_name: ownerName, ...row }) => ({ ...row, ownerName })),
    };
  }

  /** Reserves a planet. It becomes property if the ship stays until the end. */
  async claim(playerId: string, shipId: string, planetId: string, forCrew = false): Promise<void> {
    await this.settle(playerId);
    const { location, system } = await this.shipSystem(playerId, shipId);
    const planet = bodiesOf(system).find((entry) => entry.id === planetId);
    if (!planet) throw new AppError("Your ship must be in this system", 409, "SHIP_NOT_PRESENT");
    if (!(await this.galaxy.isCharted(system))) {
      throw new AppError("This system has to be scanned first", 409, "SYSTEM_UNCHARTED");
    }
    const holdId = await this.hold(playerId, shipId);
    await this.as(playerId, forCrew ? "crew" : "player", "bases_build", async (tx, party) => {
      await this.lockPlayer(tx, playerId);
      await this.assertPresent(tx, playerId, system.id, shipId);
      const attemptId = randomUUID();
      const startedAt = this.now();
      const fee = minorUnits(termsOf(planet.type, planet.moonIndex).claimCredits);
      const reserved = await tx`INSERT INTO planet_claims
        (planet_id, owner_type, owner_id, system_id, location, planet_type, orbital_index, moon_index,
         status, attempt_id, pilot_id, ship_id, fee_minor_units, started_at, completes_at)
        VALUES (${planet.id}, ${party.type}, ${party.id}, ${system.id},
          ${JSON.stringify(location)}::text::jsonb, ${planet.type}, ${planet.orbitalIndex},
          ${planet.moonIndex}, 'reserved', ${attemptId}::uuid, ${playerId}, ${shipId}, ${fee}, ${startedAt.toISOString()},
          ${later(startedAt, baseConfig.claimSeconds)})
        ON CONFLICT DO NOTHING RETURNING planet_id`;
      if (reserved.length === 0) {
        const [existing] = await tx<ClaimRow[]>`SELECT * FROM planet_claims
          WHERE planet_id = ${planet.id}`;
        // A repeated request changes nothing.
        if (existing?.owner_type === party.type && existing.owner_id === party.id) return;
        if (existing) throw new AppError("This planet is already taken", 409, "PLANET_TAKEN");
        throw new AppError("Only one claim at a time is possible", 409, "CLAIM_LIMIT");
      }
      const beacon = await this.inventory.take(tx, {
        containerId: holdId,
        actor: { type: "player", id: playerId },
        itemId: baseConfig.beaconItemId,
        quantity: 1,
        operationKey: `claim:${attemptId}:beacon`,
        personal: party.type === "player",
        eventType: "items.consumed",
        metadata: { planetId: planet.id },
      });
      if (!beacon) {
        throw new AppError("The ship needs a claim beacon in its hold", 409, "INSUFFICIENT_ITEMS");
      }
      await this.charge(tx, party, fee, `claim:${attemptId}:fee`);
      await this.log(tx, party, "base.claimed", bodyName(location.name, planet));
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
    const type = await this.ownerType(input);
    await this.as(playerId, type, "bases_build", async (tx, party) => {
      await this.lockPlayer(tx, playerId);
      const claim = await this.ownPlanet(tx, party, input.planetId);
      const site = sitesOf(bodyOf(claim), (await baseMilestones(tx, party)).orbitalSites).find(
        (entry) => entry.id === input.site,
      );
      if (!site) throw new AppError("Building site not found", 404, "SITE_NOT_FOUND");
      const [taken] = await tx`SELECT 1 FROM bases
        WHERE planet_id = ${claim.planet_id} AND site = ${site.id}`;
      if (taken) return;
      await this.assertPresent(tx, playerId, claim.system_id, input.shipId);
      const id = randomUUID();
      const startedAt = this.now();
      const cost = await this.buildCost(tx, party, baseCosts[site.kind]);
      await tx`INSERT INTO bases (id, planet_id, site, site_kind, name, settled_at, created_at)
        VALUES (${id}::uuid, ${claim.planet_id}, ${site.id}, ${site.kind}, ${name},
          ${later(startedAt, cost.seconds)}, ${startedAt.toISOString()})`;
      await tx`INSERT INTO inventory_containers
        (id, owner_type, owner_id, capacity_weight_grams, capacity_volume_cm3)
        VALUES (${randomUUID()}::uuid, 'base', ${id}, 0, 0)`;
      await this.construct(tx, party, holdId, id, id, "core", cost, startedAt);
      await this.founded?.(tx, playerId, claim.location);
      await this.log(tx, party, "base.built", name);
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
    if (input.kind === "core" || !Object.hasOwn(moduleCosts, input.kind)) {
      throw new AppError("Unknown module", 400, "VALIDATION_FAILED");
    }
    const kind = input.kind as keyof typeof moduleCosts;
    await this.settle(playerId);
    const holdId = await this.hold(playerId, input.shipId);
    const type = await this.ownerType(input);
    if (kind === "lab" && type !== "crew") {
      throw new AppError("Only bases of a crew have laboratories", 409, "CREW_REQUIRED");
    }
    if (kind === "trade") {
      // The station belongs to a system that the database has to know.
      const [place] = await this.sql<Array<{ location: SystemLocation }>>`SELECT claim.location
        FROM planet_claims claim JOIN bases base ON base.planet_id = claim.planet_id
        WHERE base.id = ${input.baseId}::uuid`;
      if (!place) throw new AppError("Base not found", 404, "BASE_NOT_FOUND");
      await this.galaxy.materializeSystem(place.location.sector, place.location.systemId);
    }
    await this.as(playerId, type, "bases_build", async (tx, party) => {
      await this.lockPlayer(tx, playerId);
      const { base, claim } = await this.ownBase(tx, party, input.baseId);
      const modules = await tx<ModuleRow[]>`SELECT * FROM base_modules
        WHERE base_id = ${input.baseId}::uuid`;
      const [known] = await tx<ModuleRow[]>`SELECT * FROM base_modules
        WHERE id = ${input.id}::uuid`;
      if (known?.base_id === input.baseId && known.kind === kind) return;
      if (known) throw new AppError("This id is already in use", 409, "IDEMPOTENCY_CONFLICT");
      if (modules.some((module) => !module.completed)) {
        throw new AppError("Another construction is still running", 409, "BASE_BUSY");
      }
      const limit = baseConfig.maxModules + (await baseMilestones(tx, party)).modules;
      if (modules.filter((module) => module.kind !== "core").length >= limit) {
        throw new AppError("The base has no room for more modules", 409, "MODULE_LIMIT");
      }
      if (kind === "trade" && modules.some((module) => module.kind === "trade")) {
        throw new AppError("The base already has a market", 409, "MODULE_LIMIT");
      }
      await this.assertPresent(tx, playerId, claim.system_id, input.shipId);
      const cost = await this.buildCost(tx, party, moduleCosts[kind]);
      await this.construct(tx, party, holdId, input.baseId, input.id, kind, cost, this.now());
      await this.log(tx, party, "base.extended", base.name);
    });
  }

  /** Tears down a finished module. Its materials are lost. */
  async demolish(playerId: string, baseId: string, moduleId: string): Promise<void> {
    await this.settle(playerId);
    const type = await this.ownerType({ baseId });
    await this.as(playerId, type, "bases_build", async (tx, party) => {
      const { base, claim } = await this.ownBase(tx, party, baseId);
      const modules = await tx<ModuleRow[]>`SELECT * FROM base_modules
        WHERE base_id = ${baseId}::uuid AND completed`;
      const module = modules.find((entry) => entry.id === moduleId);
      // A repetition finds nothing to do.
      if (!module) return;
      if (module.kind === "core") {
        throw new AppError("The core module cannot be removed", 409, "MODULE_REQUIRED");
      }
      const rest = modules.filter((entry) => entry !== module);
      const jobs = await this.openJobs(tx, [baseId]);
      if (jobs.length > rest.filter((entry) => entry.kind === "factory").length) {
        throw new AppError("The factory is still working", 409, "BASE_BUSY");
      }
      const [research] = await tx<Array<{ count: number }>>`SELECT count(*)::int AS count
        FROM crew_research WHERE base_id = ${baseId}::uuid AND NOT completed`;
      if (research!.count > rest.filter((entry) => entry.kind === "lab").length) {
        throw new AppError("The laboratory is still in use", 409, "BASE_BUSY");
      }
      const stock = await this.inventory.getWithin(tx, await this.container(tx, baseId), {
        type: "base",
        id: baseId,
      });
      if (usedCargoUnits(stock) > capacityUnits(rest, effectsOf(claim).storage)) {
        throw new AppError("The rest of the storage is too small", 409, "CAPACITY_EXCEEDED");
      }
      await tx`DELETE FROM base_modules WHERE id = ${moduleId}::uuid`;
      await this.resize(tx, claim, baseId, rest);
      await this.log(tx, party, "base.demolished", base.name);
    });
  }

  /** Makes goods from the storage of the base. No ship has to be present. */
  async produce(
    playerId: string,
    input: {
      /** Chosen by the client and kept for a repetition. */
      readonly id: string;
      readonly baseId: string;
      readonly recipeId: string;
      readonly runs: number;
    },
  ): Promise<void> {
    const { id, baseId, runs } = input;
    const recipe = recipes.find((entry) => entry.id === input.recipeId);
    if (!recipe) throw new AppError("Recipe not found", 404, "RECIPE_NOT_FOUND");
    if (!Number.isInteger(runs) || runs < 1 || runs > craftingConfig.maxRuns) {
      throw new AppError("Invalid quantity", 400, "VALIDATION_FAILED");
    }
    // Opens the wallet on first use.
    await this.trade.overview(playerId);
    await this.settle(playerId);
    const type = await this.ownerType({ baseId });
    await this.as(playerId, type, "bases_operate", async (tx, party) => {
      const { base, claim } = await this.ownBase(tx, party, baseId);
      const effects = effectsOf(claim);
      const [known] = await tx<JobRow[]>`SELECT * FROM base_jobs WHERE id = ${id}::uuid`;
      if (known) {
        if (known.base_id === baseId && known.recipe_id === recipe.id && known.runs === runs)
          return;
        throw new AppError("This id is already in use", 409, "IDEMPOTENCY_CONFLICT");
      }
      const [factories] = await tx<Array<{ count: number }>>`SELECT count(*)::int AS count
        FROM base_modules WHERE base_id = ${baseId}::uuid AND completed AND kind = 'factory'`;
      if (factories!.count === 0) {
        throw new AppError("The base needs a factory", 409, "MODULE_REQUIRED");
      }
      if ((await this.openJobs(tx, [baseId])).length >= factories!.count) {
        throw new AppError("All factories are working", 409, "BASE_BUSY");
      }
      const container = await this.container(tx, baseId);
      for (const [itemId, needed] of Object.entries(recipe.materials)) {
        const taken = await this.inventory.take(tx, {
          containerId: container,
          actor: { type: "player", id: playerId },
          authorizedAs: { type: "base", id: baseId },
          itemId,
          quantity: needed * runs,
          operationKey: `base-job:${id}:${itemId}`,
          eventType: "items.consumed",
          metadata: { baseId, recipeId: recipe.id },
        });
        if (!taken) {
          throw new AppError("The storage of the base lacks materials", 409, "INSUFFICIENT_ITEMS");
        }
      }
      const levels = await effectiveLevels(tx, party);
      const seconds = quicker(recipe.seconds, levels.materials);
      const engineers = await staffAt(tx, "engineer", "base_id", [baseId]);
      const factor =
        jobDurationFactor(levels.automation, engineers.get(baseId)) * effects.factoryTime;
      await this.charge(tx, party, jobCost(seconds, runs, effects.cost), `base-job:${id}:cost`);
      const startedAt = this.now();
      await tx`INSERT INTO base_jobs
        (id, base_id, recipe_id, item_id, runs, quantity, started_at, finishes_at)
        VALUES (${id}::uuid, ${baseId}::uuid, ${recipe.id}, ${recipe.itemId}, ${runs},
          ${recipe.output * runs}, ${startedAt.toISOString()},
          ${later(startedAt, Math.ceil(seconds * runs * factor))})`;
      await this.log(tx, party, "base.produced", base.name);
    });
  }

  /** A resting base neither produces nor costs anything. */
  async setOperating(playerId: string, baseId: string, operating: boolean): Promise<void> {
    await this.settle(playerId);
    const type = await this.ownerType({ baseId });
    await this.as(playerId, type, "bases_operate", async (tx, party) => {
      const { base } = await this.ownBase(tx, party, baseId);
      if (base.operating === operating) return;
      const now = this.now();
      // The first hour starts now. Time without operation is not made up for.
      const from = Math.max(now.getTime(), new Date(base.settled_at).getTime());
      await tx`UPDATE bases SET operating = ${operating},
        settled_at = ${new Date(from).toISOString()} WHERE id = ${baseId}::uuid`;
      await this.log(tx, party, operating ? "base.started" : "base.stopped", base.name);
    });
  }

  /** Paid in advance. A new contract replaces the old one. */
  async guard(
    playerId: string,
    input: {
      /** Chosen by the client and kept for a repetition. */
      readonly id: string;
      readonly baseId: string;
      readonly guards: number;
    },
  ): Promise<void> {
    const { id, baseId, guards } = input;
    if (!Number.isInteger(guards) || guards < 1 || guards > defenseConfig.maxGuards) {
      throw new AppError("Invalid number of guards", 400, "VALIDATION_FAILED");
    }
    // Opens the wallet on first use.
    await this.trade.overview(playerId);
    await this.settle(playerId);
    const type = await this.ownerType({ baseId });
    await this.as(playerId, type, "defense", async (tx, party) => {
      const { base } = await this.ownBase(tx, party, baseId);
      const key = `base-guards:${id}`;
      const [known] = await tx`SELECT 1 FROM money_operations WHERE idempotency_key = ${key}`;
      if (known) return;
      const [core] = await tx`SELECT 1 FROM base_modules
        WHERE base_id = ${baseId}::uuid AND kind = 'core' AND completed`;
      if (!core) throw new AppError("The base is not finished yet", 409, "BASE_BUSY");
      await hireGuards(tx, baseId, guards, this.now());
      await this.charge(tx, party, minorUnits(guards * defenseConfig.guardCredits), key);
      await this.log(tx, party, "defense.guards", base.name);
    });
  }

  /** The faction of the territory patrols near the base. A new contract replaces the old one. */
  async protect(
    playerId: string,
    input: {
      /** Chosen by the client and kept for a repetition. */
      readonly id: string;
      readonly baseId: string;
    },
  ): Promise<void> {
    const { id, baseId } = input;
    // Opens the wallet on first use.
    await this.trade.overview(playerId);
    await this.settle(playerId);
    const type = await this.ownerType({ baseId });
    await this.as(playerId, type, "defense", async (tx, party) => {
      const { base, claim } = await this.ownBase(tx, party, baseId);
      const key = `base-protection:${id}`;
      const [known] = await tx`SELECT 1 FROM money_operations WHERE idempotency_key = ${key}`;
      if (known) return;
      const protector = await this.protector(claim, playerId, tx);
      if (!protector) {
        throw new AppError("Security forces already protect this area", 409, "ALREADY_PROTECTED");
      }
      if (!protector.trusted) {
        throw new AppError("The faction does not trust you enough", 403, "REPUTATION_REQUIRED");
      }
      const { credits, days } = defenseConfig.protection;
      await tx`UPDATE bases SET protector_id = ${protector.id},
        protected_until = ${later(this.now(), days * 86_400)} WHERE id = ${baseId}::uuid`;
      await this.charge(tx, party, minorUnits(credits), key);
      await this.log(tx, party, "defense.protection", base.name);
    });
  }

  /**
   * Recalls all ships of the player that can reach the base before the pirates. In a crew this
   * needs the right for the defence, and the first alarm also calls the other members.
   */
  async alarm(playerId: string, baseId: string): Promise<void> {
    await this.settle(playerId);
    const type = await this.ownerType({ baseId });
    let target: { location: SystemLocation; strikesAt: number } | undefined;
    await this.as(playerId, type, "defense", async (tx, party) => {
      const { base, claim } = await this.ownBase(tx, party, baseId);
      const now = this.now();
      const [raid] = await tx<Array<{ id: string; strikes_at: Date | string; called: boolean }>>`
        SELECT id, strikes_at, alarm_at IS NOT NULL AS called FROM base_raids
        WHERE base_id = ${baseId}::uuid AND status = 'announced' FOR UPDATE`;
      if (!raid) throw new AppError("No attack is expected", 409, "NO_RAID");
      target = { location: claim.location, strikesAt: new Date(raid.strikes_at).getTime() };
      if (raid.called) return;
      await tx`UPDATE base_raids SET alarm_at = ${now.toISOString()} WHERE id = ${raid.id}::uuid`;
      if (party.type === "crew") {
        await notifyOwner(tx, claim, "base.alarm", raid.id, now, { baseName: base.name });
      }
      await this.log(tx, party, "defense.alarm", base.name);
    });
    const { sector, systemId } = target!.location;
    for (const ship of (await this.travel.overview(playerId)).ships) {
      if (ship.trip || ship.location.systemId === systemId) continue;
      try {
        const preview = await this.travel.preview(playerId, ship.shipId, sector, systemId);
        const option = preview.options.find(
          (entry) =>
            entry.affordable &&
            this.now().getTime() + entry.durationSeconds * 1_000 < target!.strikesAt,
        );
        if (!option) continue;
        await this.travel.start({
          playerId,
          shipId: ship.shipId,
          sector,
          systemId,
          speedFactor: option.speedFactor,
          graphRevision: preview.graphRevision,
          idempotencyKey: randomUUID(),
        });
      } catch (error) {
        // Ships that are busy or cannot leave stay where they are.
        if (!(error instanceof AppError)) throw error;
      }
    }
  }

  async rename(playerId: string, baseId: string, nameInput: string): Promise<void> {
    const name = baseName(nameInput);
    const type = await this.ownerType({ baseId });
    await this.as(playerId, type, "bases_build", async (tx, party) => {
      const { claim } = await this.ownBase(tx, party, baseId);
      await tx`UPDATE bases SET name = ${name} WHERE id = ${baseId}::uuid`;
      await renameBaseMarket(tx, claim.system_id, baseId, name);
    });
  }

  /** What the owner keeps of sales between others at the market of the base. */
  async setMarketFee(playerId: string, baseId: string, basisPoints: number): Promise<void> {
    if (
      !Number.isInteger(basisPoints) ||
      basisPoints < 0 ||
      basisPoints > baseMarketConfig.maxFeeBasisPoints
    ) {
      throw new AppError("Invalid market fee", 400, "VALIDATION_FAILED");
    }
    const type = await this.ownerType({ baseId });
    await this.as(playerId, type, "bases_operate", async (tx, party) => {
      const { base } = await this.ownBase(tx, party, baseId);
      const configuration = JSON.stringify({ feeBasisPoints: basisPoints });
      const changed = await tx`UPDATE station_services
        SET configuration = ${configuration}::text::jsonb, updated_at = now()
        WHERE service_type = 'trade' AND station_id = (SELECT id FROM base_modules
          WHERE base_id = ${baseId}::uuid AND kind = 'trade' AND completed) RETURNING station_id`;
      if (!changed.length) throw new AppError("The base has no market", 409, "MODULE_REQUIRED");
      await this.log(tx, party, "base.market_fee", `${base.name}: ${basisPoints / 100} %`);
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
        : this.sql`AND ((claim.owner_type = 'player' AND claim.owner_id = ${playerId})
            OR (claim.owner_type = 'crew' AND claim.owner_id = (SELECT crew_id::text
              FROM crew_members WHERE player_id = ${playerId}::uuid)))`;
    const claims = await this.sql<Array<{ planet_id: string }>>`SELECT planet_id
      FROM planet_claims claim WHERE status = 'reserved' AND completes_at <= ${now.toISOString()}
      ${mine} ORDER BY completes_at, planet_id`;
    await eachDue(
      this.sql,
      playerId === undefined ? "planet-claim" : null,
      claims,
      (claim) => claim.planet_id,
      (claim) => this.completeClaim(claim.planet_id),
    );
    const bases = await this.sql<Array<{ id: string }>>`SELECT base.id FROM bases base
      JOIN planet_claims claim ON claim.planet_id = base.planet_id
      WHERE (EXISTS (SELECT 1 FROM base_modules module WHERE module.base_id = base.id
          AND NOT module.completed AND module.finishes_at <= ${now.toISOString()})
        OR EXISTS (SELECT 1 FROM base_jobs job WHERE job.base_id = base.id
          AND job.delivered < job.quantity AND job.finishes_at <= ${now.toISOString()})
        OR (base.operating
          AND base.settled_at <= ${new Date(now.getTime() - 3_600_000).toISOString()}
          AND EXISTS (SELECT 1 FROM base_modules module
            WHERE module.base_id = base.id AND module.kind = 'extractor')))
      ${mine} ORDER BY base.id`;
    await eachDue(
      this.sql,
      playerId === undefined ? "base" : null,
      bases,
      ({ id }) => id,
      ({ id }) => this.settleBase(id),
    );
  }

  private async completeClaim(planetId: string): Promise<void> {
    const [found] = await this.sql<Array<Pick<ClaimRow, "owner_type" | "owner_id" | "pilot_id">>>`
      SELECT owner_type, owner_id, pilot_id FROM planet_claims WHERE planet_id = ${planetId}`;
    if (!found) return;
    await this.sql.begin(async (tx) => {
      // Crew actions lock the crew before the player.
      if (found.owner_type === "crew") {
        await tx`SELECT 1 FROM crews WHERE id = ${found.owner_id}::uuid FOR UPDATE`;
      }
      // A departure locks the same row.
      await this.lockPlayer(tx, found.pilot_id);
      const [claim] = await tx<ClaimRow[]>`SELECT *, fee_minor_units::text AS fee
        FROM planet_claims WHERE planet_id = ${planetId} AND status = 'reserved'
          AND owner_type = ${found.owner_type} AND owner_id = ${found.owner_id}
          AND pilot_id = ${found.pilot_id} AND completes_at <= ${this.now().toISOString()}
        FOR UPDATE`;
      if (!claim) return;
      const [stayed] = await tx`SELECT 1 FROM ship_positions position
        JOIN player_states player ON player.player_id::text = position.player_id
        WHERE position.ship_id = ${claim.ship_id} AND position.player_id = ${claim.pilot_id}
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
        if (claim.owner_type === "player") {
          await this.trade.payReward(tx, claim.owner_id, claim.fee, key);
        } else {
          await this.crews.pay(tx, claim.owner_id, claim.pilot_id, "-" + claim.fee, key, "base");
        }
      }
      await notifyOwner(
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
      if (finished.length) await this.resize(tx, claim!, id, modules);
      for (const module of finished) {
        if (module.kind === "trade") await openBaseMarket(tx, claim!, base, module.id);
        await notifyOwner(
          tx,
          claim!,
          "construction.finished",
          module.id,
          new Date(module.finishes_at),
          { baseName: base.name, module: module.kind },
        );
      }
      // Finished goods go first, since their materials are already spent.
      for (const job of await this.openJobs(tx, [id])) {
        if (new Date(job.finishes_at) <= now) await this.deliver(tx, base, claim!, job);
      }
      const extractors = modules.filter((module) => module.kind === "extractor");
      if (base.operating && extractors.length) {
        await this.bookProduction(tx, base, claim!, extractors, now);
      }
    });
  }

  /** What does not fit into the storage waits until there is room. */
  private async deliver(
    tx: TransactionSql,
    base: BaseRow,
    claim: ClaimRow,
    job: JobRow,
  ): Promise<void> {
    const stored = await this.inventory.addFitting(tx, {
      containerId: await this.container(tx, base.id),
      actor: owner(claim),
      authorizedAs: { type: "base", id: base.id },
      itemId: job.item_id,
      quantity: job.quantity - job.delivered,
      operationKey: `base-job:${job.id}:out:${job.delivered}`,
      eventType: "items.crafted",
      metadata: { baseId: base.id, recipeId: job.recipe_id },
    });
    if (stored === 0) return;
    const delivered = job.delivered + stored;
    await tx`UPDATE base_jobs SET delivered = ${delivered} WHERE id = ${job.id}::uuid`;
    if (delivered < job.quantity) return;
    const [item] = await tx<Array<{ display_name: string }>>`SELECT display_name
      FROM item_definitions WHERE item_id = ${job.item_id} ORDER BY version DESC LIMIT 1`;
    await notifyOwner(tx, claim, "production.finished", job.id, new Date(job.finishes_at), {
      baseName: base.name,
      itemName: item!.display_name,
      quantity: job.quantity,
    });
  }

  private openJobs(tx: Sql | TransactionSql, baseIds: readonly string[]) {
    return tx<JobRow[]>`SELECT * FROM base_jobs
      WHERE base_id = ANY(${[...baseIds]}::uuid[]) AND delivered < quantity
      ORDER BY finishes_at, id`;
  }

  private async resize(
    tx: TransactionSql,
    claim: ClaimRow,
    baseId: string,
    completed: readonly ModuleRow[],
  ): Promise<void> {
    const units = capacityUnits(completed, effectsOf(claim).storage);
    await tx`UPDATE inventory_containers SET revision = revision + 1, updated_at = now(),
        capacity_weight_grams = ${String(units * storageConfig.cargoUnitWeightGrams)},
        capacity_volume_cm3 = ${String(units * storageConfig.cargoUnitVolumeCm3)}
      WHERE owner_type = 'base' AND owner_id = ${baseId}`;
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
    const { resource, unitsPerHour } = termsOf(claim.planet_type, claim.moon_index);
    const effects = effectsOf(claim);
    const { geology } = await effectiveLevels(tx, { type: claim.owner_type, id: claim.owner_id });
    const from = new Date(base.settled_at);
    const result = produce({
      fromMs: from.getTime(),
      toMs: now.getTime(),
      extractorsReadyMs: extractors.map((module) => new Date(module.finishes_at).getTime()),
      unitsPerHour: richer(unitsPerHour * effects.yield, geology),
      hourlyCost: BigInt(extractorCost(1, effects.cost)),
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
    party: Party,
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
        actor: { type: "player", id: party.playerId },
        itemId,
        quantity,
        operationKey: `construction:${moduleId}:${itemId}`,
        personal: party.type === "player",
        eventType: "items.consumed",
        metadata: { baseId, kind },
      });
      if (!taken) {
        throw new AppError("The ship's hold lacks materials", 409, "INSUFFICIENT_ITEMS");
      }
    }
    await this.charge(tx, party, minorUnits(cost.credits), `construction:${moduleId}:cost`);
  }

  private async move(playerId: string, input: GoodsInput, direction: "in" | "out"): Promise<void> {
    await this.settle(playerId);
    const containers = await this.storage.list(
      playerId,
      (await this.ships.overview(playerId)).ships,
    );
    const container = containers.find((entry) => entry.id === input.containerId);
    if (!container) throw new AppError("Inventory not found", 404, "INVENTORY_NOT_FOUND");
    const type = await this.ownerType(input);
    await this.as(playerId, type, "storage_goods", async (tx, party) => {
      await this.lockPlayer(tx, playerId);
      const { claim } = await this.ownBase(tx, party, input.baseId);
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
  ): Promise<Omit<OwnPlanetView, "owner" | "rights" | "protection" | "balanceMinorUnits">> {
    const rows = await this.sql<BaseRow[]>`SELECT * FROM bases
      WHERE planet_id = ${claim.planet_id} ORDER BY created_at, id`;
    const modules = await this.sql<ModuleRow[]>`SELECT * FROM base_modules
      WHERE base_id = ANY(${rows.map((row) => row.id)}::uuid[]) ORDER BY started_at, id`;
    const jobs = await this.openJobs(
      this.sql,
      rows.map((row) => row.id),
    );
    const levels = await effectiveLevels(this.sql, { type: claim.owner_type, id: claim.owner_id });
    const engineers = await staffAt(
      this.sql,
      "engineer",
      "base_id",
      rows.map((row) => row.id),
    );
    const markets = await this.sql<
      Array<{ base_id: string; view: NonNullable<BaseView["market"]> }>
    >`
      SELECT module.base_id, json_build_object('name', station.name,
        'feeBasisPoints', (service.configuration->>'feeBasisPoints')::int) AS view
      FROM base_modules module JOIN stations station ON station.id = module.id
      JOIN station_services service ON service.station_id = station.id
        AND service.service_type = 'trade'
      WHERE module.base_id = ANY(${rows.map((row) => row.id)}::uuid[])`;
    const limits = await baseMilestones(this.sql, { type: claim.owner_type, id: claim.owner_id });
    const effects = effectsOf(claim);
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
      const [raid] = await this.sql<
        Array<{
          status: "announced" | "won" | "lost";
          strength: number;
          strikes_at: Date | string;
          outcome: { stolen: Array<{ itemId: string; quantity: number }> } | null;
        }>
      >`SELECT status, strength, strikes_at, outcome FROM base_raids
        WHERE base_id = ${row.id}::uuid ORDER BY strikes_at DESC LIMIT 1`;
      const { resource, unitsPerHour } = termsOf(claim.planet_type, claim.moon_index);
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
        jobs: jobs
          .filter((job) => job.base_id === row.id)
          .map((job) => ({
            id: job.id,
            itemName: names.get(job.item_id) ?? job.item_id,
            quantity: job.quantity,
            delivered: job.delivered,
            finishesAt: iso(job.finishes_at),
          })),
        jobDurationFactor:
          jobDurationFactor(levels.automation, engineers.get(row.id)) * effects.factoryTime,
        jobCostFactor: effects.cost,
        defense: await defenseOf(
          this.sql,
          {
            baseId: row.id,
            systemId: claim.system_id,
            ownerType: claim.owner_type,
            ownerId: claim.owner_id,
          },
          this.now(),
        ),
        market: markets.find((market) => market.base_id === row.id)?.view ?? null,
        raid: raid
          ? {
              status: raid.status,
              strength: raid.strength,
              strikesAt: iso(raid.strikes_at),
              stolen: (raid.outcome?.stolen ?? []).map(({ itemId, quantity }) => ({
                itemName: names.get(itemId) ?? itemId,
                quantity,
              })),
            }
          : null,
        production: extractors.length
          ? {
              itemName: names.get(resource) ?? resource,
              unitsPerHour:
                Math.round(
                  richer(extractors.length * unitsPerHour * effects.yield, levels.geology) * 10,
                ) / 10,
              hourlyCostMinorUnits: extractorCost(extractors.length, effects.cost),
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
      moonIndex: claim.moon_index,
      type: claim.planet_type,
      trait: planetTrait(bodyOf(claim)),
      maxModules: baseConfig.maxModules + limits.modules,
      status: claim.status,
      completesAt: iso(claim.completes_at),
      freeSites:
        claim.status === "owned"
          ? sitesOf(bodyOf(claim), limits.orbitalSites).filter(
              (site) => !rows.some((row) => row.site === site.id),
            )
          : [],
      bases,
    };
  }

  private async protector(claim: ClaimRow, playerId: string, sql: Sql | TransactionSql = this.sql) {
    const { npcPresence } = this.galaxy.getSystem(claim.location.sector, claim.system_id);
    if (dangerOf(claim.location, npcPresence) === "secure") return null;
    const { id, name } = await this.factions.controller(claim.location, sql);
    const points = (await this.factions.reputations(playerId, sql)).get(id) ?? 0;
    return { id, name, trusted: points >= defenseConfig.protection.reputation };
  }

  private async ownPlanet(tx: TransactionSql, party: Party, planetId: string): Promise<ClaimRow> {
    const [claim] = await tx<ClaimRow[]>`SELECT * FROM planet_claims
      WHERE planet_id = ${planetId} AND owner_type = ${party.type} AND owner_id = ${party.id}
        AND status = 'owned' FOR UPDATE`;
    if (!claim) throw new AppError("This planet is not yours", 404, "PLANET_NOT_FOUND");
    return claim;
  }

  private async ownBase(tx: TransactionSql, party: Party, baseId: string) {
    const [base] = await tx<BaseRow[]>`SELECT base.* FROM bases base
      JOIN planet_claims claim ON claim.planet_id = base.planet_id
      WHERE base.id = ${baseId}::uuid AND claim.owner_type = ${party.type}
        AND claim.owner_id = ${party.id} FOR UPDATE OF base`;
    if (!base) throw new AppError("Base not found", 404, "BASE_NOT_FOUND");
    const [claim] = await tx<ClaimRow[]>`SELECT * FROM planet_claims
      WHERE planet_id = ${base.planet_id}`;
    return { base, claim: claim! };
  }

  /** Decides which lock and which right an action needs. Ownership is checked again inside. */
  private async ownerType(target: {
    readonly planetId?: string;
    readonly baseId?: string;
  }): Promise<Party["type"]> {
    const [claim] = await this.sql<Array<{ owner_type: Party["type"] }>>`SELECT owner_type
      FROM planet_claims WHERE planet_id = coalesce(${target.planetId ?? null}::text,
        (SELECT planet_id FROM bases WHERE id = ${target.baseId ?? null}::uuid))`;
    return claim?.owner_type ?? "player";
  }

  private async as(
    playerId: string,
    type: Party["type"],
    right: CrewRight,
    action: (tx: TransactionSql, party: Party) => Promise<void>,
  ): Promise<void> {
    if (type === "player") {
      const party = { type, id: playerId, playerId, playerName: "" };
      await this.sql.begin((tx) => action(tx, party));
      return;
    }
    await this.crews.act(playerId, async (tx, actor) => {
      if (!actor.rights.has(right)) {
        throw new AppError("Your crew rights do not allow this", 403, "CREW_FORBIDDEN");
      }
      await action(tx, { type, id: actor.crew.id, playerId, playerName: actor.name });
    });
  }

  private async buildCost(tx: TransactionSql, party: Party, cost: BuildCost): Promise<BuildCost> {
    const { construction } = await effectiveLevels(tx, party);
    return { ...cost, seconds: quicker(cost.seconds, construction) };
  }

  private async charge(
    tx: TransactionSql,
    party: Party,
    amountMinorUnits: string,
    key: string,
  ): Promise<void> {
    if (party.type === "player") await this.trade.charge(tx, party.id, amountMinorUnits, key);
    else await this.crews.pay(tx, party.id, party.playerId, amountMinorUnits, key, "base");
  }

  private async log(tx: TransactionSql, party: Party, type: string, subject: string) {
    if (party.type === "player") return;
    await this.crews.log(tx, party.id, "decision", type, party.playerName, subject);
  }

  private async lockPlayer(tx: TransactionSql, playerId: string): Promise<void> {
    await tx`SELECT 1 FROM player_states WHERE player_id = ${playerId}::uuid FOR UPDATE`;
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
}

/**
 * Landing zones on the surface and places in orbit. A gas giant only has the latter. Research adds
 * sites in orbit.
 */
export function sitesOf(
  body: Pick<Body, "id" | "type" | "moonIndex">,
  moreInOrbit = 0,
): SiteView[] {
  return [
    ...surfaceOf(body).landingZones.map((zone) => ({
      id: zone.id,
      kind: "surface" as const,
    })),
    ...Array.from({ length: baseConfig.orbitalSites + moreInOrbit }, (_, index) => ({
      id: "orbit-" + (index + 1),
      kind: "orbital" as const,
    })),
  ];
}

const bodyOf = (claim: Pick<ClaimRow, "planet_id" | "planet_type" | "moon_index">) => ({
  id: claim.planet_id,
  type: claim.planet_type,
  moonIndex: claim.moon_index,
});

const effectsOf = (claim: Parameters<typeof bodyOf>[0]) => baseEffects(planetTrait(bodyOf(claim)));

/** Running costs of extractors for one hour. */
const extractorCost = (count: number, factor: number) =>
  String(Math.round(Number(minorUnits(baseConfig.extractorHourlyCredits)) * factor) * count);

/** Operating costs of a job, rounded up to the smallest unit of the currency. */
const jobCost = (seconds: number, runs: number, factor = 1) =>
  String(
    Math.ceil(
      (Number(minorUnits(baseConfig.factoryHourlyCredits)) * seconds * runs * factor) / 3_600,
    ),
  );

const jobDurationFactor = (automation: number, engineers = 0): number =>
  staffFactor(engineers) / (1 + automation * developmentConfig.technologyBonus);

function capacityUnits(completed: readonly ModuleRow[], factor: number): number {
  if (!completed.some((module) => module.kind === "core")) return 0;
  const storages = completed.filter((module) => module.kind === "storage").length;
  return Math.round(
    (baseConfig.coreStorageUnits + storages * baseConfig.storageModuleUnits) * factor,
  );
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
  (BigInt(Math.round(credits)) * 10n ** BigInt(tradeConfig.currency.fractionDigits)).toString();
