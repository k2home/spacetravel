import { createPersistenceConnection } from "./client.js";

export interface PersistenceDiagnostics {
  readonly invalidPlayerVersions: number;
  readonly invalidWorldSectors: number;
  readonly expiredPendingIdempotency: number;
  readonly duplicateWorldEvents: number;
}

export async function inspectPersistence(
  connectionString: string,
): Promise<PersistenceDiagnostics> {
  const connection = createPersistenceConnection(connectionString, 1);
  try {
    const [players] =
      await connection.client`SELECT count(*)::int AS count FROM player_states WHERE version < 1`;
    const [sectors] =
      await connection.client`SELECT count(*)::int AS count FROM world_sectors WHERE generator_version < 1 OR seed = ''`;
    const [pending] =
      await connection.client`SELECT count(*)::int AS count FROM idempotency_records WHERE status = 'pending' AND lease_expires_at < now()`;
    const [events] =
      await connection.client`SELECT count(*)::int AS count FROM (SELECT idempotency_key FROM world_events GROUP BY idempotency_key HAVING count(*) > 1) duplicates`;
    return {
      invalidPlayerVersions: players?.count ?? 0,
      invalidWorldSectors: sectors?.count ?? 0,
      expiredPendingIdempotency: pending?.count ?? 0,
      duplicateWorldEvents: events?.count ?? 0,
    };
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
