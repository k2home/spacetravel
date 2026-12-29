import { createHash } from "node:crypto";
import { AppError } from "./errors.js";
import type { Clock } from "./clock.js";

export interface IdempotencyRecord<T> {
  readonly fingerprint: string;
  readonly value: T;
  readonly expiresAt: number;
}

export interface IdempotencyStore<T> {
  get(key: string): Promise<IdempotencyRecord<T> | undefined>;
  putIfAbsent(key: string, record: IdempotencyRecord<T>): Promise<boolean>;
  delete(key: string): Promise<void>;
}

/**
 * Process-local implementation for development/tests. Production deployments must
 * provide a shared, transactional store (for example PostgreSQL) before scaling
 * beyond one process or promising replay protection across restarts.
 */
export class InMemoryIdempotencyStore<T> implements IdempotencyStore<T> {
  private readonly records = new Map<string, IdempotencyRecord<T>>();

  async get(key: string): Promise<IdempotencyRecord<T> | undefined> {
    return this.records.get(key);
  }

  async putIfAbsent(key: string, record: IdempotencyRecord<T>): Promise<boolean> {
    if (this.records.has(key)) return false;
    this.records.set(key, record);
    return true;
  }

  async delete(key: string): Promise<void> {
    this.records.delete(key);
  }
}

export class IdempotencyService<T> {
  private readonly inFlight = new Map<string, Promise<T>>();

  constructor(
    private readonly store: IdempotencyStore<T>,
    private readonly clock: Clock,
    private readonly ttlMs = 86_400_000,
  ) {
    if (!Number.isSafeInteger(ttlMs) || ttlMs < 1) throw new Error("ttlMs must be positive");
  }

  async execute(
    scope: string,
    key: string,
    input: unknown,
    operation: () => Promise<T>,
  ): Promise<T> {
    if (!scope.trim() || !/^[A-Za-z0-9._:-]{8,128}$/.test(key)) {
      throw new AppError("A valid Idempotency-Key is required", 400, "INVALID_IDEMPOTENCY_KEY");
    }
    const storageKey = scope + ":" + key;
    const fingerprint = createHash("sha256").update(JSON.stringify(input)).digest("hex");
    const existing = await this.store.get(storageKey);
    if (existing && existing.expiresAt > this.clock.nowMs()) {
      if (existing.fingerprint !== fingerprint) {
        throw new AppError("Idempotency key was reused with different input", 409, "IDEMPOTENCY_CONFLICT");
      }
      return existing.value;
    }
    if (existing) await this.store.delete(storageKey);

    const running = this.inFlight.get(storageKey);
    if (running) return running;

    const execution = (async () => {
      const result = await operation();
      const record = { fingerprint, value: result, expiresAt: this.clock.nowMs() + this.ttlMs };
      const inserted = await this.store.putIfAbsent(storageKey, record);
      if (!inserted) {
        const winner = await this.store.get(storageKey);
        if (!winner || winner.fingerprint !== fingerprint) {
          throw new AppError("Idempotency conflict", 409, "IDEMPOTENCY_CONFLICT");
        }
        return winner.value;
      }
      return result;
    })();
    this.inFlight.set(storageKey, execution);
    try {
      return await execution;
    } finally {
      this.inFlight.delete(storageKey);
    }
  }
}
