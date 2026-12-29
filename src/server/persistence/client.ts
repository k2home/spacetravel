import postgres, { type Sql } from "postgres";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { schema } from "./schema.js";

export interface PersistenceConnection {
  readonly client: Sql;
  readonly db: PostgresJsDatabase<typeof schema>;
  close(): Promise<void>;
}

export function createPersistenceConnection(
  connectionString: string,
  maxConnections = 10,
): PersistenceConnection {
  let parsed: URL;
  try {
    parsed = new URL(connectionString);
  } catch {
    throw new Error("DATABASE_URL must be a valid PostgreSQL connection URL");
  }
  if (
    !["postgres:", "postgresql:"].includes(parsed.protocol) ||
    !parsed.hostname ||
    parsed.pathname.length < 2
  ) {
    throw new Error("DATABASE_URL must point to a PostgreSQL database");
  }
  if (!Number.isSafeInteger(maxConnections) || maxConnections < 1 || maxConnections > 100) {
    throw new Error("Database pool size must be between 1 and 100");
  }
  const client = postgres(connectionString, {
    max: maxConnections,
    connect_timeout: 10,
    idle_timeout: 20,
    prepare: false,
    onnotice: () => undefined,
  });
  const db = drizzle(client, { schema });
  return { client, db, close: () => client.end({ timeout: 5 }) };
}
