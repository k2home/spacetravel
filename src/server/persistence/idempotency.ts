import { randomUUID } from "node:crypto";
import type { Sql } from "postgres";
import { AppError } from "../errors.js";
import type { IdempotencyClaim, IdempotencyRecord, IdempotencyStore } from "../idempotency.js";

interface StoredRecord {
  fingerprint: string;
  status: "pending" | "completed";
  lease_token: string | null;
  lease_expires_at: Date | null;
  result: unknown;
  expires_at: Date | null;
}

export class PostgresIdempotencyStore<T> implements IdempotencyStore<T> {
  constructor(private readonly client: Sql) {}

  async claim(
    key: string,
    fingerprint: string,
    leaseExpiresAt: number,
    now: number,
  ): Promise<IdempotencyClaim<T>> {
    const token = randomUUID();
    return this.client.begin(async (transaction) => {
      const inserted = await transaction`
        INSERT INTO idempotency_records (idempotency_key, fingerprint, status, lease_token, lease_expires_at)
        VALUES (${key}, ${fingerprint}, 'pending', ${token}, ${new Date(leaseExpiresAt).toISOString()})
        ON CONFLICT (idempotency_key) DO NOTHING RETURNING idempotency_key
      `;
      if (inserted.length > 0) return { status: "claimed", leaseToken: token };

      const rows = await transaction<StoredRecord[]>`
        SELECT fingerprint, status, lease_token, lease_expires_at, result, expires_at
        FROM idempotency_records WHERE idempotency_key = ${key} FOR UPDATE
      `;
      const current = rows[0];
      if (!current) throw new Error("Idempotency row disappeared during claim");
      if (
        current.status === "completed" &&
        current.expires_at &&
        current.expires_at.getTime() > now
      ) {
        if (current.fingerprint !== fingerprint) return { status: "conflict" };
        const record: IdempotencyRecord<T> = {
          fingerprint: current.fingerprint,
          value:
            (typeof current.result === "string"
              ? JSON.parse(current.result)
              : current.result) as T,
          expiresAt: current.expires_at.getTime(),
        };
        return { status: "completed", record };
      }
      if (
        current.status === "pending" &&
        current.lease_expires_at &&
        current.lease_expires_at.getTime() > now
      ) {
        return current.fingerprint === fingerprint
          ? { status: "in_progress" }
          : { status: "conflict" };
      }
      await transaction`
        UPDATE idempotency_records SET fingerprint = ${fingerprint}, status = 'pending',
          lease_token = ${token}, lease_expires_at = ${new Date(leaseExpiresAt).toISOString()}, result = NULL, expires_at = NULL
        WHERE idempotency_key = ${key}
      `;
      return { status: "claimed", leaseToken: token };
    });
  }

  async complete(key: string, leaseToken: string, record: IdempotencyRecord<T>): Promise<void> {
    let serialized: string | undefined;
    try {
      serialized = JSON.stringify(record.value);
    } catch {
      throw new AppError(
        "Idempotency result must be JSON serializable",
        500,
        "INVALID_IDEMPOTENCY_RESULT",
      );
    }
    if (serialized === undefined) {
      throw new AppError(
        "Idempotency result must be JSON serializable",
        500,
        "INVALID_IDEMPOTENCY_RESULT",
      );
    }
    const updated = await this.client`
      UPDATE idempotency_records SET status = 'completed', result = ${JSON.parse(serialized) as never},
        expires_at = ${new Date(record.expiresAt).toISOString()}, lease_token = NULL, lease_expires_at = NULL
      WHERE idempotency_key = ${key} AND lease_token = ${leaseToken}
        AND status = 'pending' AND fingerprint = ${record.fingerprint}
      RETURNING idempotency_key
    `;
    if (updated.length !== 1)
      throw new AppError("Idempotency lease was lost", 409, "IDEMPOTENCY_LEASE_LOST");
  }

  async release(key: string, leaseToken: string): Promise<void> {
    await this.client`DELETE FROM idempotency_records
      WHERE idempotency_key = ${key} AND lease_token = ${leaseToken} AND status = 'pending'`;
  }
}
