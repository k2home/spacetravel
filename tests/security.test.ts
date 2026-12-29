import { Readable } from "node:stream";
import type { IncomingMessage, ServerResponse } from "node:http";
import { describe, expect, it } from "vitest";
import { AuditLogger, InMemoryAuditSink } from "../src/server/audit.js";
import { systemClock } from "../src/server/clock.js";
import { AppError } from "../src/server/errors.js";
import {
  IdempotencyService,
  InMemoryIdempotencyStore,
} from "../src/server/idempotency.js";
import {
  authentication,
  authorization,
  rateLimit,
  readJsonBody,
  type HttpContext,
} from "../src/server/security.js";

function context(headers: Record<string, string> = {}): HttpContext {
  const request = {
    headers,
    socket: { remoteAddress: "127.0.0.1" },
  } as unknown as IncomingMessage;
  return { request, response: {} as ServerResponse };
}

describe("Phase 2 security foundations", () => {
  it(
    "authenticates bearer tokens through an injected credential provider",
    async () => {
    const middleware = authentication(async (token) =>
      token === "valid-token"
        ? { subject: "player-1", permissions: new Set(["ship:read"]) }
        : null,
    );
    const ctx = context({ authorization: "Bearer valid-token" });
    await middleware(ctx, async () => undefined);
    expect(ctx.principal?.subject).toBe("player-1");
    await expect(
      middleware(context(), async () => undefined),
    ).rejects.toMatchObject({ statusCode: 401 });
  });

  it("enforces explicit permissions", async () => {
    const middleware = authorization("crew:manage");
    const ctx = context();
    ctx.principal = {
      subject: "player-1",
      permissions: new Set(["ship:read"]),
    };
    await expect(
      middleware(ctx, async () => undefined),
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it("limits requests per principal and returns 429", async () => {
    const middleware = rateLimit({
      capacity: 1,
      refillPerSecond: 0.001,
    });
    const ctx = context();
    ctx.principal = { subject: "player-1", permissions: new Set() };
    await middleware(ctx, async () => undefined);
    await expect(
      middleware(ctx, async () => undefined),
    ).rejects.toMatchObject({ statusCode: 429 });
  });

  it("validates JSON bodies with a schema", async () => {
    const request = Readable.from([
      Buffer.from('{"name":"ship"}'),
    ]) as unknown as IncomingMessage;
    Object.assign(request, {
      headers: { "content-type": "application/json" },
    });
    const result = await readJsonBody(request, {
      parse(value: unknown) {
        if (
          typeof value !== "object" ||
          value === null ||
          !("name" in value)
        ) {
          throw new Error("name required");
        }
        return value.name as string;
      },
    });
    expect(result).toBe("ship");
  });

  it("rejects malformed JSON and oversized bodies", async () => {
    const malformed = Readable.from(["{"]) as unknown as IncomingMessage;
    Object.assign(malformed, {
      headers: { "content-type": "application/json" },
    });
    await expect(
      readJsonBody(malformed, { parse: (value) => value }),
    ).rejects.toMatchObject({ code: "INVALID_JSON" });

    const oversized = Readable.from(["12345"]) as unknown as IncomingMessage;
    Object.assign(oversized, {
      headers: { "content-type": "application/json" },
    });
    await expect(
      readJsonBody(oversized, { parse: (value) => value }, 4),
    ).rejects.toMatchObject({ statusCode: 413 });
  });

  it(
    "replays idempotent results and rejects key reuse with different input",
    async () => {
    const service = new IdempotencyService(
      new InMemoryIdempotencyStore<string>(),
      systemClock,
    );
    let calls = 0;
    const run = () =>
      service.execute(
        "player-1:transfer",
        "request-123456",
        { amount: 5 },
        async () => {
          calls += 1;
          return "transfer-1";
        },
      );
    expect(await run()).toBe("transfer-1");
    expect(await run()).toBe("transfer-1");
    expect(calls).toBe(1);
    await expect(
      service.execute(
        "player-1:transfer",
        "request-123456",
        { amount: 6 },
        async () => "other",
      ),
    ).rejects.toBeInstanceOf(AppError);
  });

  it(
    "rejects simultaneous duplicate commands while the first is running",
    async () => {
    const service = new IdempotencyService(
      new InMemoryIdempotencyStore<string>(),
      systemClock,
    );
    let finish!: (value: string) => void;
    const first = service.execute(
      "player-1:purchase",
      "purchase-123456",
      { item: "engine" },
      () => new Promise<string>((resolve) => {
        finish = resolve;
      }),
    );
    await Promise.resolve();
    await expect(
      service.execute(
        "player-1:purchase",
        "purchase-123456",
        { item: "engine" },
        async () => "duplicate",
      ),
    ).rejects.toMatchObject({ code: "IDEMPOTENCY_IN_PROGRESS" });
    finish("purchase-1");
    await expect(first).resolves.toBe("purchase-1");
  });

  it("writes immutable audit events with server timestamps", async () => {
    const sink = new InMemoryAuditSink();
    const audit = new AuditLogger(sink, systemClock);
    await audit.record(
      "admin-1",
      "player.suspend",
      "player",
      "player-2",
      { reasonCode: "abuse" },
    );
    expect(sink.snapshot()).toHaveLength(1);
    expect(sink.snapshot()[0]?.actorId).toBe("admin-1");
    expect(Object.isFrozen(sink.snapshot()[0])).toBe(true);
  });
});
