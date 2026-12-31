import { randomUUID } from "node:crypto";
import type { TransactionSql } from "postgres";
import { tradeConfig } from "../market/trade.js";
import { developmentConfig } from "./technology.js";

export type CrewNotice =
  | "crew.research"
  | "crew.project"
  | "crew.project.task"
  | "crew.staff.resting"
  | "crew.route"
  | "crew.operation.planned"
  | "crew.operation.started"
  | "crew.operation.finished"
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

/** Members learn about expenses that are large in themselves and for the treasury. */
export async function announceExpense(
  tx: TransactionSql,
  crewId: string,
  amount: bigint,
  balance: bigint,
  now: Date,
): Promise<void> {
  const { credits, share } = developmentConfig.highExpense;
  const scale = 10 ** tradeConfig.currency.fractionDigits;
  if (Number(amount) < credits * scale || Number(amount) < Number(balance) * share) return;
  const subject = `${Math.round(Number(amount) / scale)} ${tradeConfig.currency.name}`;
  await notifyCrew(tx, crewId, "crew.expense", subject, now);
}
