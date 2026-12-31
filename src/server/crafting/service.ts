import { randomUUID } from "node:crypto";
import type { Sql } from "postgres";
import { quicker } from "../crews/technology.js";
import { AppError } from "../errors.js";
import type { InventoryService } from "../inventory/service.js";
import type { PlayerStorageService } from "../inventory/storage.js";
import type { TradeService } from "../market/trade.js";
import type { ManagedShip, PersonalShipService } from "../ships/service.js";
import { effectiveLevels, personalLevels } from "../research/network.js";
import { secureRandom } from "../navigation/travel.js";
import { blueprintRecipes, qualityChances, rollResults } from "./blueprints.js";
import { craftingConfig, recipes } from "./recipes.js";
import { eachDue } from "../dueWork.js";

export type CraftingPlace = "station" | "ship";

export interface CraftingJobView {
  readonly recipeId: string;
  readonly itemName: string;
  readonly place: CraftingPlace;
  readonly quantity: number;
  readonly delivered: number;
  readonly status: "running" | "finished";
  readonly startedAt: string;
  readonly finishesAt: string;
  /** Units of better quality, once the job is finished. */
  readonly refined: number;
}

export interface CraftingShipView {
  readonly shipId: string;
  /** Where this ship can craft right now. */
  readonly places: readonly CraftingPlace[];
  /** Share of the usual time at the station where the ship is docked. */
  readonly stationDurationFactor: number;
  /** Items in the hold that recipes can use. */
  readonly materials: Readonly<Record<string, number>>;
  /** Running job, otherwise the most recent one. */
  readonly job: CraftingJobView | null;
}

export interface CraftingOverview {
  readonly serverTime: string;
  readonly maxRuns: number;
  readonly shipDurationFactor: number;
  readonly recipes: ReadonlyArray<{
    readonly id: string;
    readonly itemName: string;
    readonly output: number;
    readonly seconds: number;
    /** Learned from a blueprint. The result always has the named quality. */
    readonly blueprint: boolean;
    readonly materials: ReadonlyArray<{ itemId: string; name: string; quantity: number }>;
  }>;
  readonly ships: readonly CraftingShipView[];
  /** Chances of better modules with common recipes. */
  readonly chances: { readonly fine: number; readonly superior: number };
}

interface JobRow {
  id: string;
  player_id: string;
  ship_id: string;
  recipe_id: string;
  place: CraftingPlace;
  item_id: string;
  quantity: number;
  delivered: number;
  status: "running" | "finished";
  started_at: Date | string;
  finishes_at: Date | string;
  /** Missing in jobs from before qualities existed. */
  results: ReadonlyArray<{ readonly itemId: string; readonly quantity: number }> | null;
}

const resultsOf = (job: JobRow) => job.results ?? [{ itemId: job.item_id, quantity: job.quantity }];
const refinedUnits = (job: JobRow) =>
  resultsOf(job)
    .filter((entry) => entry.itemId !== job.item_id)
    .reduce((sum, entry) => sum + entry.quantity, 0);

const hasWorkshop = (ship: ManagedShip) =>
  Object.values(ship.modules).includes(craftingConfig.workshopModuleId);

/** Crafting with fixed recipes. Jobs follow persisted times, so they continue while offline. */
export class CraftingService {
  constructor(
    private readonly sql: Sql,
    private readonly ships: PersonalShipService,
    private readonly storage: PlayerStorageService,
    private readonly inventory: InventoryService,
    private readonly trade: TradeService,
    private readonly now: () => Date = () => new Date(),
    private readonly random: () => number = secureRandom,
  ) {}

  async overview(playerId: string): Promise<CraftingOverview> {
    await this.settle(playerId);
    const market = await this.trade.overview(playerId);
    const { ships } = await this.ships.overview(playerId);
    const equipped = await this.sql<Array<{ station_id: string }>>`
      SELECT station_id FROM station_services
      WHERE service_type = 'crafting' AND enabled
        AND station_id = ANY(${market.stations.map((station) => station.id)}::uuid[])`;
    const reachable = new Set(
      market.stations
        .filter((station) => equipped.some((entry) => entry.station_id === station.id))
        .flatMap((station) => station.containerIds),
    );
    const jobs = await this.sql<JobRow[]>`SELECT DISTINCT ON (ship_id) *
      FROM crafting_jobs WHERE player_id = ${playerId}
      ORDER BY ship_id, (status = 'running') DESC, started_at DESC`;
    const levels = await effectiveLevels(this.sql, { type: "player", id: playerId });
    const names = new Map(market.items.map((item) => [item.id, item.name]));
    const nameOf = (itemId: string) => names.get(itemId) ?? itemId;
    const known = await this.sql<Array<{ recipe_id: string }>>`
      SELECT recipe_id FROM player_blueprints WHERE player_id = ${playerId}::uuid`;
    const available = [
      ...recipes.map((recipe) => ({ ...recipe, blueprint: false })),
      ...blueprintRecipes
        .filter((recipe) => known.some((row) => row.recipe_id === recipe.id))
        .map((recipe) => ({ ...recipe, blueprint: true })),
    ];
    const used = new Set(available.flatMap((recipe) => Object.keys(recipe.materials)));
    return {
      serverTime: this.now().toISOString(),
      maxRuns: craftingConfig.maxRuns,
      shipDurationFactor: craftingConfig.shipDurationFactor,
      chances: qualityChances((await personalLevels(this.sql, playerId)).precision),
      recipes: available.map((recipe) => ({
        blueprint: recipe.blueprint,
        id: recipe.id,
        itemName: nameOf(recipe.itemId),
        output: recipe.output,
        seconds: quicker(recipe.seconds, levels.materials),
        materials: Object.entries(recipe.materials).map(([itemId, quantity]) => ({
          itemId,
          name: nameOf(itemId),
          quantity,
        })),
      })),
      ships: ships.map((ship) => {
        const hold = market.containers.find(
          (entry) => entry.ownerType === "ship" && entry.ownerId === ship.id,
        );
        const materials: Record<string, number> = {};
        for (const stack of hold?.stacks ?? []) {
          if (!used.has(stack.itemId)) continue;
          materials[stack.itemId] = (materials[stack.itemId] ?? 0) + stack.quantity;
        }
        const job = jobs.find((entry) => entry.ship_id === ship.id);
        return {
          shipId: ship.id,
          places: [
            ...(hold && reachable.has(hold.id) ? (["station"] as const) : []),
            ...(hasWorkshop(ship) ? (["ship"] as const) : []),
          ],
          materials,
          stationDurationFactor:
            market.stations.find(
              (station) => station.kind && hold && station.containerIds.includes(hold.id),
            )?.kind?.craftingTimeFactor ?? 1,
          job: job
            ? {
                recipeId: job.recipe_id,
                itemName: nameOf(job.item_id),
                place: job.place,
                quantity: job.quantity,
                delivered: job.delivered,
                status: job.status,
                refined: job.status === "finished" ? refinedUnits(job) : 0,
                startedAt: new Date(job.started_at).toISOString(),
                finishesAt: new Date(job.finishes_at).toISOString(),
              }
            : null,
        };
      }),
    };
  }

  /** Takes the materials from the ship's hold and starts the job in one transaction. */
  async start(input: {
    readonly playerId: string;
    readonly shipId: string;
    readonly recipeId: string;
    readonly place: CraftingPlace;
    readonly runs: number;
    readonly idempotencyKey: string;
  }): Promise<void> {
    const { playerId, shipId, place, runs, idempotencyKey } = input;
    const common = recipes.find((entry) => entry.id === input.recipeId);
    const recipe = common ?? blueprintRecipes.find((entry) => entry.id === input.recipeId);
    if (!recipe) throw new AppError("Recipe not found", 404, "RECIPE_NOT_FOUND");
    if (!Number.isInteger(runs) || runs < 1 || runs > craftingConfig.maxRuns) {
      throw new AppError("Invalid quantity", 400, "VALIDATION_FAILED");
    }
    if (place !== "station" && place !== "ship") {
      throw new AppError("Invalid place", 400, "VALIDATION_FAILED");
    }
    // Completes due jobs and journeys and opens the station of the system on a first visit.
    const { ships } = await this.overview(playerId);
    const stationFactor =
      ships.find((entry) => entry.shipId === shipId)?.stationDurationFactor ?? 1;
    const holdId = await this.hold(playerId, shipId);
    if (!holdId) throw new AppError("Ship not found", 404, "SHIP_NOT_FOUND");
    const quantity = recipe.output * runs;
    await this.sql.begin(async (tx) => {
      // Journeys, refits and sales lock the same row.
      const [player] = await tx<Array<{ state: { ships: ManagedShip[] } }>>`
        SELECT state FROM player_states WHERE player_id = ${playerId} FOR UPDATE`;
      const [previous] = await tx<JobRow[]>`SELECT * FROM crafting_jobs
        WHERE idempotency_key = ${idempotencyKey}`;
      if (previous) {
        if (
          previous.player_id === playerId &&
          previous.ship_id === shipId &&
          previous.recipe_id === recipe.id &&
          previous.place === place &&
          previous.quantity === quantity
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
      const [running] = await tx`SELECT 1 FROM crafting_jobs
        WHERE ship_id = ${shipId} AND status = 'running'`;
      if (running) throw new AppError("The ship is already crafting", 409, "SHIP_BUSY");
      if (place === "ship" && !hasWorkshop(ship)) {
        throw new AppError("A workshop module is required", 409, "MODULE_REQUIRED");
      }
      if (place === "station") {
        const [station] = await tx`SELECT 1 FROM ship_positions position
          JOIN stations station ON station.system_id = position.location->>'systemId'
            AND station.status = 'operational'
          JOIN station_services service ON service.station_id = station.id
            AND service.service_type = 'crafting' AND service.enabled
          WHERE position.ship_id = ${shipId} AND NOT EXISTS (SELECT 1 FROM ship_trips
            WHERE ship_id = ${shipId} AND status IN ('running', 'paused'))`;
        if (!station) {
          throw new AppError("Your ship must be docked at this station", 409, "NOT_DOCKED");
        }
      }
      if (!common) {
        const [known] = await tx`SELECT 1 FROM player_blueprints
          WHERE player_id = ${playerId}::uuid AND recipe_id = ${recipe.id}`;
        if (!known) throw new AppError("A blueprint is required", 409, "BLUEPRINT_REQUIRED");
      }
      const { precision } = await personalLevels(tx, playerId);
      const results = common
        ? rollResults(common, quantity, precision, this.random)
        : [{ itemId: recipe.itemId, quantity }];
      const id = randomUUID();
      for (const [itemId, needed] of Object.entries(recipe.materials)) {
        const taken = await this.inventory.take(tx, {
          containerId: holdId,
          actor: { type: "player", id: playerId },
          itemId,
          quantity: needed * runs,
          operationKey: `crafting:${id}:${itemId}`,
          eventType: "items.consumed",
          metadata: { jobId: id, recipeId: recipe.id },
        });
        if (!taken) {
          throw new AppError("The ship's hold lacks materials", 409, "INSUFFICIENT_ITEMS");
        }
      }
      const startedAt = this.now();
      const levels = await effectiveLevels(tx, { type: "player", id: playerId });
      const seconds = quicker(recipe.seconds, levels.materials);
      const factor = place === "ship" ? craftingConfig.shipDurationFactor : stationFactor;
      const finishesAt = new Date(startedAt.getTime() + seconds * runs * factor * 1_000);
      await tx`INSERT INTO crafting_jobs
        (id, idempotency_key, player_id, ship_id, recipe_id, place, item_id, quantity,
         started_at, finishes_at, results)
        VALUES (${id}::uuid, ${idempotencyKey}, ${playerId}, ${shipId}, ${recipe.id}, ${place},
          ${recipe.itemId}, ${quantity}, ${startedAt.toISOString()}, ${finishesAt.toISOString()},
          ${JSON.stringify(results)}::text::jsonb)`;
    });
  }

  /** Delivers finished goods into the hold. What does not fit waits until there is room. */
  async settle(playerId?: string): Promise<void> {
    const due = await this.sql<Array<{ id: string; player_id: string; ship_id: string }>>`
      SELECT id, player_id, ship_id FROM crafting_jobs
      WHERE status = 'running' AND finishes_at <= ${this.now().toISOString()}
        -- Goods aboard a crew ship without a pilot wait for the next one.
        AND NOT EXISTS (SELECT 1 FROM crew_ships crew_ship
          WHERE crew_ship.ship_id = crafting_jobs.ship_id AND crew_ship.pilot_id IS NULL)
        ${playerId === undefined ? this.sql`` : this.sql`AND player_id = ${playerId}`}
      ORDER BY finishes_at, id`;
    await eachDue(
      this.sql,
      playerId === undefined ? "crafting" : null,
      due,
      (job) => job.id,
      (job) => this.deliver(job.id, job.player_id, job.ship_id),
    );
  }

  private async deliver(id: string, playerId: string, shipId: string): Promise<void> {
    const holdId = await this.hold(playerId, shipId);
    if (!holdId) return;
    await this.sql.begin(async (tx) => {
      const [job] = await tx<JobRow[]>`SELECT * FROM crafting_jobs
        WHERE id = ${id}::uuid AND player_id = ${playerId} AND status = 'running' FOR UPDATE`;
      if (!job) return;
      let delivered = job.delivered;
      let skipped = job.delivered;
      for (const { itemId, quantity } of resultsOf(job)) {
        const before = Math.min(skipped, quantity);
        skipped -= before;
        if (before === quantity) continue;
        const stored = await this.inventory.addFitting(tx, {
          containerId: holdId,
          actor: { type: "player", id: playerId },
          itemId,
          quantity: quantity - before,
          operationKey: `crafting:${id}:out:${delivered}`,
          eventType: "items.crafted",
          metadata: { jobId: id, recipeId: job.recipe_id },
        });
        delivered += stored;
        if (stored < quantity - before) break;
      }
      if (delivered === job.delivered) return;
      const complete = delivered === job.quantity;
      await tx`UPDATE crafting_jobs SET delivered = ${delivered},
        status = ${complete ? "finished" : "running"} WHERE id = ${id}::uuid`;
      if (!complete) return;
      await tx`INSERT INTO world_events
        (aggregate_type, aggregate_id, event_type, payload, idempotency_key, occurred_at)
        SELECT 'player', ${playerId}, 'crafting.finished', jsonb_build_object(
            'shipName', (SELECT ship->>'name' FROM player_states,
              jsonb_array_elements(player_states.state->'ships') AS ship
              WHERE player_states.player_id::text = ${playerId} AND ship->>'id' = ${shipId}),
            'systemId', position.location->>'systemId',
            'systemName', position.location->>'name',
            'sector', position.location->'sector',
            'itemName', (SELECT display_name FROM item_definitions
              WHERE item_id = ${job.item_id} ORDER BY version DESC LIMIT 1),
            'quantity', ${job.quantity}::int, 'refined', ${refinedUnits(job)}::int),
          ${"crafting.finished:" + id}, ${this.now().toISOString()}
        FROM ship_positions position WHERE position.ship_id = ${shipId}
        ON CONFLICT (idempotency_key) DO NOTHING`;
    });
  }

  private async hold(playerId: string, shipId: string): Promise<string | undefined> {
    const { ships } = await this.ships.overview(playerId);
    const containers = await this.storage.list(playerId, ships);
    return containers.find((entry) => entry.ownerType === "ship" && entry.ownerId === shipId)?.id;
  }
}
