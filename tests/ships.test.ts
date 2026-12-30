import { describe, expect, it } from "vitest";
import { AppError } from "../src/server/errors.js";
import { PersonalShipService, type PlayerStateStore } from "../src/server/ships/service.js";

function memoryStore(): PlayerStateStore {
  const rows = new Map<string, { state: Record<string, unknown>; version: number }>();
  return {
    async get(playerId) {
      return rows.get(playerId) ?? null;
    },
    async save(playerId, state, expectedVersion) {
      const current = rows.get(playerId);
      if ((current?.version ?? 0) !== expectedVersion) {
        throw new AppError("Player state version is stale", 409, "PERSISTENCE_CONFLICT");
      }
      const saved = { state, version: expectedVersion + 1 };
      rows.set(playerId, saved);
      return saved;
    },
  };
}

describe("personal ship service", () => {
  it("creates a deterministic server-owned starter ship and persists it once", async () => {
    const service = new PersonalShipService(memoryStore());
    const first = await service.get("player-a");
    const second = await service.get("player-a");
    const other = await service.get("player-b");
    expect(first).toMatchObject({
      name: "Pioneer",
      class: "scout",
      hull: 100,
      shield: 100,
      fuel: 100,
      cargoUsed: 0,
      cargoCapacity: 20,
      status: "operational",
    });
    expect(first.id).toBe(second.id);
    expect(first.id).not.toBe(other.id);
  });

  it("repairs malformed persisted collections instead of treating empty arrays as initialized", async () => {
    let stored: { state: Record<string, unknown>; version: number } | null = {
      state: { ships: [], fleets: [] },
      version: 1,
    };
    const states: PlayerStateStore = {
      async get() {
        return stored;
      },
      async save(_playerId, state, expectedVersion) {
        if ((stored?.version ?? 0) !== expectedVersion) {
          throw new AppError("Player state version is stale", 409, "PERSISTENCE_CONFLICT");
        }
        const saved = { state, version: expectedVersion + 1 };
        stored = saved;
        return saved;
      },
    };
    const service = new PersonalShipService(states);
    const ship = await service.get("player-corrupt");
    expect(ship.name).toBe("Pioneer");
    expect(stored?.state.ships).toEqual([ship]);
    expect(stored?.state.fleets).toEqual([]);
  });

  it("renames a ship without allowing the client to change authoritative stats", async () => {
    const service = new PersonalShipService(memoryStore());
    const before = await service.get("player-a");
    const renamed = await service.rename("player-a", "  Wayfarer  ");
    expect(renamed.name).toBe("Wayfarer");
    expect(renamed.id).toBe(before.id);
    expect(renamed.hull).toBe(before.hull);
    expect(renamed.fuel).toBe(before.fuel);
    expect(await service.get("player-a")).toEqual(renamed);
  });

  it("rejects empty, overlong and control-character names", async () => {
    const service = new PersonalShipService(memoryStore());
    await expect(service.rename("player-a", " ")).rejects.toMatchObject({
      code: "INVALID_SHIP_NAME",
    });
    await expect(service.rename("player-a", "x".repeat(33))).rejects.toMatchObject({
      code: "INVALID_SHIP_NAME",
    });
    await expect(service.rename("player-a", "Pilot\nShip")).rejects.toMatchObject({
      code: "INVALID_SHIP_NAME",
    });
  });
});

describe("multi-ship and fleet management", () => {
  it("initializes the starter ship safely when requests race", async () => {
    const service = new PersonalShipService(memoryStore());
    const [first, second] = await Promise.all([
      service.get("player-race"),
      service.get("player-race"),
    ]);
    expect(first.id).toBe(second.id);
    expect((await service.overview("player-race")).ships).toHaveLength(1);
  });

  it("migrates the starter ship and persists additional ships", async () => {
    const service = new PersonalShipService(memoryStore());
    const starter = await service.get("player-a");
    const created = await service.create("player-a", "courier", "Longhaul");
    const overview = await service.overview("player-a");
    expect(overview.ships.map((ship) => ship.id)).toEqual([starter.id, created.id]);
    expect(created).toMatchObject({ name: "Longhaul", class: "courier", cargoCapacity: 32 });
    expect(overview.modules.length).toBeGreaterThan(0);
  });

  it("renames a selected ship and rejects duplicate names", async () => {
    const service = new PersonalShipService(memoryStore());
    const created = await service.create("player-a", "courier", "Longhaul");
    const renamed = await service.renameShip("player-a", created.id, "Cargo Runner");
    expect(renamed.name).toBe("Cargo Runner");
    await expect(service.renameShip("player-a", created.id, "Pioneer")).rejects.toMatchObject({
      code: "DUPLICATE_SHIP_NAME",
    });
    await expect(service.rename("player-a", "Cargo Runner")).rejects.toMatchObject({
      code: "DUPLICATE_SHIP_NAME",
    });
  });

  it("repairs duplicate fleet membership when loading persisted state", async () => {
    const source = new PersonalShipService(memoryStore());
    const starter = await source.get("player-a");
    const second = await source.create("player-a", "courier", "Longhaul");
    let stored: { state: Record<string, unknown>; version: number } = {
      state: {
        ships: [starter, second],
        fleets: [
          {
            id: "fleet-one",
            name: "First",
            shipIds: [starter.id, second.id],
            leaderShipId: second.id,
            createdAt: "2026-12-30T00:00:00.000Z",
          },
          {
            id: "fleet-two",
            name: "Second",
            shipIds: [second.id],
            leaderShipId: second.id,
            createdAt: "2026-12-30T00:00:01.000Z",
          },
        ],
      },
      version: 3,
    };
    const states: PlayerStateStore = {
      async get() {
        return stored;
      },
      async save(_playerId, state, expectedVersion) {
        if (stored.version !== expectedVersion) {
          throw new AppError("Player state version is stale", 409, "PERSISTENCE_CONFLICT");
        }
        const saved = { state, version: expectedVersion + 1 };
        stored = saved;
        return saved;
      },
    };
    const overview = await new PersonalShipService(states).overview("player-a");
    expect(overview.fleets[0]?.shipIds).toEqual([starter.id, second.id]);
    expect(overview.fleets[1]?.shipIds).toEqual([]);
    expect(stored.state.fleets).toEqual(overview.fleets);
  });

  it("creates fleets and moves a ship between fleets without duplicate membership", async () => {
    const service = new PersonalShipService(memoryStore());
    const ship = await service.get("player-a");
    const first = await service.createFleet("player-a", "Explorers");
    const second = await service.createFleet("player-a", "Convoy");
    await service.assign("player-a", first.id, ship.id);
    await service.assign("player-a", second.id, ship.id);
    const overview = await service.overview("player-a");
    expect(overview.fleets.find((fleet) => fleet.id === first.id)?.shipIds).toEqual([]);
    expect(overview.fleets.find((fleet) => fleet.id === second.id)?.shipIds).toEqual([ship.id]);
    expect(overview.fleets.find((fleet) => fleet.id === second.id)?.leaderShipId).toBe(ship.id);
  });

  it("automatically selects the strongest ship as fleet leader", async () => {
    const service = new PersonalShipService(memoryStore());
    const scout = await service.get("player-a");
    const frigate = await service.create("player-a", "frigate", "Guardian");
    const fleet = await service.createFleet("player-a", "Escort");
    await service.assign("player-a", fleet.id, scout.id);
    const assigned = await service.assign("player-a", fleet.id, frigate.id);
    expect(assigned.leaderShipId).toBe(frigate.id);
    const unassigned = await service.unassign("player-a", fleet.id, frigate.id);
    expect(unassigned.leaderShipId).toBe(scout.id);
  });

  it("installs compatible modules and rejects incompatible modules", async () => {
    const service = new PersonalShipService(memoryStore());
    const ship = await service.get("player-a");
    const installed = await service.installModule("player-a", ship.id, "ion-drive");
    expect(installed.modules.drive).toBe("ion-drive");
    await expect(
      service.installModule("player-a", ship.id, "cargo-expander"),
    ).rejects.toMatchObject({
      code: "MODULE_INCOMPATIBLE",
    });
    const removed = await service.removeModule("player-a", ship.id, "drive");
    expect(removed.modules.drive).toBeNull();
  });

  it("rejects duplicate names and unknown fleet or ship assignments", async () => {
    const service = new PersonalShipService(memoryStore());
    const ship = await service.get("player-a");
    await service.create("player-a", "courier", "Longhaul");
    await expect(service.create("player-a", "frigate", "longhaul")).rejects.toMatchObject({
      code: "DUPLICATE_SHIP_NAME",
    });
    const fleet = await service.createFleet("player-a", "Convoy");
    await expect(service.assign("player-a", fleet.id, "unknown-ship")).rejects.toMatchObject({
      code: "SHIP_NOT_FOUND",
    });
    await expect(service.assign("player-a", "unknown-fleet", ship.id)).rejects.toMatchObject({
      code: "FLEET_NOT_FOUND",
    });
  });
});
