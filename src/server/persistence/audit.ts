import type { Sql, TransactionSql } from "postgres";
import { AuditLogger, type AuditEvent, type AuditSink } from "../audit.js";
import type { Clock } from "../clock.js";

export class PostgresAuditSink implements AuditSink {
  constructor(private readonly client: Sql) {}
  async append(event: AuditEvent): Promise<void> {
    const metadata = JSON.stringify(event.metadata);
    if (metadata === undefined) {
      throw new Error("Audit metadata must be JSON serializable");
    }
    await this.client`
      INSERT INTO audit_events (occurred_at, actor_id, action, target_type, target_id, metadata)
      VALUES (${event.occurredAt}, ${event.actorId}, ${event.action},
        ${event.targetType}, ${event.targetId}, ${metadata}::text::jsonb)
    `;
  }
}

/** Commits together with the change it documents, so neither exists without the other. */
export async function recordWithin(
  tx: TransactionSql,
  clock: Clock,
  ...event: Parameters<AuditLogger["record"]>
): Promise<void> {
  const sink = new PostgresAuditSink(tx as unknown as Sql);
  await new AuditLogger(sink, clock).record(...event);
}
