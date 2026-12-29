import type { Sql } from "postgres";
import type { AuditEvent, AuditSink } from "../audit.js";

export class PostgresAuditSink implements AuditSink {
  constructor(private readonly client: Sql) {}
  async append(event: AuditEvent): Promise<void> {
    await this.client`
      INSERT INTO audit_events (occurred_at, actor_id, action, target_type, target_id, metadata)
      VALUES (${new Date(event.occurredAt)}, ${event.actorId}, ${event.action},
        ${event.targetType}, ${event.targetId}, ${JSON.stringify(event.metadata)}::jsonb)
    `;
  }
}
