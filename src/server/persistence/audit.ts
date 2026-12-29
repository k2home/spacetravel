import type { Sql } from "postgres";
import type { AuditEvent, AuditSink } from "../audit.js";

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
        ${event.targetType}, ${event.targetId}, ${this.client.json(metadata)})
    `;
  }
}
