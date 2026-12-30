import { randomUUID } from "node:crypto";
import type { TransactionSql } from "postgres";

export type CrewNotice =
  | "crew.research"
  | "crew.project"
  | "crew.project.task"
  | "crew.staff.resting"
  | "crew.finance"
  | "crew.expense";

/** Tells all members of a crew, or only one of them. */
export async function notifyCrew(
  tx: TransactionSql,
  crewId: string,
  type: CrewNotice,
  subject: string,
  now: Date,
  playerId: string | null = null,
): Promise<void> {
  await tx`INSERT INTO world_events
    (aggregate_type, aggregate_id, event_type, payload, idempotency_key, occurred_at)
    SELECT 'player', member.player_id::text, ${type}::text,
      jsonb_build_object('crewName', crew.name, 'subject', ${subject}::text),
      ${type + ":" + randomUUID() + ":"}::text || member.player_id::text, ${now.toISOString()}
    FROM crew_members member JOIN crews crew ON crew.id = member.crew_id
    WHERE crew.id = ${crewId}::uuid
      AND (${playerId}::uuid IS NULL OR member.player_id = ${playerId}::uuid)`;
}
