import type { Clock } from "./clock.js";

export interface AuditEvent {
  readonly occurredAt: string;
  readonly actorId: string;
  readonly action: string;
  readonly targetType: string;
  readonly targetId: string;
  readonly metadata: Readonly<Record<string, string | number | boolean>>;
}

export interface AuditSink {
  /** Implementations must append; updates and deletes are not part of this contract. */
  append(event: AuditEvent): Promise<void>;
}

export class AuditLogger {
  constructor(
    private readonly sink: AuditSink,
    private readonly clock: Clock,
  ) {}

  async record(
    actorId: string,
    action: string,
    targetType: string,
    targetId: string,
    metadata: Readonly<Record<string, string | number | boolean>> = {},
  ): Promise<void> {
    if (
      ![actorId, action, targetType, targetId].every((value) => value.trim())
    ) {
      throw new Error("Audit identity fields must not be empty");
    }
    await this.sink.append(
      Object.freeze({
        occurredAt: this.clock.now().toISOString(),
        actorId,
        action,
        targetType,
        targetId,
        metadata: Object.freeze({ ...metadata }),
      }),
    );
  }
}

/** Test/development sink. Use an append-only persistent sink in production. */
export class InMemoryAuditSink implements AuditSink {
  private readonly events: AuditEvent[] = [];

  async append(event: AuditEvent): Promise<void> {
    this.events.push(event);
  }

  snapshot(): readonly AuditEvent[] {
    return Object.freeze([...this.events]);
  }
}
