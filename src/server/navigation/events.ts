import { randomUUID } from "node:crypto";
import type { TransactionSql } from "postgres";
import type { Danger } from "../combat/rules.js";
import { AppError } from "../errors.js";
import { explorationConfig } from "../exploration/rules.js";
import type { InventoryService } from "../inventory/service.js";
import type { ManagedShip } from "../ships/service.js";
import type { GalaxyWorldService } from "../world/service.js";
import { roundFuel } from "./journey.js";
import { drawResult, isStory, pickStory, storyOf, type StoryKind } from "./stories.js";
import { distanceBetween, positionOnRoute, toLocation, type SystemLocation } from "./space.js";

type BasicKind = "trader" | "patrol" | "cargo" | "scan" | "hazard" | "discovery";
export type TripEventKind = BasicKind | StoryKind;
/** Each kind has its own choices, see `choicesOf`. */
export type TripEventChoice = string;

export interface TripEventDetail {
  readonly place?: "wreck" | "anomaly";
  readonly choice?: TripEventChoice;
  /** Which of the possible results of a decision came true. */
  readonly result?: string;
  /** Earned if positive, paid if negative. */
  readonly credits?: number;
  /** Rest of the journey in relation to the plan. */
  readonly durationFactor?: number;
  /** Fuel received if positive, used if negative. */
  readonly fuel?: number;
  /** Repaired hull if positive, damage if negative. Of all ships together. */
  readonly hull?: number;
  readonly items?: ReadonlyArray<{ readonly itemId: string; readonly quantity: number }>;
  /** Scanned system. */
  readonly systemName?: string;
}

export interface TripEventRow {
  id: string;
  trip_id: string;
  kind: TripEventKind;
  status: "planned" | "waiting" | "done" | "skipped";
  detail: TripEventDetail;
  happens_at: Date | string;
}

/** Provisional balancing values (roadmap section 23). All tuning of travel events belongs here. */
export const tripEventConfig = {
  /** Chance per 100 light units and per hour of a section. */
  chancePerStep: 0.12,
  from: 0.1,
  to: 0.9,
  /** Relative frequency by the danger at the destination. */
  weights: {
    secure: { trader: 5, patrol: 4, cargo: 1, hazard: 0, discovery: 0, story: 6 },
    guarded: { trader: 3, patrol: 2, cargo: 2, hazard: 1, discovery: 1, story: 7 },
    dangerous: { trader: 1, patrol: 0, cargo: 2, hazard: 3, discovery: 3, story: 8 },
  },
  traderFuel: 5,
  patrolRepair: 10,
  cargo: { itemId: "component.metal-plate", min: 1, max: 3 },
  hazardDamage: { min: 10, max: 25 },
  /** A deep scanner finds a better way through a debris field. */
  scannerDamageFactor: 0.5,
  detourFactor: 1.3,
  investigationFuel: 2,
  wreck: [
    { itemId: "component.metal-plate", min: 2, max: 6 },
    { itemId: "component.circuit", min: 1, max: 1 },
  ],
  anomaly: [{ itemId: "resource.crystal", min: 1, max: 3 }],
  /** Share of the discoveries that are anomalies, if a ship has a deep scanner. */
  anomalyShare: 0.5,
  scanFuel: 1,
  /** Distance in light units that a deep scanner covers from the middle of a section. */
  scanReach: 60,
} as const;

/** The last choice is the careful one. */
export function choicesOf(kind: TripEventKind): readonly TripEventChoice[] {
  if (isStory(kind)) return Object.keys(storyOf(kind));
  if (kind === "hazard") return ["through", "detour"];
  return kind === "discovery" ? ["investigate", "ignore"] : [];
}

/** What players see before they decide. */
export const choicesWithCosts = (kind: TripEventKind) =>
  choicesOf(kind).map((id) => {
    const cost = isStory(kind)
      ? storyOf(kind)[id]!.cost
      : id === "investigate"
        ? { fuel: tripEventConfig.investigationFuel }
        : undefined;
    return { id, fuel: cost?.fuel ?? 0, credits: cost?.credits ?? 0 };
  });

type RandomKind = Exclude<BasicKind, "scan"> | "story";

export function eventChance(distance: number, hours: number): number {
  return 1 - (1 - tripEventConfig.chancePerStep) ** (distance / 100 + hours);
}

export function pickEvent(danger: Danger, random: number): RandomKind {
  const weights = Object.entries(tripEventConfig.weights[danger]) as Array<[RandomKind, number]>;
  let rest = random * weights.reduce((sum, [, weight]) => sum + weight, 0);
  for (const [kind, weight] of weights) {
    rest -= weight;
    if (rest < 0) return kind;
  }
  return "trader";
}

const hasScanner = (ships: readonly ManagedShip[]) =>
  ships.find((ship) => ship.modules.utility === explorationConfig.scannerModuleId);

interface EventTrip {
  readonly id: string;
  readonly player_id: string;
  readonly origin: SystemLocation;
  readonly destination: SystemLocation;
  readonly route: { readonly distance: number };
  readonly started_at: Date | string;
  readonly arrives_at: Date | string;
}

export interface EventResult {
  readonly ships: readonly ManagedShip[];
  /** Stretches the rest of the journey. */
  readonly factor: number;
}

/** Plans and resolves what ships meet on the way. The caller holds the lock on the player. */
export class TripEvents {
  /** Pays the player, or takes money if the amount is negative. False if there is no wallet. */
  pay:
    | ((tx: TransactionSql, playerId: string, credits: number, key: string) => Promise<boolean>)
    | null = null;

  constructor(
    private readonly galaxy: GalaxyWorldService,
    private readonly inventory: InventoryService,
    /** Between 0 and 1, like Math.random. */
    private readonly random: () => number,
  ) {}

  /** Decided at departure and hidden until it happens. */
  async plan(
    tx: TransactionSql,
    trip: EventTrip,
    ships: readonly ManagedShip[],
    danger: Danger,
  ): Promise<void> {
    const start = new Date(trip.started_at).getTime();
    const duration = new Date(trip.arrives_at).getTime() - start;
    const add = (kind: TripEventKind, progress: number, detail: TripEventDetail) =>
      tx`INSERT INTO trip_events (id, trip_id, kind, detail, happens_at)
        VALUES (${randomUUID()}::uuid, ${trip.id}::uuid, ${kind},
          ${JSON.stringify(detail)}::text::jsonb,
          ${new Date(start + duration * progress).toISOString()})`;
    if (this.random() < eventChance(trip.route.distance, duration / 3_600_000)) {
      const picked = pickEvent(danger, this.random());
      const kind =
        picked === "story"
          ? ((await this.sequel(tx, trip.player_id)) ?? pickStory(danger, this.random()))
          : picked;
      const { from, to } = tripEventConfig;
      // Anomalies are invisible without a deep scanner.
      const place =
        hasScanner(ships) && this.random() < tripEventConfig.anomalyShare ? "anomaly" : "wreck";
      await add(kind, from + this.random() * (to - from), kind === "discovery" ? { place } : {});
    }
    if (hasScanner(ships)) await add("scan", 0.5, {});
  }

  /** Handles a due event. Returns null if the ships have to wait for a decision. */
  async happen(
    tx: TransactionSql,
    playerId: string,
    event: TripEventRow,
    trip: EventTrip,
    ships: readonly ManagedShip[],
  ): Promise<EventResult | null> {
    if (choicesOf(event.kind).length > 0) {
      await tx`UPDATE trip_events SET status = 'waiting' WHERE id = ${event.id}::uuid`;
      return null;
    }
    if (event.kind === "scan") return this.scan(tx, playerId, event, trip, ships);
    let changed = ships;
    let detail: TripEventDetail = {};
    if (event.kind === "trader") {
      const [ship] = [...ships].sort((left, right) => left.fuel - right.fuel);
      const fuel = roundFuel(Math.min(tripEventConfig.traderFuel, ship!.maxFuel - ship!.fuel));
      changed = ships.map((entry) =>
        entry === ship ? { ...entry, fuel: roundFuel(entry.fuel + fuel) } : entry,
      );
      detail = { fuel };
    } else if (event.kind === "patrol") {
      changed = ships.map((ship) => ({
        ...ship,
        hull: Math.min(ship.maxHull, ship.hull + tripEventConfig.patrolRepair),
      }));
      detail = { hull: hullChange(ships, changed) };
    } else {
      detail = { items: await this.store(tx, playerId, event, ships, [tripEventConfig.cargo]) };
    }
    await this.finish(tx, event, detail);
    return { ships: changed, factor: 1 };
  }

  async decide(
    tx: TransactionSql,
    playerId: string,
    event: TripEventRow,
    choice: TripEventChoice,
    ships: readonly ManagedShip[],
  ): Promise<EventResult> {
    if (!choicesOf(event.kind).includes(choice)) {
      throw new AppError("This choice does not fit the event", 400, "VALIDATION_FAILED");
    }
    if (isStory(event.kind)) {
      return this.tell(tx, playerId, event, event.kind, choice, ships);
    }
    let changed = ships;
    let detail: TripEventDetail = { ...event.detail, choice };
    if (choice === "through") {
      const { min, max } = tripEventConfig.hazardDamage;
      const factor = hasScanner(ships) ? tripEventConfig.scannerDamageFactor : 1;
      // Debris damages ships but never destroys them.
      changed = ships.map((ship) => ({
        ...ship,
        hull: Math.max(
          Math.min(1, ship.hull),
          ship.hull - Math.round((min + this.random() * (max - min)) * factor),
        ),
      }));
      detail = { ...detail, hull: hullChange(ships, changed) };
    } else if (choice === "investigate") {
      const { investigationFuel, wreck, anomaly } = tripEventConfig;
      const ship = ships.find((entry) => entry.fuel >= investigationFuel);
      if (!ship) throw new AppError("Insufficient fuel", 409, "INSUFFICIENT_FUEL");
      changed = ships.map((entry) =>
        entry === ship ? { ...entry, fuel: roundFuel(entry.fuel - investigationFuel) } : entry,
      );
      const finds = event.detail.place === "anomaly" ? anomaly : wreck;
      detail = { ...detail, items: await this.store(tx, playerId, event, ships, finds) };
    }
    await this.finish(tx, event, detail);
    return { ships: changed, factor: choice === "detour" ? tripEventConfig.detourFactor : 1 };
  }

  /** The oldest sequel that is due takes the place of an event by chance. */
  private async sequel(tx: TransactionSql, playerId: string): Promise<StoryKind | null> {
    const [next] = await tx<Array<{ kind: string }>>`DELETE FROM trip_event_sequels
      WHERE player_id = ${playerId} AND kind = (SELECT kind FROM trip_event_sequels
        WHERE player_id = ${playerId} ORDER BY created_at, kind LIMIT 1)
      RETURNING kind`;
    return next && isStory(next.kind) ? next.kind : null;
  }

  /** Costs, result and sequel of a decision in a story. */
  private async tell(
    tx: TransactionSql,
    playerId: string,
    event: TripEventRow,
    kind: StoryKind,
    choice: TripEventChoice,
    ships: readonly ManagedShip[],
  ): Promise<EventResult> {
    const { cost, results } = storyOf(kind)[choice]!;
    let changed = ships;
    if (cost?.fuel) {
      const ship = ships.find((entry) => entry.fuel >= cost.fuel!);
      if (!ship) throw new AppError("Insufficient fuel", 409, "INSUFFICIENT_FUEL");
      changed = replace(changed, ship.id, { fuel: roundFuel(ship.fuel - cost.fuel) });
    }
    let credits = 0;
    const pay = async (amount: number, reason: string) => {
      const paid = await this.pay?.(tx, playerId, amount, `trip-event:${event.id}:${reason}`);
      if (paid) credits += amount;
    };
    if (cost?.credits) await pay(-cost.credits, "cost");
    const [result, effect] = drawResult(results, this.random());
    const beforeFuel = changed.reduce((sum, ship) => sum + ship.fuel, 0);
    if (effect.fuel) changed = withFuel(changed, effect.fuel);
    const fuel = changed.reduce((sum, ship) => sum + ship.fuel, 0) - beforeFuel;
    const healthy = changed;
    if (effect.hull) {
      const hull = effect.hull;
      // Like debris this damages ships but never destroys them.
      changed = changed.map((ship) => ({
        ...ship,
        hull: Math.max(Math.min(1, ship.hull), Math.min(ship.maxHull, ship.hull + hull)),
      }));
    }
    if (effect.credits) await pay(effect.credits, "reward");
    const items =
      effect.items &&
      (await this.store(
        tx,
        playerId,
        event,
        ships,
        Object.entries(effect.items).map(([itemId, amount]) => ({ itemId, ...amount })),
      ));
    if (effect.sequel) {
      await tx`INSERT INTO trip_event_sequels (player_id, kind, created_at)
        VALUES (${playerId}, ${effect.sequel}, ${new Date(event.happens_at).toISOString()})
        ON CONFLICT DO NOTHING`;
    }
    const hull = hullChange(healthy, changed);
    const spent = Math.round((fuel - (cost?.fuel ?? 0)) * 100) / 100;
    const factor = effect.durationFactor ?? 1;
    await this.finish(tx, event, {
      choice,
      result,
      ...(spent ? { fuel: spent } : {}),
      ...(hull ? { hull } : {}),
      ...(credits ? { credits } : {}),
      ...(factor === 1 ? {} : { durationFactor: factor }),
      ...(items ? { items } : {}),
    });
    return { ships: changed, factor };
  }

  /** A deep scanner records the closest system without data that lies near the route. */
  private async scan(
    tx: TransactionSql,
    playerId: string,
    event: TripEventRow,
    trip: EventTrip,
    ships: readonly ManagedShip[],
  ): Promise<EventResult> {
    const { scanFuel, scanReach } = tripEventConfig;
    const scanner = hasScanner(ships);
    const here = positionOnRoute(event.trip_id, trip.origin, trip.destination, 0.5);
    const candidates = this.galaxy
      .previewSector(here.sector)
      .systems.map((system) => toLocation(here.sector, system))
      .filter(
        (system) =>
          distanceBetween(here, system) <= scanReach &&
          system.systemId !== trip.origin.systemId &&
          system.systemId !== trip.destination.systemId,
      )
      .sort((left, right) => distanceBetween(here, left) - distanceBetween(here, right));
    const known = await tx<Array<{ system_id: string }>>`SELECT system_id FROM system_surveys
      WHERE player_id = ${playerId}
        AND system_id = ANY(${candidates.map((system) => system.systemId)}::text[])`;
    const target = candidates.find(
      (system) => !known.some((row) => row.system_id === system.systemId),
    );
    if (!scanner || scanner.fuel < scanFuel || !target) {
      await tx`UPDATE trip_events SET status = 'skipped' WHERE id = ${event.id}::uuid`;
      return { ships, factor: 1 };
    }
    await tx`INSERT INTO system_surveys (player_id, system_id, location, level, scanned_at)
      VALUES (${playerId}, ${target.systemId}, ${JSON.stringify(target)}::text::jsonb, 1,
        ${new Date(event.happens_at).toISOString()}) ON CONFLICT DO NOTHING`;
    await this.finish(tx, event, { systemName: target.name });
    return {
      ships: ships.map((ship) =>
        ship === scanner ? { ...ship, fuel: roundFuel(ship.fuel - scanFuel) } : ship,
      ),
      factor: 1,
    };
  }

  /** Loads finds into the hold of the leading ship. What does not fit stays behind. */
  private async store(
    tx: TransactionSql,
    playerId: string,
    event: TripEventRow,
    ships: readonly ManagedShip[],
    finds: ReadonlyArray<{ itemId: string; min: number; max: number }>,
  ) {
    const [hold] = await tx<Array<{ id: string }>>`SELECT container.id
      FROM inventory_containers container
      JOIN inventory_access access ON access.container_id = container.id
      WHERE container.owner_type = 'ship' AND container.owner_id = ${ships[0]!.id}
        AND access.principal_type = 'player' AND access.principal_id = ${playerId}
        AND access.can_deposit`;
    const items: Array<{ itemId: string; quantity: number }> = [];
    if (!hold) return items;
    for (const { itemId, min, max } of finds) {
      const quantity = await this.inventory.addFitting(tx, {
        containerId: hold.id,
        actor: { type: "player", id: playerId },
        itemId,
        quantity: min + Math.min(max - min, Math.floor(this.random() * (max - min + 1))),
        operationKey: `trip-event:${event.id}:${itemId}`,
        eventType: "trip.found",
        metadata: { eventId: event.id },
      });
      if (quantity > 0) items.push({ itemId, quantity });
    }
    return items;
  }

  private async finish(
    tx: TransactionSql,
    event: TripEventRow,
    detail: TripEventDetail,
  ): Promise<void> {
    await tx`UPDATE trip_events SET status = 'done', detail = ${JSON.stringify(detail)}::text::jsonb
      WHERE id = ${event.id}::uuid`;
  }
}

const replace = (ships: readonly ManagedShip[], id: string, change: Partial<ManagedShip>) =>
  ships.map((ship) => (ship.id === id ? { ...ship, ...change } : ship));

/** Fills the emptiest tanks first, or drains the fullest ones. A little always stays. */
function withFuel(ships: readonly ManagedShip[], amount: number): readonly ManagedShip[] {
  let rest = amount;
  let changed = ships;
  const order = [...ships].sort((left, right) =>
    amount > 0 ? left.fuel - right.fuel : right.fuel - left.fuel,
  );
  for (const ship of order) {
    const change =
      amount > 0 ? Math.min(rest, ship.maxFuel - ship.fuel) : -Math.min(-rest, ship.fuel);
    changed = replace(changed, ship.id, { fuel: roundFuel(ship.fuel + change) });
    rest -= change;
  }
  return changed;
}

const hullChange = (before: readonly ManagedShip[], after: readonly ManagedShip[]) =>
  after.reduce((sum, ship, index) => sum + ship.hull - before[index]!.hull, 0);
