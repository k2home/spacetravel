import { and, eq, sql } from "drizzle-orm";
import { AppError } from "../errors.js";
import type { PersistenceConnection } from "./client.js";
import { entityOwnership, playerStates, worldEvents, worldSectors } from "./schema.js";

export interface PlayerState {
  readonly playerId: string;
  readonly state: Record<string, unknown>;
  readonly version: number;
  readonly updatedAt: Date;
}

export class PlayerStateRepository {
  constructor(private readonly connection: PersistenceConnection) {}

  async get(playerId: string): Promise<PlayerState | null> {
    const [row] = await this.connection.db
      .select()
      .from(playerStates)
      .where(eq(playerStates.playerId, playerId))
      .limit(1);
    return row ?? null;
  }

  async isCrew(id: string): Promise<boolean> {
    const rows = await this.connection.db.execute(sql`SELECT 1 FROM crews WHERE id::text = ${id}`);
    return rows.length > 0;
  }

  async save(
    playerId: string,
    state: Record<string, unknown>,
    expectedVersion: number,
  ): Promise<PlayerState> {
    if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 0) {
      throw new AppError("Expected version must be a non-negative integer", 400, "INVALID_VERSION");
    }
    if (expectedVersion === 0) {
      const [created] = await this.connection.db
        .insert(playerStates)
        .values({ playerId, state, version: 1 })
        .onConflictDoNothing()
        .returning();
      if (created) return created;
      throw new AppError("Player state was concurrently created", 409, "PERSISTENCE_CONFLICT");
    }
    const [updated] = await this.connection.db
      .update(playerStates)
      .set({
        state,
        updatedAt: sql`now()`,
        version: sql`${playerStates.version} + 1`,
      })
      .where(and(eq(playerStates.playerId, playerId), eq(playerStates.version, expectedVersion)))
      .returning();
    if (!updated) throw new AppError("Player state version is stale", 409, "PERSISTENCE_CONFLICT");
    return updated;
  }
}

export interface SectorCoordinates {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export class WorldSectorRepository {
  constructor(private readonly connection: PersistenceConnection) {}

  async get(coordinates: SectorCoordinates) {
    const [row] = await this.connection.db
      .select()
      .from(worldSectors)
      .where(
        and(
          eq(worldSectors.x, coordinates.x),
          eq(worldSectors.y, coordinates.y),
          eq(worldSectors.z, coordinates.z),
        ),
      )
      .limit(1);
    return row ?? null;
  }

  async saveIfAbsent(
    input: SectorCoordinates & {
      seed: string;
      generatorVersion: number;
      state: Record<string, unknown>;
      generatedAt: Date;
    },
  ): Promise<boolean> {
    const inserted = await this.connection.db
      .insert(worldSectors)
      .values(input)
      .onConflictDoNothing()
      .returning({ x: worldSectors.x });
    return inserted.length === 1;
  }
}

export class WorldEventRepository {
  constructor(private readonly connection: PersistenceConnection) {}

  async append(event: {
    aggregateType: string;
    aggregateId: string;
    eventType: string;
    payload: Record<string, unknown>;
    idempotencyKey: string;
    occurredAt: Date;
  }): Promise<boolean> {
    const inserted = await this.connection.db
      .insert(worldEvents)
      .values(event)
      .onConflictDoNothing()
      .returning({ id: worldEvents.id });
    return inserted.length === 1;
  }
}

export class OwnershipRepository {
  constructor(private readonly connection: PersistenceConnection) {}

  async claim(
    entityType: string,
    entityId: string,
    ownerType: string,
    ownerId: string,
  ): Promise<boolean> {
    const inserted = await this.connection.db
      .insert(entityOwnership)
      .values({ entityType, entityId, ownerType, ownerId })
      .onConflictDoNothing()
      .returning({ entityId: entityOwnership.entityId });
    return inserted.length === 1;
  }

  async transfer(
    entityType: string,
    entityId: string,
    expectedOwnerType: string,
    expectedOwnerId: string,
    nextOwnerType: string,
    nextOwnerId: string,
  ): Promise<boolean> {
    const updated = await this.connection.db
      .update(entityOwnership)
      .set({ ownerType: nextOwnerType, ownerId: nextOwnerId })
      .where(
        and(
          eq(entityOwnership.entityType, entityType),
          eq(entityOwnership.entityId, entityId),
          eq(entityOwnership.ownerType, expectedOwnerType),
          eq(entityOwnership.ownerId, expectedOwnerId),
        ),
      )
      .returning({ entityId: entityOwnership.entityId });
    return updated.length === 1;
  }
}
