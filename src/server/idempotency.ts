import { createHash, randomUUID } from "node:crypto";
import { AppError } from "./errors.js";
import type { Clock } from "./clock.js";

export interface IdempotencyRecord<T> {
  readonly fingerprint: string;
  readonly value: T;
  readonly expiresAt: number;
}

export type IdempotencyClaim<T> =
  | { readonly status: "claimed"; readonly leaseToken: string }
  | { readonly status: "completed"; readonly record: IdempotencyRecord<T> }
  | { readonly status: "in_progress" }
  | { readonly status: "conflict" };

export interface IdempotencyStore<T> {
  /**
   * Must atomically reserve a key. Persistent implementations must use a
   * transaction/unique constraint so concurrent processes cannot both execute.
   */
  claim(
    key: string,
    fingerprint: string,
    leaseExpiresAt: number,
    now: number,
  ): Promise<IdempotencyClaim<T>>;
  complete(
    key: string,
    leaseToken: string,
    record: IdempotencyRecord<T>,
  ): Promise<void>;
  release(key: string, leaseToken: string): Promise<void>;
}

/**
 * Process-local implementation for development/tests. Production deployments
 * must inject a shared transactional store before running multiple processes.
 */
export class InMemoryIdempotencyStore<T> implements IdempotencyStore<T> {
  private readonly records = new Map<
    string,
    | {
        status: "pending";
        fingerprint: string;
        leaseExpiresAt: number;
        leaseToken: string;
      }
    | { status: "completed"; record: IdempotencyRecord<T> }
  >();

  async claim(
    key: string,
    fingerprint: string,
    leaseExpiresAt: number,
    now: number,
  ): Promise<IdempotencyClaim<T>> {
    const current = this.records.get(key);
    if (current?.status === "completed") {
      if (current.record.expiresAt <= now) {
        this.records.delete(key);
      } else if (current.record.fingerprint !== fingerprint) {
        return { status: "conflict" };
      } else {
        return { status: "completed", record: current.record };
      }
    } else if (current?.status === "pending") {
      if (current.leaseExpiresAt > now) {
        return current.fingerprint === fingerprint
          ? { status: "in_progress" }
          : { status: "conflict" };
      }
      this.records.delete(key);
    }

    const leaseToken = randomUUID();
    this.records.set(key, {
      status: "pending",
      fingerprint,
      leaseExpiresAt,
      leaseToken,
    });
    return { status: "claimed", leaseToken };
  }

  async complete(
    key: string,
    leaseToken: string,
    record: IdempotencyRecord<T>,
  ): Promise<void> {
    const current = this.records.get(key);
    if (
      current?.status !== "pending" ||
      current.leaseToken !== leaseToken ||
      current.fingerprint !== record.fingerprint
    ) {
      throw new AppError(
        "Idempotency lease was lost",
        409,
        "IDEMPOTENCY_LEASE_LOST",
      );
    }
    this.records.set(key, { status: "completed", record });
  }

  async release(key: string, leaseToken: string): Promise<void> {
    const current = this.records.get(key);
    if (
      current?.status === "pending" &&
      current.leaseToken === leaseToken
    ) {
      this.records.delete(key);
    }
  }
}

export class IdempotencyService<T> {
  constructor(
    private readonly store: IdempotencyStore<T>,
    private readonly clock: Clock,
    private readonly ttlMs = 86_400_000,
    private readonly leaseMs = 30_000,
  ) {
    if (
      !Number.isSafeInteger(ttlMs) ||
      ttlMs < 1 ||
      !Number.isSafeInteger(leaseMs) ||
      leaseMs < 1
    ) {
      throw new Error("Idempotency TTL and lease must be positive integers");
    }
  }

  async execute(
    scope: string,
    key: string,
    input: unknown,
    operation: () => Promise<T>,
  ): Promise<T> {
    if (!scope.trim() || !/^[A-Za-z0-9._:-]{8,128}$/.test(key)) {
      throw new AppError(
        "A valid Idempotency-Key is required",
        400,
        "INVALID_IDEMPOTENCY_KEY",
      );
    }

    let serialized: string | undefined;
    try {
      serialized = JSON.stringify(input);
    } catch {
      throw new AppError(
        "Input must be JSON serializable",
        400,
        "INVALID_INPUT",
      );
    }
    if (serialized === undefined) {
      throw new AppError(
        "Input must be JSON serializable",
        400,
        "INVALID_INPUT",
      );
    }

    const fingerprint = createHash("sha256")
      .update(serialized)
      .digest("hex");
    const storageKey = scope + ":" + key;
    const now = this.clock.nowMs();
    const claim = await this.store.claim(
      storageKey,
      fingerprint,
      now + this.leaseMs,
      now,
    );

    if (claim.status === "completed") return claim.record.value;
    if (claim.status === "conflict") {
      throw new AppError(
        "Idempotency key was reused with different input",
        409,
        "IDEMPOTENCY_CONFLICT",
      );
    }
    if (claim.status === "in_progress") {
      throw new AppError(
        "A request with this idempotency key is still processing",
        409,
        "IDEMPOTENCY_IN_PROGRESS",
      );
    }

    try {
      const value = await operation();
      await this.store.complete(storageKey, claim.leaseToken, {
        fingerprint,
        value,
        expiresAt: this.clock.nowMs() + this.ttlMs,
      });
      return value;
    } catch (error) {
      await this.store.release(storageKey, claim.leaseToken);
      throw error;
    }
  }
}
