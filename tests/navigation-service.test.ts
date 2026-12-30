import { describe, expect, it } from "vitest";
import { AppError } from "../src/server/errors.js";
import {
  NavigationService,
  type NavigationContext,
  type NavigationContextProvider,
  type PersistedTravel,
  type TravelStore,
} from "../src/server/navigation/service.js";
import type {
  NavigationGraph,
  NavigationShipProfile,
} from "../src/server/navigation/planner.js";

const ship: NavigationShipProfile = {
  baseSpeed: 10,
  fuelPerDistance: 1,
  fuelEfficiency: 1,
  maxSpeedFactor: 1.5,
  engineDamage: 0,
  navigationLevel: 3,
};
const graph: NavigationGraph = {
  nodes: [
    { id: "A", x: 0, y: 0, z: 0 },
    { id: "B", x: 5, y: 4, z: 0 },
    { id: "D", x: 10, y: 0, z: 0 },
  ],
  edges: [
    {
      from: "A",
      to: "B",
      distance: 8,
      fuelMultiplier: 1,
      hazard: 0.1,
      bidirectional: true,
    },
    {
      from: "B",
      to: "D",
      distance: 8,
      fuelMultiplier: 1,
      hazard: 0.1,
      bidirectional: true,
    },
  ],
};
const context: NavigationContext = {
  graph,
  graphRevision: "world-revision-1",
  currentNodeId: "A",
  availableFuel: 100,
  ship,
};

class FakeContexts implements NavigationContextProvider {
  constructor(public value: NavigationContext = context) {}
  async getContext(): Promise<NavigationContext> {
    return this.value;
  }
}

class FakeStore implements TravelStore {
  active: PersistedTravel | null = null;
  private readonly keys = new Map<
    string,
    { fingerprint: string; trip: PersistedTravel }
  >();
  async findByIdempotencyKey(
    idempotencyKey: string,
    requestFingerprint: string,
  ): Promise<PersistedTravel | null> {
    const existing = this.keys.get(idempotencyKey);
    if (!existing) return null;
    if (existing.fingerprint !== requestFingerprint) {
      throw new AppError("Idempotency key was reused", 409, "IDEMPOTENCY_CONFLICT");
    }
    return existing.trip;
  }
  async createOrGet(input: {
    idempotencyKey: string;
    requestFingerprint: string;
    trip: Omit<PersistedTravel, "id">;
  }): Promise<{ trip: PersistedTravel; replayed: boolean }> {
    const existing = this.keys.get(input.idempotencyKey);
    if (existing) {
      if (existing.fingerprint !== input.requestFingerprint) {
        throw new AppError("Idempotency key was reused", 409, "IDEMPOTENCY_CONFLICT");
      }
      return { trip: existing.trip, replayed: true };
    }
    if (this.active) {
      throw new AppError("Ship already has an active journey", 409, "TRAVEL_ALREADY_ACTIVE");
    }
    const trip = { ...input.trip, id: "trip-1" };
    this.active = trip;
    this.keys.set(input.idempotencyKey, { fingerprint: input.requestFingerprint, trip });
    return { trip, replayed: false };
  }
}

describe("server-authoritative navigation service", () => {
  it("previews only routes that fit the authoritative fuel balance", async () => {
    const contexts = new FakeContexts({ ...context, availableFuel: 10 });
    const service = new NavigationService(contexts, new FakeStore());
    const preview = await service.preview("player-1", "ship-1", "D");
    expect(preview.graphRevision).toBe("world-revision-1");
    expect(preview.alternatives).toEqual([]);
  });

  it("revalidates route revision and fuel before persisting a journey", async () => {
    const contexts = new FakeContexts({ ...context, graphRevision: "new-revision" });
    const service = new NavigationService(contexts, new FakeStore());
    await expect(
      service.start({
        actorId: "player-1",
        shipId: "ship-1",
        destinationNodeId: "D",
        priority: "fastest",
        graphRevision: "old-revision",
        idempotencyKey: "journey-key-0001",
      }),
    ).rejects.toMatchObject({ code: "ROUTE_STALE" });
  });

  it("confirms a journey only after the store persists it", async () => {
    const store = new FakeStore();
    const service = new NavigationService(
      new FakeContexts(),
      store,
      () => new Date("2026-01-01T00:00:00.000Z"),
    );
    const result = await service.start({
      actorId: "player-1",
      shipId: "ship-1",
      destinationNodeId: "D",
      priority: "fastest",
      graphRevision: "world-revision-1",
      idempotencyKey: "journey-key-0001",
    });
    expect(result.replayed).toBe(false);
    expect(result.trip.status).toBe("running");
    expect(result.trip.fuelReserved).toBeGreaterThan(0);
    expect(result.trip.startedAt).toBe("2026-01-01T00:00:00.000Z");
    expect(store.active?.id).toBe(result.trip.id);
  });

  it("returns an idempotent replay instead of creating a second journey", async () => {
    const store = new FakeStore();
    const service = new NavigationService(new FakeContexts(), store);
    const input = {
      actorId: "player-1",
      shipId: "ship-1",
      destinationNodeId: "D",
      priority: "fastest" as const,
      graphRevision: "world-revision-1",
      idempotencyKey: "journey-key-0001",
    };
    const first = await service.start(input);
    const second = await service.start(input);
    expect(first.replayed).toBe(false);
    expect(second.replayed).toBe(true);
    expect(second.trip.id).toBe(first.trip.id);
  });

  it("rejects reuse of an idempotency key for a different request", async () => {
    const store = new FakeStore();
    const service = new NavigationService(new FakeContexts(), store);
    const input = {
      actorId: "player-1",
      shipId: "ship-1",
      destinationNodeId: "D",
      priority: "fastest" as const,
      graphRevision: "world-revision-1",
      idempotencyKey: "journey-key-0001",
    };
    await service.start(input);
    await expect(
      service.start({ ...input, destinationNodeId: "A" }),
    ).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });
  });

  it("replays a committed request even when the world revision has since changed", async () => {
    const store = new FakeStore();
    const contexts = new FakeContexts();
    const service = new NavigationService(contexts, store);
    const input = {
      actorId: "player-1",
      shipId: "ship-1",
      destinationNodeId: "D",
      priority: "fastest" as const,
      graphRevision: "world-revision-1",
      idempotencyKey: "journey-key-0001",
    };
    const first = await service.start(input);
    contexts.value = { ...context, graphRevision: "world-revision-2" };
    const replay = await service.start(input);
    expect(replay.replayed).toBe(true);
    expect(replay.trip.id).toBe(first.trip.id);
  });

  it("rejects a second active journey and malformed idempotency keys", async () => {
    const store = new FakeStore();
    const service = new NavigationService(new FakeContexts(), store);
    const input = {
      actorId: "player-1",
      shipId: "ship-1",
      destinationNodeId: "D",
      priority: "fastest" as const,
      graphRevision: "world-revision-1",
      idempotencyKey: "journey-key-0001",
    };
    await service.start(input);
    await expect(
      service.start({ ...input, idempotencyKey: "journey-key-0002" }),
    ).rejects.toMatchObject({ code: "TRAVEL_ALREADY_ACTIVE" });
    await expect(
      service.start({ ...input, idempotencyKey: "short" }),
    ).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  });

  it("does not start a journey when idempotency lookup is unavailable", async () => {
    const store: TravelStore = {
      async findByIdempotencyKey() {
        throw new Error("database unavailable");
      },
      async createOrGet() {
        throw new Error("must not be called");
      },
    };
    const service = new NavigationService(new FakeContexts(), store);
    await expect(
      service.start({
        actorId: "player-1",
        shipId: "ship-1",
        destinationNodeId: "D",
        priority: "fastest",
        graphRevision: "world-revision-1",
        idempotencyKey: "journey-key-0001",
      }),
    ).rejects.toMatchObject({ code: "TRAVEL_PERSISTENCE_UNAVAILABLE" });
  });

  it("does not claim success when persistence fails", async () => {
    const store: TravelStore = {
      async findByIdempotencyKey() {
        return null;
      },
      async createOrGet() {
        throw new Error("database unavailable");
      },
    };
    const service = new NavigationService(new FakeContexts(), store);
    await expect(
      service.start({
        actorId: "player-1",
        shipId: "ship-1",
        destinationNodeId: "D",
        priority: "fastest",
        graphRevision: "world-revision-1",
        idempotencyKey: "journey-key-0001",
      }),
    ).rejects.toMatchObject({ code: "TRAVEL_PERSISTENCE_UNAVAILABLE" });
  });
});
