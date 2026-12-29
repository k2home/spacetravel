import {
  bigserial,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

export const playerStates = pgTable("player_states", {
  playerId: uuid("player_id").primaryKey(),
  state: jsonb("state").$type<Record<string, unknown>>().notNull(),
  version: integer("version").notNull().default(1),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
});

export const worldSectors = pgTable(
  "world_sectors",
  {
    x: integer("x").notNull(),
    y: integer("y").notNull(),
    z: integer("z").notNull(),
    seed: text("seed").notNull(),
    generatorVersion: integer("generator_version").notNull(),
    state: jsonb("state").$type<Record<string, unknown>>().notNull(),
    generatedAt: timestamp("generated_at", { withTimezone: true, mode: "date" }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.x, table.y, table.z] })],
);

export const worldEvents = pgTable("world_events", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  aggregateType: text("aggregate_type").notNull(),
  aggregateId: text("aggregate_id").notNull(),
  eventType: text("event_type").notNull(),
  payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
  idempotencyKey: text("idempotency_key").notNull().unique(),
  occurredAt: timestamp("occurred_at", { withTimezone: true, mode: "date" }).notNull(),
});

export const entityOwnership = pgTable(
  "entity_ownership",
  {
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    ownerType: text("owner_type").notNull(),
    ownerId: text("owner_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.entityType, table.entityId] })],
);

export const idempotencyRecords = pgTable("idempotency_records", {
  key: text("idempotency_key").primaryKey(),
  fingerprint: text("fingerprint").notNull(),
  status: text("status").notNull(),
  leaseToken: uuid("lease_token"),
  leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true, mode: "date" }),
  result: jsonb("result"),
  expiresAt: timestamp("expires_at", { withTimezone: true, mode: "date" }),
});

export const auditEvents = pgTable("audit_events", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  occurredAt: timestamp("occurred_at", { withTimezone: true, mode: "date" }).notNull(),
  actorId: text("actor_id").notNull(),
  action: text("action").notNull(),
  targetType: text("target_type").notNull(),
  targetId: text("target_id").notNull(),
  metadata: jsonb("metadata").$type<Record<string, string | number | boolean>>().notNull(),
});

export const schema = {
  playerStates,
  worldSectors,
  worldEvents,
  entityOwnership,
  idempotencyRecords,
  auditEvents,
};
