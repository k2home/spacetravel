import type { Sql } from "postgres";
import { describeError, log } from "./logger.js";

/** Provisional values (roadmap section 23). */
export const dueWorkConfig = {
  /** The pause doubles with each attempt. */
  firstRetrySeconds: 30,
  longestRetrySeconds: 3_600,
  /** Afterwards an administrator has to start the next attempt. */
  attempts: 10,
} as const;

/**
 * Works on everything that is due, each entry in a transaction of its own. An entry that fails
 * unexpectedly is set aside, so that it never keeps the others waiting. The dates of the entries
 * themselves stay in their tables: after a crash the next start simply finds them again.
 */
export async function eachDue<T>(
  sql: Sql,
  /** Null for work on behalf of a player, who has to learn about the error. */
  job: string | null,
  entries: readonly T[],
  idOf: (entry: T) => string,
  work: (entry: T) => Promise<unknown>,
): Promise<void> {
  if (job === null) {
    for (const entry of entries) await work(entry);
    return;
  }
  if (entries.length === 0) return;
  const rows = await sql<Array<{ item_id: string; waiting: boolean }>>`SELECT item_id,
      coalesce(retry_at > now(), true) AS waiting FROM failed_work WHERE job = ${job}`;
  const failed = new Map(rows.map((row) => [row.item_id, row.waiting]));
  for (const entry of entries) {
    const id = idOf(entry);
    if (failed.get(id)) continue;
    try {
      await work(entry);
    } catch (error) {
      const details = describeError(error);
      log("error", "Due work failed", { job, ...details });
      const { firstRetrySeconds, longestRetrySeconds, attempts } = dueWorkConfig;
      await sql`INSERT INTO failed_work (job, item_id, details, retry_at)
        VALUES (${job}, ${id}, ${JSON.stringify(details)}::text::jsonb,
          now() + make_interval(secs => ${firstRetrySeconds}))
        ON CONFLICT (job, item_id) DO UPDATE SET attempts = failed_work.attempts + 1,
          details = excluded.details, last_failed_at = now(),
          retry_at = CASE WHEN failed_work.attempts + 1 >= ${attempts} THEN NULL
            ELSE now() + make_interval(secs => least(${longestRetrySeconds},
              ${firstRetrySeconds} * 2 ^ failed_work.attempts)) END`;
      continue;
    }
    if (failed.has(id)) {
      await sql`DELETE FROM failed_work WHERE job = ${job} AND item_id = ${id}`;
    }
  }
}
