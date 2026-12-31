import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import postgres from "postgres";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { createPersistenceConnection } from "../src/server/persistence/client.js";
import { StationService } from "../src/server/stations/service.js";

const databaseUrl = process.env.DATABASE_URL;
const integration = databaseUrl ? describe : describe.skip;

integration("station domain", () => {
  const connection = databaseUrl ? createPersistenceConnection(databaseUrl, 4) : null;
  const raw = databaseUrl ? postgres(databaseUrl, { max: 4, prepare: false }) : null;
  const systemId = "sys_" + randomUUID().replaceAll("-", "");
  const coordinates = {
    x: Number.parseInt(randomUUID().slice(0, 6), 16) - 500_000,
    y: Number.parseInt(randomUUID().slice(0, 6), 16) - 500_000,
    z: Number.parseInt(randomUUID().slice(0, 6), 16) - 500_000,
  };

  beforeAll(async () => {
    if (!connection || !raw) throw new Error("DATABASE_URL is required");
    await migrate(connection.db, { migrationsFolder: "migrations" });
    await raw`
      INSERT INTO world_sectors (x, y, z, seed, generator_version, state, generated_at)
      VALUES (
        ${coordinates.x},
        ${coordinates.y},
        ${coordinates.z},
        ${"a".repeat(64)},
        1,
        '{}'::jsonb,
        now()
      )
    `;
    await raw`
      INSERT INTO world_systems
        (system_id, sector_x, sector_y, sector_z, seed, generator_version, state, materialized_at)
      VALUES (${systemId}, ${coordinates.x}, ${coordinates.y}, ${coordinates.z},
              ${"b".repeat(64)}, 1, '{}'::jsonb, now())
    `;
  });

  afterAll(async () => {
    if (raw) {
      await raw`DELETE FROM stations WHERE system_id = ${systemId}`;
      await raw`DELETE FROM world_systems WHERE system_id = ${systemId}`;
      await raw`DELETE FROM world_sectors WHERE x = ${coordinates.x} AND y = ${coordinates.y} AND z = ${coordinates.z}`;
    }
    await Promise.all([connection?.close(), raw?.end({ timeout: 5 })]);
  });

  it("persists station identity, operator, status and enabled services", async () => {
    if (!raw) throw new Error("Missing database");
    const service = new StationService(raw);
    const id = await service.create({
      systemId,
      name: "Wayfarer Exchange",
      type: "orbital",
      operatorType: "faction",
      operatorId: "faction-" + randomUUID(),
      services: ["trade", "storage", "repair"],
    });
    expect(await service.get(id)).toMatchObject({
      id,
      systemId,
      name: "Wayfarer Exchange",
      type: "orbital",
      operatorType: "faction",
      status: "operational",
      services: ["repair", "storage", "trade"],
    });
    expect(await service.listInSystem(systemId)).toHaveLength(1);
    await expect(
      service.create({
        systemId,
        name: "Wayfarer Exchange",
        type: "orbital",
        operatorType: "npc",
      }),
    ).rejects.toMatchObject({ code: "STATION_EXISTS" });
  });

  it("does not expose services while a station is under construction", async () => {
    if (!raw) throw new Error("Missing database");
    const service = new StationService(raw);
    const id = await service.create({
      systemId,
      name: "Frontier Outpost",
      type: "outpost",
      operatorType: "npc",
      status: "under_construction",
      services: ["trade", "refuel"],
    });
    expect((await service.get(id)).services).toEqual([]);
  });

  it("restricts station management to its operator and toggles configured services", async () => {
    if (!raw) throw new Error("Missing database");
    const service = new StationService(raw);
    const operatorId = randomUUID();
    const id = await service.create({
      systemId,
      name: "Operator Test Station",
      type: "planetary",
      operatorType: "player",
      operatorId,
      services: ["trade", "repair"],
    });

    await expect(service.update(id, randomUUID(), { status: "disabled" })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });

    const constructionId = await service.create({
      systemId,
      name: "Construction Test Station",
      type: "orbital",
      operatorType: "player",
      operatorId,
      status: "under_construction",
      services: ["trade"],
    });
    await expect(
      service.update(constructionId, operatorId, { status: "operational" }),
    ).rejects.toMatchObject({ code: "CONSTRUCTION_INCOMPLETE" });

    expect(await service.update(id, operatorId, { status: "disabled" })).toMatchObject({
      status: "disabled",
      services: [],
    });
    expect(await service.update(id, operatorId, { status: "operational" })).toMatchObject({
      status: "operational",
      services: ["repair", "trade"],
    });
    expect(await service.update(id, operatorId, { services: ["trade"] })).toMatchObject({
      status: "operational",
      services: ["trade"],
    });
    // Nobody gets a new service without building it.
    await expect(
      service.update(id, operatorId, { services: ["trade", "storage"] }),
    ).rejects.toMatchObject({ code: "STATION_SERVICE_UNAVAILABLE" });
  });

  it("validates station input before writing", async () => {
    if (!raw) throw new Error("Missing database");
    const service = new StationService(raw);
    await expect(
      service.create({
        systemId,
        name: " ",
        type: "orbital",
        operatorType: "npc",
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    await expect(
      service.create({
        systemId,
        name: "Invalid operator",
        type: "orbital",
        operatorType: "player",
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  });
});
