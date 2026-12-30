import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import postgres from "postgres";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { createPersistenceConnection } from "../src/server/persistence/client.js";
import { InventoryService, type InventoryActor } from "../src/server/inventory/service.js";

const databaseUrl = process.env.DATABASE_URL;
const integration = databaseUrl ? describe : describe.skip;

integration("inventory domain", () => {
  const connection = databaseUrl ? createPersistenceConnection(databaseUrl, 4) : null;
  const raw = databaseUrl ? postgres(databaseUrl, { max: 4, prepare: false }) : null;

  beforeAll(async () => {
    if (!connection) throw new Error("DATABASE_URL is required");
    await migrate(connection.db, { migrationsFolder: "migrations" });
  });

  afterAll(async () => {
    await Promise.all([connection?.close(), raw?.end({ timeout: 5 })]);
  });

  it("creates immutable, versioned item definitions and unique containers", async () => {
    if (!raw) throw new Error("Missing database");
    const service = new InventoryService(raw);
    const itemId = "test.ore." + randomUUID().replaceAll("-", "");
    await service.defineItem({
      id: itemId,
      version: 1,
      name: "Test ore",
      category: "resource",
      stackLimit: 10,
      unitWeightGrams: 250,
      unitVolumeCm3: 100,
    });
    await expect(
      service.defineItem({
        id: itemId,
        version: 1,
        name: "Changed ore",
        category: "resource",
        stackLimit: 10,
        unitWeightGrams: 250,
        unitVolumeCm3: 100,
      }),
    ).rejects.toMatchObject({ code: "ITEM_VERSION_EXISTS" });
    await service.defineItem({
      id: itemId,
      version: 2,
      name: "Refined test ore",
      category: "material",
      stackLimit: 5,
      unitWeightGrams: 200,
      unitVolumeCm3: 80,
    });
    const owner: InventoryActor = { type: "player", id: "player-" + randomUUID() };
    const containerId = await service.createContainer({
      ownerType: "player",
      ownerId: owner.id,
      capacityWeightGrams: 10_000,
      capacityVolumeCm3: 10_000,
    });
    await expect(
      service.createContainer({
        ownerType: "player",
        ownerId: owner.id,
        capacityWeightGrams: 10_000,
        capacityVolumeCm3: 10_000,
      }),
    ).rejects.toMatchObject({ code: "INVENTORY_ALREADY_EXISTS" });
    expect(await service.get(containerId, owner)).toMatchObject({
      ownerId: owner.id,
      usedWeightGrams: 0,
      usedVolumeCm3: 0,
    });
    await raw`DELETE FROM inventory_containers WHERE id=${containerId}`;
    await raw`DELETE FROM item_definitions WHERE item_id=${itemId}`;
  });

  it("merges matching stacks, transfers partial quantities and enforces capacity and ACL", async () => {
    if (!raw) throw new Error("Missing database");
    const service = new InventoryService(raw);
    const itemId = "test.cargo." + randomUUID().replaceAll("-", "");
    await service.defineItem({
      id: itemId,
      version: 1,
      name: "Test cargo",
      category: "commodity",
      stackLimit: 10,
      unitWeightGrams: 100,
      unitVolumeCm3: 50,
    });
    const owner: InventoryActor = { type: "player", id: "player-" + randomUUID() };
    const targetOwner: InventoryActor = { type: "player", id: "player-" + randomUUID() };
    const outsider: InventoryActor = { type: "player", id: "player-" + randomUUID() };
    const operationPrefix = randomUUID();
    const sourceId = await service.createContainer({
      ownerType: "player",
      ownerId: owner.id,
      capacityWeightGrams: 5_000,
      capacityVolumeCm3: 5_000,
    });
    const targetId = await service.createContainer({
      ownerType: "player",
      ownerId: targetOwner.id,
      capacityWeightGrams: 450,
      capacityVolumeCm3: 450,
    });
    try {
      await service.grantAccess(targetId, targetOwner, {
        principal: owner,
        canView: true,
        canDeposit: true,
        canWithdraw: true,
      });
      await service.add(sourceId, owner, itemId, 8, operationPrefix + ":add-one", {
        quality: "standard",
      });
      await expect(
        service.add(sourceId, owner, itemId, 9, operationPrefix + ":add-one", {
          quality: "standard",
        }),
      ).rejects.toMatchObject({
        code: "IDEMPOTENCY_CONFLICT",
      });
      await service.add(sourceId, owner, itemId, 8, operationPrefix + ":add-one", {
        quality: "standard",
      });
      await service.add(sourceId, owner, itemId, 5, operationPrefix + ":add-two", {
        quality: "standard",
      });
      const before = await service.get(sourceId, owner);
      expect(before.stacks.map((stack) => stack.quantity).sort((a, b) => a - b)).toEqual([3, 10]);
      expect(before.stacks.every((stack) => stack.attributes.quality === "standard")).toBe(true);
      const transferableStack = before.stacks.find((stack) => stack.quantity >= 5);
      expect(transferableStack).toBeDefined();
      await expect(service.get(targetId, outsider)).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(
        service.transfer(
          sourceId,
          targetId,
          owner,
          transferableStack!.id,
          5,
          operationPrefix + ":transfer-fail",
        ),
      ).rejects.toMatchObject({
        code: "CAPACITY_EXCEEDED",
      });
      await service.transfer(
        sourceId,
        targetId,
        owner,
        transferableStack!.id,
        4,
        operationPrefix + ":transfer",
      );
      await service.transfer(
        sourceId,
        targetId,
        owner,
        transferableStack!.id,
        4,
        operationPrefix + ":transfer",
      );
      const target = await service.get(targetId, owner);
      expect(target.usedWeightGrams).toBe(400);
      expect(target.usedVolumeCm3).toBe(200);
      expect(target.stacks).toHaveLength(1);
      expect(target.stacks[0]?.quantity).toBe(4);
      const splitId = await service.split(
        targetId,
        owner,
        target.stacks[0]!.id,
        1,
        operationPrefix + ":split",
      );
      expect(
        (await service.get(targetId, owner)).stacks.map((stack) => stack.quantity).sort(),
      ).toEqual([1, 3]);
      expect((await service.get(targetId, owner)).stacks.map((stack) => stack.attributes)).toEqual([
        { quality: "standard" },
        { quality: "standard" },
      ]);
      await service.consume(targetId, owner, splitId, 1, operationPrefix + ":consume-one");
      expect(
        (await service.get(targetId, owner)).stacks
          .map((stack) => stack.quantity)
          .sort((a, b) => a - b),
      ).toEqual([3]);
      await expect(
        service.consume(targetId, owner, target.stacks[0]!.id, 4, operationPrefix + ":consume-two"),
      ).rejects.toMatchObject({
        code: "INSUFFICIENT_ITEMS",
      });
      await service.resize(targetId, targetOwner, 500, 500);
      await service.revokeAccess(targetId, targetOwner, owner);
      await expect(service.get(targetId, owner)).rejects.toMatchObject({ code: "FORBIDDEN" });
      const events =
        await raw`SELECT event_type FROM inventory_events WHERE container_id IN (${sourceId}, ${targetId})`;
      expect(events.filter((event) => event.event_type === "items.added")).toHaveLength(2);
      expect(events.filter((event) => event.event_type === "items.transferred.out")).toHaveLength(
        1,
      );
      await expect(
        raw`UPDATE inventory_events SET event_type='tampered' WHERE container_id=${sourceId}`,
      ).rejects.toThrow(/append-only/);
    } finally {
      await raw`DELETE FROM inventory_stacks WHERE container_id IN (${sourceId}, ${targetId})`;
      await raw`DELETE FROM inventory_containers WHERE id IN (${sourceId}, ${targetId})`;
      await raw`DELETE FROM item_definitions WHERE item_id=${itemId}`;
    }
  });

  it("rejects invalid quantities before writing", async () => {
    if (!raw) throw new Error("Missing database");
    const service = new InventoryService(raw);
    const owner: InventoryActor = { type: "player", id: "player-" + randomUUID() };
    const containerId = await service.createContainer({
      ownerType: "player",
      ownerId: owner.id,
      capacityWeightGrams: 1,
      capacityVolumeCm3: 1,
    });
    try {
      await expect(
        service.add(containerId, owner, "unknown.item", 0, "invalid-add-0001"),
      ).rejects.toMatchObject({
        code: "INVALID_INVENTORY_VALUE",
      });
    } finally {
      await raw`DELETE FROM inventory_containers WHERE id=${containerId}`;
    }
  });
});
