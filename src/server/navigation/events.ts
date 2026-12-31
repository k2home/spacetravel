import { randomUUID } from "node:crypto";
import type { TransactionSql } from "postgres";
import type { Danger } from "../combat/rules.js";
import { AppError } from "../errors.js";
import { explorationConfig } from "../exploration/rules.js";
import type { InventoryService } from "../inventory/service.js";
import type { ManagedShip } from "../ships/service.js";
import type { GalaxyWorldService } from "../world/service.js";
import { roundFuel } from "./journey.js";
import { distanceBetween, positionOnRoute, toLocation, type SystemLocation } from "./space.js";

export type TripEventKind = "trader" | "patrol" | "cargo" | "scan" | "hazard" | "discovery";
export type TripEventChoice = "through" | "detour" | "investigate" | "ignore";

export interface TripEventDetail {
  readonly place?: "wreck" | "anomaly";
  readonly choice?: TripEventChoice;
  /** Fuel received from traders. */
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
    secure: { trader: 5, patrol: 4, cargo: 1, hazard: 0, discovery: 0 },
    guarded: { trader: 3, patrol: 2, cargo: 2, hazard: 1, discovery: 1 },
    dangerous: { trader: 1, patrol: 0, cargo: 2, hazard: 3, discovery: 3 },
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

export const eventChoices: Partial<Record<TripEventKind, readonly TripEventChoice[]>> = {
  hazard: ["through", "detour"],
  discovery: ["investigate", "ignore"],
};

export function eventChance(distance: number, hours: number): number {
  return 1 - (1 - tripEventConfig.chancePerStep) ** (distance / 100 + hours);
}

export function pickEvent(danger: Danger, random: number): Exclude<TripEventKind, "scan"> {
  const weights = Object.entries(tripEventConfig.weights[danger]) as Array<
    [Exclude<TripEventKind, "scan">, number]
  >;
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
      const kind = pickEvent(danger, this.random());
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
    if (eventChoices[event.kind]) {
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
    if (!eventChoices[event.kind]?.includes(choice)) {
      throw new AppError("This choice does not fit the event", 400, "VALIDATION_FAILED");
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

const hullChange = (before: readonly ManagedShip[], after: readonly ManagedShip[]) =>
  after.reduce((sum, ship, index) => sum + ship.hull - before[index]!.hull, 0);
