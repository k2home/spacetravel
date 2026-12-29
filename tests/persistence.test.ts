import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import postgres from "postgres";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { eq } from "drizzle-orm";
import { PostgresAuditSink } from "../src/server/persistence/audit.js";
import { PostgresIdempotencyStore } from "../src/server/persistence/idempotency.js";
import { createPersistenceConnection } from "../src/server/persistence/client.js";
import {
  OwnershipRepository,
  PlayerStateRepository,
  WorldEventRepository,
  WorldSectorRepository,
} from "../src/server/persistence/repositories.js";
import { auditEvents, playerStates } from "../src/server/persistence/schema.js";
import { GalaxyWorldService } from "../src/server/world/service.js";

const databaseUrl = process.env.DATABASE_URL;
const integration = databaseUrl ? describe : describe.skip;

integration("PostgreSQL persistence", () => {
  const connection = databaseUrl ? createPersistenceConnection(databaseUrl, 4) : null;
  const raw = databaseUrl ? postgres(databaseUrl, { max: 4, prepare: false }) : null;

  beforeAll(async () => {
    if (!connection) throw new Error("DATABASE_URL is required");
    await migrate(connection.db, { migrationsFolder: "migrations" });
  });

  afterAll(async () => {
    await Promise.all([connection?.close(), raw?.end({ timeout: 5 })]);
  });

  it("persists player state and rejects stale concurrent writes", async () => {
    if (!connection) throw new Error("Missing database");
    const repository = new PlayerStateRepository(connection);
    const playerId = randomUUID();
    expect((await repository.save(playerId, { credits: 25 }, 0)).version).toBe(1);
    expect((await repository.save(playerId, { credits: 30 }, 1)).version).toBe(2);
    await expect(repository.save(playerId, { credits: 99 }, 1)).rejects.toMatchObject({
      code: "PERSISTENCE_CONFLICT",
    });
    expect((await repository.get(playerId))?.state.credits).toBe(30);
  });

  it("enforces unique sector coordinates and unique entity ownership", async () => {
    if (!connection) throw new Error("Missing database");
    const sectors = new WorldSectorRepository(connection);
    const sector = {
      x: 7,
      y: -2,
      z: 1,
      seed: "test-seed",
      generatorVersion: 1,
      state: { stars: 4 },
      generatedAt: new Date(),
    };
    expect(await sectors.saveIfAbsent(sector)).toBe(true);
    expect(await sectors.saveIfAbsent(sector)).toBe(false);
    const ownership = new OwnershipRepository(connection);
    const entityId = "planet-" + randomUUID();
    expect(await ownership.claim("planet", entityId, "player", "a")).toBe(true);
    expect(await ownership.claim("planet", entityId, "crew", "b")).toBe(false);
    expect(await ownership.transfer("planet", entityId, "player", "wrong", "crew", "b")).toBe(
      false,
    );
    expect(await ownership.transfer("planet", entityId, "player", "a", "crew", "b")).toBe(true);
  });

  it("deduplicates persistent world events by idempotency key", async () => {
    if (!connection) throw new Error("Missing database");
    const events = new WorldEventRepository(connection);
    const event = {
      aggregateType: "sector",
      aggregateId: "7:-2:1",
      eventType: "sector.generated",
      payload: { generatorVersion: 1 },
      idempotencyKey: "event-" + randomUUID(),
      occurredAt: new Date(),
    };
    expect(await events.append(event)).toBe(true);
    expect(await events.append(event)).toBe(false);
  });

  it("claims and replays idempotency records across store instances", async () => {
    if (!raw) throw new Error("Missing database");
    const storeA = new PostgresIdempotencyStore<{ ok: boolean }>(raw);
    const storeB = new PostgresIdempotencyStore<{ ok: boolean }>(raw);
    const key = "test:" + randomUUID();
    const now = Date.now();
    const claim = await storeA.claim(key, "fingerprint", now + 10_000, now);
    expect(claim.status).toBe("claimed");
    if (claim.status !== "claimed") return;
    expect((await storeB.claim(key, "fingerprint", now + 10_000, now)).status).toBe("in_progress");
    await storeA.complete(key, claim.leaseToken, {
      fingerprint: "fingerprint",
      value: { ok: true },
      expiresAt: now + 60_000,
    });
    const [stored] = await raw`
      SELECT jsonb_typeof(result) AS result_type
      FROM idempotency_records
      WHERE idempotency_key = ${key}
    `;
    expect(stored?.result_type).toBe("object");
    const replay = await storeB.claim(key, "fingerprint", now + 10_000, now);
    expect(replay.status).toBe("completed");
    if (replay.status === "completed") expect(replay.record.value).toEqual({ ok: true });
    expect((await storeB.claim(key, "different", now + 10_000, now)).status).toBe("conflict");
  });

  it("materializes discoveries atomically and preserves the first discoverer", async () => {
    if (!connection) throw new Error("Missing database");
    const world = new GalaxyWorldService(
      connection.client,
      "phase5-integration-root-seed-long-enough",
    );
    const coordinates = { x: 12001, y: -4200, z: 37 };
    const sector = world.previewSector(coordinates);
    const system = sector.systems[0]!;
    const results = await Promise.all([
      world.discoverSystem(coordinates, system.id, "pilot-alpha"),
      world.discoverSystem(coordinates, system.id, "pilot-beta"),
    ]);
    expect(results.filter((result) => !result.alreadyDiscovered)).toHaveLength(1);
    expect(results.every((result) => result.systemId === system.id)).toBe(true);
    const rows =
      await connection.client`SELECT discoverer_id, first_discoverer FROM system_discoveries WHERE system_id = ${system.id}`;
    expect(rows).toHaveLength(1);
    expect(["pilot-alpha", "pilot-beta"]).toContain(String(rows[0]?.discoverer_id));
    expect(Boolean(rows[0]?.first_discoverer)).toBe(!system.npcPresence);
    const publicDiscovery = await world.getPublicDiscovery(system.id);
    expect(publicDiscovery).toMatchObject({
      systemId: system.id,
      firstDiscoverer: !system.npcPresence,
    });
    expect(publicDiscovery).not.toHaveProperty("discovererId");
    const events =
      await connection.client`SELECT id FROM world_events WHERE idempotency_key = ${"system-discovered:" + system.id}`;
    expect(events).toHaveLength(1);
    const sectorRow =
      await connection.client`SELECT state FROM world_sectors WHERE x = ${coordinates.x} AND y = ${coordinates.y} AND z = ${coordinates.z}`;
    expect(sectorRow[0]?.state).not.toHaveProperty("systems");
  });

  it("rejects discovery attempts for systems outside the selected sector", async () => {
    if (!connection) throw new Error("Missing database");
    const world = new GalaxyWorldService(
      connection.client,
      "phase5-integration-root-seed-long-enough",
    );
    await expect(
      world.discoverSystem({ x: 1, y: 2, z: 3 }, "sys_not-in-this-sector", "pilot"),
    ).rejects.toThrow(/does not belong/i);
  });

  it("persists append-only audit events", async () => {
    if (!connection) throw new Error("Missing database");
    const sink = new PostgresAuditSink(connection.client);
    const actorId = "test-" + randomUUID();
    await sink.append({
      occurredAt: new Date().toISOString(),
      actorId,
      action: "test.write",
      targetType: "test",
      targetId: "1",
      metadata: { safe: true },
    });
    const rows = await connection.db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.actorId, actorId));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.metadata.safe).toBe(true);
    await expect(
      raw!`UPDATE audit_events SET action = 'tampered' WHERE actor_id = ${actorId}`,
    ).rejects.toThrow(/append-only/);
    await expect(raw!`DELETE FROM audit_events WHERE actor_id = ${actorId}`).rejects.toThrow(
      /append-only/,
    );
  });

  it("rolls back failed transactional writes", async () => {
    if (!connection) throw new Error("Missing database");
    const playerId = randomUUID();
    await expect(
      connection.db.transaction(async (tx) => {
        await tx.insert(playerStates).values({ playerId, state: { credits: 100 }, version: 1 });
        throw new Error("abort");
      }),
    ).rejects.toThrow("abort");
    const rows = await connection.db
      .select()
      .from(playerStates)
      .where(eq(playerStates.playerId, playerId));
    expect(rows).toHaveLength(0);
  });
});
