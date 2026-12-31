import type { Sql, TransactionSql } from "postgres";
import {
  blueprintPrice,
  blueprintRecipes,
  blueprintsAt,
  qualityConfig,
  type BlueprintRecipe,
} from "../crafting/blueprints.js";
import { levelCost } from "../crews/technology.js";
import { AppError } from "../errors.js";
import type { FactionService } from "../factions/service.js";
import type { InventoryService } from "../inventory/service.js";
import { tradeConfig, type TradeService } from "../market/trade.js";
import type { SystemLocation } from "../navigation/travel.js";
import {
  personalLevels,
  personalTechnologies,
  personalTechnologyIds,
  researchBranches,
  researchConfig,
  type PersonalTechnologyId,
  type ResearchBranch,
} from "./network.js";

interface ResearchRow {
  player_id: string;
  technology: PersonalTechnologyId;
  level: number;
  started_at: Date | string;
  finishes_at: Date | string;
}

const minorUnits = (credits: number) =>
  String(Math.round(credits * 10 ** tradeConfig.currency.fractionDigits));
const iso = (value: Date | string) => new Date(value).toISOString();

/** Research of single players and the blueprints they learn. */
export class ResearchService {
  constructor(
    private readonly sql: Sql,
    private readonly inventory: InventoryService,
    private readonly trade: TradeService,
    private readonly factions: FactionService,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async overview(playerId: string) {
    await this.settle();
    const market = await this.trade.overview(playerId);
    const levels = await personalLevels(this.sql, playerId);
    const focus = await this.focus(this.sql, playerId);
    const [running] = await this.sql<ResearchRow[]>`SELECT * FROM player_research
      WHERE player_id = ${playerId}::uuid AND NOT completed`;
    const learned = await this.sql<Array<{ recipe_id: string }>>`
      SELECT recipe_id FROM player_blueprints WHERE player_id = ${playerId}::uuid`;
    const known = new Set(learned.map((row) => row.recipe_id));
    const points = await this.factions.reputations(playerId);
    const names = new Map(market.items.map((item) => [item.id, item.name]));
    const nameOf = (itemId: string) => names.get(itemId) ?? itemId;
    const view = (recipe: BlueprintRecipe) => ({
      recipeId: recipe.id,
      itemName: nameOf(recipe.itemId),
      rarity: recipe.rarity,
      known: known.has(recipe.id),
    });
    const stations = await Promise.all(
      market.stations.filter(isNpc).map(async (station) => {
        const location = await this.locationOf(this.sql, station.systemId, playerId);
        const faction = location && (await this.factions.controller(location));
        return {
          id: station.id,
          name: station.name,
          factionName: station.factionName,
          offers: blueprintsAt(station.systemId).map((recipe) => {
            const required = qualityConfig.blueprintReputation[recipe.rarity];
            return {
              ...view(recipe),
              priceMinorUnits: minorUnits(blueprintPrice(recipe)),
              requiredReputation: required,
              trusted: (faction ? (points.get(faction.id) ?? 0) : 0) >= required,
            };
          }),
          containerIds: station.containerIds,
        };
      }),
    );
    return {
      serverTime: this.now().toISOString(),
      currency: market.currency,
      balanceMinorUnits: market.balanceMinorUnits,
      focus,
      branches: researchBranches,
      running: running
        ? {
            technology: running.technology,
            level: running.level,
            startedAt: iso(running.started_at),
            finishesAt: iso(running.finishes_at),
          }
        : null,
      technologies: personalTechnologyIds.map((id) => {
        const { branch, requires } = personalTechnologies[id];
        const cost = this.cost(id, levels[id] + 1, focus);
        return {
          id,
          branch,
          level: levels[id],
          requires: Object.entries(requires).map(([technology, level]) => ({
            id: technology as PersonalTechnologyId,
            level,
            met: levels[technology as PersonalTechnologyId] >= level,
          })),
          next: {
            creditsMinorUnits: minorUnits(cost.credits),
            seconds: cost.seconds,
            materials: Object.entries(cost.materials).map(([itemId, quantity]) => ({
              itemId,
              name: nameOf(itemId),
              quantity,
            })),
          },
        };
      }),
      blueprints: blueprintRecipes.filter((recipe) => known.has(recipe.id)).map(view),
      holds: market.containers
        .filter((container) => container.ownerType === "ship")
        .map((container) => {
          const stock: Record<string, number> = {};
          for (const stack of container.stacks) {
            stock[stack.itemId] = (stock[stack.itemId] ?? 0) + stack.quantity;
          }
          const station = stations.find((entry) => entry.containerIds.includes(container.id));
          return {
            shipId: container.ownerId,
            name: container.name,
            stock,
            blueprints: blueprintRecipes
              .filter((recipe) => stock[recipe.blueprintId])
              .map((recipe) => view(recipe)),
            stationId: station?.id ?? null,
          };
        }),
      stations: stations.map(({ id, name, factionName, offers }) => ({
        id,
        name,
        factionName,
        offers,
      })),
    };
  }

  /** The field in which this player researches faster. Other fields take longer. */
  async specialize(playerId: string, branch: string): Promise<void> {
    if (!researchBranches.includes(branch as ResearchBranch)) {
      throw new AppError("Invalid field of research", 400, "VALIDATION_FAILED");
    }
    await this.settle();
    await this.sql.begin(async (tx) => {
      await this.lockPlayer(tx, playerId);
      if ((await this.focus(tx, playerId)) === branch) return;
      await this.assertIdle(tx, playerId);
      await tx`INSERT INTO player_research_focus (player_id, branch)
        VALUES (${playerId}::uuid, ${branch})
        ON CONFLICT (player_id) DO UPDATE SET branch = excluded.branch`;
    });
  }

  /** Materials come from the hold of one ship. A player researches one thing at a time. */
  async start(input: {
    readonly playerId: string;
    readonly technology: string;
    readonly shipId: string;
    readonly idempotencyKey: string;
  }): Promise<void> {
    const { playerId, idempotencyKey } = input;
    const technology = personalTechnologyIds.find((id) => id === input.technology);
    if (!technology) throw new AppError("Technology not found", 404, "TECHNOLOGY_NOT_FOUND");
    await this.settle();
    const { containers } = await this.trade.overview(playerId);
    const hold = containers.find(
      (entry) => entry.ownerType === "ship" && entry.ownerId === input.shipId,
    );
    if (!hold) throw new AppError("Ship not found", 404, "SHIP_NOT_FOUND");
    await this.sql.begin(async (tx) => {
      await this.lockPlayer(tx, playerId);
      const [previous] = await tx<ResearchRow[]>`SELECT * FROM player_research
        WHERE idempotency_key = ${idempotencyKey}`;
      if (previous) {
        if (previous.player_id === playerId && previous.technology === technology) return;
        throw new AppError(
          "Idempotency key was already used for a different operation",
          409,
          "IDEMPOTENCY_CONFLICT",
        );
      }
      await this.assertIdle(tx, playerId);
      const levels = await personalLevels(tx, playerId);
      const requires = Object.entries(personalTechnologies[technology].requires);
      if (requires.some(([id, level]) => levels[id as PersonalTechnologyId] < level)) {
        throw new AppError("Another technology is required first", 409, "TECHNOLOGY_REQUIRED");
      }
      const level = levels[technology] + 1;
      const cost = this.cost(technology, level, await this.focus(tx, playerId));
      const key = `research:${technology}:${level}:${playerId}`;
      for (const [itemId, quantity] of Object.entries(cost.materials)) {
        const taken = await this.inventory.take(tx, {
          containerId: hold.id,
          actor: { type: "player", id: playerId },
          itemId,
          quantity,
          operationKey: `${key}:${itemId}`,
          personal: true,
          eventType: "items.consumed",
          metadata: { technology, level },
        });
        if (!taken) {
          throw new AppError("The ship's hold lacks materials", 409, "INSUFFICIENT_ITEMS");
        }
      }
      await this.trade.charge(tx, playerId, minorUnits(cost.credits), key);
      const startedAt = this.now();
      await tx`INSERT INTO player_research
        (player_id, technology, level, idempotency_key, started_at, finishes_at)
        VALUES (${playerId}::uuid, ${technology}, ${level}, ${idempotencyKey},
          ${startedAt.toISOString()},
          ${new Date(startedAt.getTime() + cost.seconds * 1_000).toISOString()})`;
    });
  }

  /** Uses up a blueprint from the hold. Its owner knows the recipe from then on. */
  async learn(playerId: string, shipId: string, recipeId: string): Promise<void> {
    const recipe = this.recipe(recipeId);
    const { containers } = await this.trade.overview(playerId);
    const hold = containers.find((entry) => entry.ownerType === "ship" && entry.ownerId === shipId);
    if (!hold) throw new AppError("Ship not found", 404, "SHIP_NOT_FOUND");
    await this.sql.begin(async (tx) => {
      await this.lockPlayer(tx, playerId);
      const learned = await tx`INSERT INTO player_blueprints (player_id, recipe_id, learned_at)
        VALUES (${playerId}::uuid, ${recipe.id}, ${this.now().toISOString()})
        ON CONFLICT DO NOTHING RETURNING recipe_id`;
      // Nobody loses a second copy. It can still be sold.
      if (learned.length === 0) return;
      const taken = await this.inventory.take(tx, {
        containerId: hold.id,
        actor: { type: "player", id: playerId },
        itemId: recipe.blueprintId,
        quantity: 1,
        operationKey: `blueprint:${recipe.id}:${playerId}`,
        eventType: "blueprint.learned",
        personal: true,
        metadata: { recipeId: recipe.id },
      });
      if (!taken) {
        throw new AppError("The blueprint is not in the ship's hold", 409, "INSUFFICIENT_ITEMS");
      }
    });
  }

  /** Buys a blueprint from the station where the ship is docked. */
  async buyBlueprint(input: {
    readonly playerId: string;
    readonly shipId: string;
    readonly recipeId: string;
    readonly idempotencyKey: string;
  }): Promise<void> {
    const { playerId, shipId } = input;
    const recipe = this.recipe(input.recipeId);
    const { containers, stations } = await this.trade.overview(playerId);
    const hold = containers.find((entry) => entry.ownerType === "ship" && entry.ownerId === shipId);
    if (!hold) throw new AppError("Ship not found", 404, "SHIP_NOT_FOUND");
    const station = stations.filter(isNpc).find((entry) => entry.containerIds.includes(hold.id));
    if (!station) throw notDocked();
    if (!blueprintsAt(station.systemId).includes(recipe)) {
      throw new AppError("The station does not offer this blueprint", 404, "BLUEPRINT_NOT_FOUND");
    }
    const key = `${input.idempotencyKey}:blueprint:${recipe.id}`;
    await this.sql.begin(async (tx) => {
      await this.lockPlayer(tx, playerId);
      const [replayed] = await tx`SELECT 1 FROM money_operations WHERE idempotency_key = ${key}`;
      if (replayed) return;
      const [position] = await tx<Array<{ location: SystemLocation }>>`
        SELECT location FROM ship_positions WHERE ship_id = ${shipId}
          AND location->>'systemId' = ${station.systemId}
          AND NOT EXISTS (SELECT 1 FROM ship_trips
            WHERE ship_id = ${shipId} AND status IN ('running', 'paused'))`;
      if (!position) throw notDocked();
      const faction = await this.factions.controller(position.location, tx);
      const points = (await this.factions.reputations(playerId, tx)).get(faction.id) ?? 0;
      if (points < qualityConfig.blueprintReputation[recipe.rarity]) {
        throw new AppError("The faction does not trust you enough", 403, "REPUTATION_REQUIRED");
      }
      const stored = await this.inventory.addFitting(tx, {
        containerId: hold.id,
        actor: { type: "player", id: playerId },
        itemId: recipe.blueprintId,
        quantity: 1,
        operationKey: key,
        eventType: "blueprint.purchased",
        metadata: { recipeId: recipe.id, stationId: station.id },
      });
      if (stored !== 1) {
        throw new AppError("Not enough room in the ship's hold", 409, "CAPACITY_EXCEEDED");
      }
      await this.trade.charge(tx, playerId, minorUnits(blueprintPrice(recipe)), key);
    });
  }

  /** Completes due research and tells the players. */
  async settle(): Promise<void> {
    const now = this.now().toISOString();
    await this.sql`WITH finished AS (
        UPDATE player_research SET completed = true
        WHERE NOT completed AND finishes_at <= ${now}
        RETURNING player_id, technology, level, finishes_at
      )
      INSERT INTO world_events
        (aggregate_type, aggregate_id, event_type, payload, idempotency_key, occurred_at)
      SELECT 'player', player_id::text, 'research.finished',
        jsonb_build_object('technology', technology, 'level', level),
        'research.finished:' || player_id || ':' || technology || ':' || level, finishes_at
      FROM finished ON CONFLICT (idempotency_key) DO NOTHING`;
  }

  private cost(technology: PersonalTechnologyId, level: number, focus: ResearchBranch | null) {
    const { branch, cost } = personalTechnologies[technology];
    const total = levelCost(cost, level);
    const { focusFactor, otherFactor } = researchConfig;
    const factor = focus === null ? 1 : focus === branch ? focusFactor : otherFactor;
    return { ...total, seconds: Math.ceil(total.seconds * factor) };
  }

  private async focus(sql: Sql | TransactionSql, playerId: string): Promise<ResearchBranch | null> {
    const [row] = await sql<Array<{ branch: ResearchBranch }>>`SELECT branch
      FROM player_research_focus WHERE player_id = ${playerId}::uuid`;
    return row?.branch ?? null;
  }

  private async assertIdle(tx: TransactionSql, playerId: string): Promise<void> {
    const [running] = await tx`SELECT 1 FROM player_research
      WHERE player_id = ${playerId}::uuid AND NOT completed`;
    if (running) throw new AppError("Your research is still running", 409, "RESEARCH_RUNNING");
  }

  private recipe(id: string): BlueprintRecipe {
    const recipe = blueprintRecipes.find((entry) => entry.id === id);
    if (!recipe) throw new AppError("Blueprint not found", 404, "BLUEPRINT_NOT_FOUND");
    return recipe;
  }

  private async locationOf(sql: Sql, systemId: string, playerId: string) {
    const [row] = await sql<Array<{ location: SystemLocation }>>`SELECT location
      FROM ship_positions WHERE player_id = ${playerId}
        AND location->>'systemId' = ${systemId} LIMIT 1`;
    return row?.location;
  }

  private async lockPlayer(tx: TransactionSql, playerId: string): Promise<void> {
    await tx`SELECT 1 FROM player_states WHERE player_id = ${playerId} FOR UPDATE`;
  }
}

function notDocked(): AppError {
  return new AppError("Your ship must be docked at a trading station", 409, "NOT_DOCKED");
}

/** Markets of bases sell no blueprints. */
const isNpc = (station: { readonly operatorType: string }) => station.operatorType === "npc";
