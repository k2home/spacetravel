import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { createPersistenceConnection } from "./client.js";

export async function runMigrations(
  connectionString: string,
  migrationsFolder = resolve(process.cwd(), "migrations"),
): Promise<void> {
  const connection = createPersistenceConnection(connectionString, 1);
  try {
    await migrate(connection.db, { migrationsFolder });
  } finally {
    await connection.close();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is required");
  await runMigrations(connectionString);
  process.stdout.write("Database migrations applied successfully.\n");
}
