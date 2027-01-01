import { randomUUID } from "node:crypto";
import { planCrafting } from "../../shared/crafting.js";
import type { Sql } from "postgres";
import { quicker } from "../crews/technology.js";
import { AppError } from "../errors.js";
import type { InventoryService } from "../inventory/service.js";
import type { PlayerStorageService } from "../inventory/storage.js";
import type { TradeService } from "../market/trade.js";
import type { ManagedShip, PersonalShipService } from "../ships/service.js";
import {
  effectiveLevels,
  milestonesOf,
  personalLevels,
  researchConfig,
} from "../research/network.js";
import { secureRandom } from "../navigation/travel.js";
import { blueprintRecipes, qualityChances, rollResults } from "./blueprints.js";
import { craftingConfig, recipes, type Recipe } from "./recipes.js";
import { eachDue } from "../dueWork.js";

export type CraftingPlace = "station" | "ship";

export interface CraftingJobView {
  readonly id: string;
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
  /** Jobs that wait or run give their materials back, as far as they are not used up. */
  readonly cancellable: boolean;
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
  /** Jobs that start one after another when the running one is finished. */
  readonly waiting: readonly CraftingJobView[];
}

export interface CraftingOverview {
  readonly serverTime: string;
  readonly maxRuns: number;
  readonly maxJobs: number;
  readonly shipDurationFactor: number;
  readonly recipes: ReadonlyArray<{
    readonly id: string;
    readonly itemId: string;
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
  /** Missing in jobs from before they could be cancelled. */
  materials: Readonly<Record<string, number>> | null;
  /** Units of the wanted item. Null if there is nothing else among the results. */
  units: number | null;
}

const resultsOf = (job: JobRow) => job.results ?? [{ itemId: job.item_id, quantity: job.quantity }];
const refinedUnits = (job: JobRow) =>
  resultsOf(job)
    .filter((entry) => entry.itemId.startsWith(job.item_id + "."))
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
    const jobs = await this.sql<JobRow[]>`SELECT * FROM crafting_jobs
      WHERE player_id = ${playerId} AND status = 'running' ORDER BY started_at, id`;
    const finished = await this.sql<JobRow[]>`SELECT DISTINCT ON (ship_id) * FROM crafting_jobs
      WHERE player_id = ${playerId} AND status = 'finished' ORDER BY ship_id, started_at DESC`;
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
    const now = this.now();
    const toView = (job: JobRow): CraftingJobView => ({
      id: job.id,
      recipeId: job.recipe_id,
      itemName: nameOf(job.item_id),
      place: job.place,
      quantity: job.units ?? job.quantity,
      delivered: Math.min(job.delivered, job.units ?? job.quantity),
      status: job.status,
      refined: job.status === "finished" ? refinedUnits(job) : 0,
      startedAt: new Date(job.started_at).toISOString(),
      finishesAt: new Date(job.finishes_at).toISOString(),
      cancellable:
        job.status === "running" && job.materials !== null && new Date(job.finishes_at) > now,
    });
    const used = new Set(available.flatMap((recipe) => Object.keys(recipe.materials)));
    const own = await personalLevels(this.sql, playerId);
    return {
      serverTime: this.now().toISOString(),
      ...limitsOf(own),
      shipDurationFactor: craftingConfig.shipDurationFactor,
      chances: qualityChances(own.precision),
      recipes: available.map((recipe) => ({
        blueprint: recipe.blueprint,
        id: recipe.id,
        itemId: recipe.itemId,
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
        const queue = jobs.filter((entry) => entry.ship_id === ship.id);
        const job = queue[0] ?? finished.find((entry) => entry.ship_id === ship.id);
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
          job: job ? toView(job) : null,
          waiting: queue.slice(1).map(toView),
        };
      }),
    };
  }

  /**
   * Takes the materials from the ship's hold and starts the job in one transaction. While another
   * job is running, the new one waits for it.
   */
  async start(input: {
    readonly playerId: string;
    readonly shipId: string;
    readonly recipeId: string;
    readonly place: CraftingPlace;
    readonly runs: number;
    /** Also makes the parts that are missing in the hold. */
    readonly withParts?: boolean;
    readonly idempotencyKey: string;
  }): Promise<void> {
    const { playerId, shipId, place, runs, idempotencyKey } = input;
    const common = recipes.find((entry) => entry.id === input.recipeId);
    const recipe = common ?? blueprintRecipes.find((entry) => entry.id === input.recipeId);
    if (!recipe) throw new AppError("Recipe not found", 404, "RECIPE_NOT_FOUND");
    if (!Number.isInteger(runs) || runs < 1) {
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
    const limits = limitsOf(await personalLevels(this.sql, playerId));
    if (runs > limits.maxRuns) throw new AppError("Invalid quantity", 400, "VALIDATION_FAILED");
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
          (previous.units ?? previous.quantity) === quantity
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
      const [queue] = await tx<Array<{ count: number; free_at: Date | string | null }>>`
        SELECT count(*)::int AS count, max(finishes_at) AS free_at FROM crafting_jobs
        WHERE ship_id = ${shipId} AND status = 'running'`;
      if (queue!.count >= limits.maxJobs) {
        throw new AppError("Too many jobs are waiting", 409, "SHIP_BUSY");
      }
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
      const stacks = await tx<Array<{ item_id: string; quantity: number }>>`
        SELECT item_id, sum(quantity)::int AS quantity FROM inventory_stacks
        WHERE container_id = ${holdId}::uuid AND attributes = '{}'::jsonb GROUP BY item_id`;
      const levels = await effectiveLevels(tx, { type: "player", id: playerId });
      const timed = (entry: Recipe) => ({
        ...entry,
        seconds: quicker(entry.seconds, levels.materials),
      });
      const plan = planCrafting(
        timed(recipe),
        runs,
        Object.fromEntries(stacks.map((stack) => [stack.item_id, stack.quantity])),
        input.withParts ? recipes.map(timed) : [],
      );
      if (Object.keys(plan.missing).length > 0) {
        throw new AppError("The ship's hold lacks materials", 409, "INSUFFICIENT_ITEMS");
      }
      for (const [itemId, count] of Object.entries(plan.leftovers)) {
        results.push({ itemId, quantity: count });
      }
      const id = randomUUID();
      for (const [itemId, needed] of Object.entries(plan.materials)) {
        const taken = await this.inventory.take(tx, {
          containerId: holdId,
          actor: { type: "player", id: playerId },
          itemId,
          quantity: needed,
          operationKey: `crafting:${id}:${itemId}`,
          eventType: "items.consumed",
          metadata: { jobId: id, recipeId: recipe.id },
        });
        if (!taken) {
          throw new AppError("The ship's hold lacks materials", 409, "INSUFFICIENT_ITEMS");
        }
      }
      const startedAt = new Date(
        Math.max(this.now().getTime(), queue!.free_at ? new Date(queue!.free_at).getTime() : 0),
      );
      const factor = place === "ship" ? craftingConfig.shipDurationFactor : stationFactor;
      const finishesAt = new Date(startedAt.getTime() + plan.seconds * factor * 1_000);
      await tx`INSERT INTO crafting_jobs
        (id, idempotency_key, player_id, ship_id, recipe_id, place, item_id, quantity,
         started_at, finishes_at, results, materials, units)
        VALUES (${id}::uuid, ${idempotencyKey}, ${playerId}, ${shipId}, ${recipe.id}, ${place},
          ${recipe.itemId}, ${results.reduce((sum, entry) => sum + entry.quantity, 0)}, ${startedAt.toISOString()}, ${finishesAt.toISOString()},
          ${JSON.stringify(results)}::text::jsonb, ${JSON.stringify(plan.materials)}::text::jsonb,
          ${quantity})`;
    });
  }

  /**
   * Ends a job early. A waiting job returns all its materials, a running one the share that belongs
   * to the remaining time. Later jobs move forward.
   */
  async cancel(playerId: string, jobId: string): Promise<void> {
    await this.settle(playerId);
    const [found] = await this.sql<Array<{ ship_id: string }>>`SELECT ship_id FROM crafting_jobs
      WHERE id = ${jobId}::uuid AND player_id = ${playerId}`;
    // It may have been cancelled a moment ago.
    if (!found) return;
    const holdId = await this.hold(playerId, found.ship_id);
    if (!holdId) throw new AppError("Ship not found", 404, "SHIP_NOT_FOUND");
    await this.sql.begin(async (tx) => {
      await tx`SELECT 1 FROM player_states WHERE player_id = ${playerId} FOR UPDATE`;
      const [job] = await tx<JobRow[]>`SELECT * FROM crafting_jobs
        WHERE id = ${jobId}::uuid AND player_id = ${playerId} FOR UPDATE`;
      if (!job) return;
      const now = this.now().getTime();
      const begin = Math.max(now, new Date(job.started_at).getTime());
      const end = new Date(job.finishes_at).getTime();
      if (job.status !== "running" || job.materials === null || end <= now) {
        throw new AppError("This job cannot be cancelled any more", 409, "JOB_FINISHED");
      }
      const share = (end - begin) / Math.max(1, end - new Date(job.started_at).getTime());
      for (const [itemId, used] of Object.entries(job.materials)) {
        const quantity = Math.floor(used * share + 1e-9);
        if (quantity === 0) continue;
        const stored = await this.inventory.addFitting(tx, {
          containerId: holdId,
          actor: { type: "player", id: playerId },
          itemId,
          quantity,
          operationKey: `crafting:${jobId}:back:${itemId}`,
          eventType: "items.returned",
          metadata: { jobId, recipeId: job.recipe_id },
        });
        if (stored < quantity) {
          throw new AppError("Not enough room in the ship's hold", 409, "CAPACITY_EXCEEDED");
        }
      }
      await tx`DELETE FROM crafting_jobs WHERE id = ${jobId}::uuid`;
      await tx`UPDATE crafting_jobs SET
          started_at = started_at - make_interval(secs => ${(end - begin) / 1_000}),
          finishes_at = finishes_at - make_interval(secs => ${(end - begin) / 1_000})
        WHERE ship_id = ${job.ship_id} AND status = 'running'
          AND started_at >= ${new Date(end).toISOString()}`;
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
            'quantity', ${job.units ?? job.quantity}::int, 'refined', ${refinedUnits(job)}::int),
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

/** Milestones in the own research allow larger series and longer queues. */
const limitsOf = (levels: { readonly materials: number; readonly precision: number }) => {
  const { craftingJobs, craftingRuns } = researchConfig.milestones;
  return {
    maxRuns: craftingConfig.maxRuns + milestonesOf(levels.precision) * craftingRuns,
    maxJobs: craftingConfig.maxJobs + milestonesOf(levels.materials) * craftingJobs,
  };
};
