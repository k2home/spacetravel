import type { Sql } from "postgres";
import { createPersistenceConnection } from "./client.js";

export interface PersistenceDiagnostics {
  readonly invalidPlayerVersions: number;
  readonly invalidWorldSectors: number;
  readonly expiredPendingIdempotency: number;
  readonly duplicateWorldEvents: number;
  readonly inventoryCapacityViolations: number;
  readonly inventoryOperationsWithoutEvents: number;
}

/** Every count should be zero. */
export async function inspectDatabase(sql: Sql): Promise<PersistenceDiagnostics> {
  const [players] = await sql`SELECT count(*)::int AS count FROM player_states WHERE version < 1`;
  const [sectors] =
    await sql`SELECT count(*)::int AS count FROM world_sectors WHERE generator_version < 1 OR seed = ''`;
  const [pending] =
    await sql`SELECT count(*)::int AS count FROM idempotency_records WHERE status = 'pending' AND lease_expires_at < now()`;
  const [events] =
    await sql`SELECT count(*)::int AS count FROM (SELECT idempotency_key FROM world_events GROUP BY idempotency_key HAVING count(*) > 1) duplicates`;
  const [capacity] = await sql`SELECT count(*)::int AS count FROM (
    SELECT c.id FROM inventory_containers c
    LEFT JOIN inventory_stacks s ON s.container_id=c.id
    LEFT JOIN item_definitions d ON d.item_id=s.item_id AND d.version=s.definition_version
    GROUP BY c.id, c.capacity_weight_grams, c.capacity_volume_cm3
    HAVING COALESCE(SUM(s.quantity::numeric*d.unit_weight_grams::numeric),0)>c.capacity_weight_grams
      OR COALESCE(SUM(s.quantity::numeric*d.unit_volume_cm3::numeric),0)>c.capacity_volume_cm3
  ) violations`;
  const [operations] = await sql`SELECT count(*)::int AS count FROM inventory_operations o
    WHERE NOT EXISTS (SELECT 1 FROM inventory_events e WHERE e.operation_key=o.idempotency_key)`;
  return {
    invalidPlayerVersions: players?.count ?? 0,
    invalidWorldSectors: sectors?.count ?? 0,
    expiredPendingIdempotency: pending?.count ?? 0,
    duplicateWorldEvents: events?.count ?? 0,
    inventoryCapacityViolations: capacity?.count ?? 0,
    inventoryOperationsWithoutEvents: operations?.count ?? 0,
  };
}

export async function inspectPersistence(
  connectionString: string,
): Promise<PersistenceDiagnostics> {
  const connection = createPersistenceConnection(connectionString, 1);
  try {
    return await inspectDatabase(connection.client);
  } finally {
    await connection.close();
  }
}

if (process.argv[1]?.endsWith("/diagnostics.js") || process.argv[1]?.endsWith("/diagnostics.ts")) {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is required");
  const result = await inspectPersistence(connectionString);
  process.stdout.write(JSON.stringify(result, null, 2) + "\n");
  if (Object.values(result).some((count) => count > 0)) process.exitCode = 1;
}
