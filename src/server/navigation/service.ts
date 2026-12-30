import { AppError } from "../errors.js";
import {
  planRoute,
  planRouteAlternatives,
  type NavigationGraph,
  type NavigationShipProfile,
  type RoutePriority,
  type RoutePreview,
} from "./planner.js";

export interface NavigationContext {
  readonly graph: NavigationGraph;
  readonly graphRevision: string;
  readonly currentNodeId: string;
  readonly availableFuel: number;
  readonly ship: NavigationShipProfile;
}

export interface NavigationContextProvider {
  /**
   * Resolve the authoritative ship, position, upgrades and currently known route graph.
   * Implementations must verify that actorId owns or is permitted to command shipId.
   */
  getContext(actorId: string, shipId: string): Promise<NavigationContext>;
}

export interface PersistedTravel {
  readonly id: string;
  readonly shipId: string;
  readonly actorId: string;
  readonly startNodeId: string;
  readonly destinationNodeId: string;
  readonly route: RoutePreview;
  readonly graphRevision: string;
  readonly fuelReserved: number;
  readonly status: "running" | "paused" | "completed" | "cancelled";
  readonly startedAt: string;
}

export interface TravelStore {
  findByIdempotencyKey(
    idempotencyKey: string,
    requestFingerprint: string,
  ): Promise<PersistedTravel | null>;
  /**
   * Must atomically enforce one active trip per ship, reserve fuel, and enforce
   * idempotencyKey + requestFingerprint. A replay with a different fingerprint must fail.
   */
  createOrGet(input: {
    readonly idempotencyKey: string;
    readonly requestFingerprint: string;
    readonly trip: Omit<PersistedTravel, "id">;
  }): Promise<{ readonly trip: PersistedTravel; readonly replayed: boolean }>;
}

export interface RoutePreviewResult {
  readonly graphRevision: string;
  readonly availableFuel: number;
  readonly alternatives: readonly RoutePreview[];
}

export interface StartTravelInput {
  readonly actorId: string;
  readonly shipId: string;
  readonly destinationNodeId: string;
  readonly waypointNodeIds?: readonly string[];
  readonly priority: RoutePriority;
  readonly speedFactor?: number;
  readonly graphRevision: string;
  readonly idempotencyKey: string;
}

export interface StartTravelResult {
  readonly trip: PersistedTravel;
  readonly replayed: boolean;
}

export class NavigationService {
  constructor(
    private readonly contexts: NavigationContextProvider,
    private readonly store: TravelStore,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async preview(
    actorId: string,
    shipId: string,
    destinationNodeId: string,
    waypointNodeIds: readonly string[] = [],
  ): Promise<RoutePreviewResult> {
    const context = await this.contexts.getContext(actorId, shipId);
    const alternatives = planRouteAlternatives(context.graph, {
      startNodeId: context.currentNodeId,
      destinationNodeId,
      waypointNodeIds,
      ship: context.ship,
    }).filter((route) => route.fuelRequired <= context.availableFuel);
    return {
      graphRevision: context.graphRevision,
      availableFuel: context.availableFuel,
      alternatives,
    };
  }

  async start(input: StartTravelInput): Promise<StartTravelResult> {
    if (!input.actorId.trim() || !input.shipId.trim()) {
      throw new AppError("Invalid ship or player identity", 400, "VALIDATION_FAILED");
    }
    if (!/^[A-Za-z0-9._:-]{8,128}$/.test(input.idempotencyKey)) {
      throw new AppError("Invalid idempotency key", 400, "VALIDATION_FAILED");
    }
    if (!input.graphRevision.trim()) {
      throw new AppError("Route graph revision is required", 400, "VALIDATION_FAILED");
    }

    const requestFingerprint = JSON.stringify({
      actorId: input.actorId,
      shipId: input.shipId,
      destinationNodeId: input.destinationNodeId,
      waypointNodeIds: input.waypointNodeIds ?? [],
      priority: input.priority,
      speedFactor: input.speedFactor ?? 1,
      graphRevision: input.graphRevision,
    });
    let previous: PersistedTravel | null;
    try {
      previous = await this.store.findByIdempotencyKey(
        input.idempotencyKey,
        requestFingerprint,
      );
    } catch (cause) {
      if (cause instanceof AppError) throw cause;
      throw new AppError(
        "Journey status could not be verified; no start was confirmed",
        503,
        "TRAVEL_PERSISTENCE_UNAVAILABLE",
      );
    }
    if (previous) return { trip: previous, replayed: true };
    const context = await this.contexts.getContext(input.actorId, input.shipId);
    if (context.graphRevision !== input.graphRevision) {
      throw new AppError(
        "Navigation conditions changed; calculate the route again",
        409,
        "ROUTE_STALE",
      );
    }
    let route: RoutePreview;
    try {
      route = planRoute(context.graph, {
        startNodeId: context.currentNodeId,
        destinationNodeId: input.destinationNodeId,
        ...(input.waypointNodeIds ? { waypointNodeIds: input.waypointNodeIds } : {}),
        priority: input.priority,
        ...(input.speedFactor === undefined ? {} : { speedFactor: input.speedFactor }),
        ship: context.ship,
      });
    } catch (cause) {
      throw new AppError(
        cause instanceof Error ? cause.message : "Route is no longer available",
        409,
        "ROUTE_UNAVAILABLE",
      );
    }
    if (route.fuelRequired > context.availableFuel) {
      throw new AppError(
        "Insufficient fuel: " +
          route.fuelRequired +
          " required, " +
          context.availableFuel +
          " available",
        409,
        "INSUFFICIENT_FUEL",
      );
    }

    const startedAt = this.now().toISOString();
    const trip = {
      shipId: input.shipId,
      actorId: input.actorId,
      startNodeId: context.currentNodeId,
      destinationNodeId: input.destinationNodeId,
      route,
      graphRevision: context.graphRevision,
      fuelReserved: route.fuelRequired,
      status: "running" as const,
      startedAt,
    };

    try {
      return await this.store.createOrGet({
        idempotencyKey: input.idempotencyKey,
        requestFingerprint,
        trip,
      });
    } catch (cause) {
      if (cause instanceof AppError) throw cause;
      throw new AppError(
        "Journey could not be persisted; no start was confirmed",
        503,
        "TRAVEL_PERSISTENCE_UNAVAILABLE",
      );
    }
  }
}
