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
