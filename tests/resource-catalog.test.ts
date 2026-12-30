import { migrate } from "drizzle-orm/postgres-js/migrator";
import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPersistenceConnection } from "../src/server/persistence/client.js";
import { InventoryService } from "../src/server/inventory/service.js";
import { ResourceCatalogService } from "../src/server/resources/catalog.js";

const databaseUrl = process.env.DATABASE_URL;
const integration = databaseUrl ? describe : describe.skip;

integration("resource catalog", () => {
  const connection = databaseUrl ? createPersistenceConnection(databaseUrl, 4) : null;
  const raw = databaseUrl ? postgres(databaseUrl, { max: 4, prepare: false }) : null;

  beforeAll(async () => {
    if (!connection) throw new Error("DATABASE_URL is required");
    await migrate(connection.db, { migrationsFolder: "migrations" });
  });

  afterAll(async () => {
    await Promise.all([connection?.close(), raw?.end({ timeout: 5 })]);
  });

  it("registers versioned resources only against resource item definitions", async () => {
    if (!raw) throw new Error("Missing database");
    const inventory = new InventoryService(raw);
    const catalog = new ResourceCatalogService(raw);
    const itemId = "resource-" + randomUUID();
    const resourceId = "resource-" + randomUUID();

    await inventory.defineItem({
      id: itemId,
      version: 1,
      name: "Test Ore",
      category: "resource",
      stackLimit: 100,
      unitWeightGrams: 250,
      unitVolumeCm3: 50,
    });
    await catalog.define({
      id: resourceId,
      version: 1,
      itemId,
      itemVersion: 1,
      family: "metallic-ore",
      regionTags: ["inner-rim", "inner-rim", "core"],
      bodyTypes: ["rocky"],
      extractionProfile: { method: "surface-mining", minimumModuleTier: 1 },
    });
    expect(await catalog.get(resourceId)).toMatchObject({
      version: 1,
      itemId,
      family: "metallic-ore",
      regionTags: ["core", "inner-rim"],
      bodyTypes: ["rocky"],
      extractionProfile: { method: "surface-mining", minimumModuleTier: 1 },
      active: true,
    });
    await inventory.defineItem({
      id: itemId,
      version: 2,
      name: "Refined Test Ore",
      category: "resource",
      stackLimit: 50,
      unitWeightGrams: 200,
      unitVolumeCm3: 40,
    });
    await catalog.define({
      id: resourceId,
      version: 2,
      itemId,
      itemVersion: 2,
      family: "metallic-ore",
      regionTags: ["core"],
      bodyTypes: ["rocky", "asteroid"],
      extractionProfile: { method: "deep-mining", minimumModuleTier: 2 },
    });
    expect(await catalog.get(resourceId)).toMatchObject({ version: 2, active: true });
    expect(await catalog.get(resourceId, 1)).toMatchObject({ version: 1, active: false });
    expect(await catalog.list({ family: "metallic-ore", regionTag: "core" })).toHaveLength(1);
    expect(await catalog.list({ regionTag: "outer-rim" })).toHaveLength(0);
    await expect(
      catalog.define({
        id: resourceId,
        version: 2,
        itemId,
        itemVersion: 2,
        family: "metallic-ore",
      }),
    ).rejects.toMatchObject({ code: "RESOURCE_VERSION_EXISTS" });
  });

  it("rejects non-resource items and malformed extraction metadata", async () => {
    if (!raw) throw new Error("Missing database");
    const inventory = new InventoryService(raw);
    const catalog = new ResourceCatalogService(raw);
    const itemId = "component-" + randomUUID();
    await inventory.defineItem({
      id: itemId,
      version: 1,
      name: "Test Component",
      category: "component",
      stackLimit: 10,
      unitWeightGrams: 100,
      unitVolumeCm3: 20,
    });
    await expect(
      catalog.define({
        id: "invalid-resource-" + randomUUID(),
        version: 1,
        itemId,
        itemVersion: 1,
        family: "metallic-ore",
      }),
    ).rejects.toMatchObject({ code: "ITEM_CATEGORY_MISMATCH" });
    await expect(
      catalog.define({
        id: "invalid-resource-" + randomUUID(),
        version: 1,
        itemId,
        itemVersion: 1,
        family: "metallic-ore",
        extractionProfile: [] as unknown as Record<string, unknown>,
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  });
});
