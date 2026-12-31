import { Readable } from "node:stream";
import type { IncomingMessage, ServerResponse } from "node:http";
import { describe, expect, it } from "vitest";
import { AuditLogger, InMemoryAuditSink } from "../src/server/audit.js";
import { systemClock } from "../src/server/clock.js";
import { loadConfig } from "../src/server/config.js";
import { AppError } from "../src/server/errors.js";
import { IdempotencyService, InMemoryIdempotencyStore } from "../src/server/idempotency.js";
import { anonymousPath, describeError } from "../src/server/logger.js";
import {
  authentication,
  authorization,
  clientAddress,
  clientSecurityHeaders,
  rateLimit,
  readJsonBody,
  trustForwardedAddress,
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
  it("authenticates bearer tokens via resolver", async () => {
    const middleware = authentication(async (token) =>
      token === "valid-token" ? { subject: "player-1", permissions: new Set(["ship:read"]) } : null,
    );
    const ctx = context({ authorization: "Bearer valid-token" });
    await middleware(ctx, async () => undefined);
    expect(ctx.principal?.subject).toBe("player-1");
    await expect(middleware(context(), async () => undefined)).rejects.toMatchObject({
      statusCode: 401,
    });
  });

  it("believes only the entry of the proxy about the address of a visitor", () => {
    const { request } = context({ "x-forwarded-for": "10.9.9.9, 203.0.113.7" });
    expect(clientAddress(request)).toBe("127.0.0.1");
    trustForwardedAddress(request);
    expect(clientAddress(request)).toBe("203.0.113.7");
    const broken = context({ "x-forwarded-for": "nonsense" }).request;
    trustForwardedAddress(broken);
    expect(clientAddress(broken)).toBe("127.0.0.1");
    expect(loadConfig({}).trustProxy).toBe(false);
    expect(loadConfig({ TRUST_PROXY: "true" }).trustProxy).toBe(true);
    expect(() => loadConfig({ TRUST_PROXY: "yes" })).toThrow("TRUST_PROXY");
  });

  it("enforces explicit permissions", async () => {
    const middleware = authorization("crew:manage");
    const ctx = context();
    ctx.principal = {
      subject: "player-1",
      permissions: new Set(["ship:read"]),
    };
    await expect(middleware(ctx, async () => undefined)).rejects.toMatchObject({ statusCode: 403 });
  });

  it("limits requests per principal and returns 429", async () => {
    const middleware = rateLimit({
      capacity: 1,
      refillPerSecond: 0.001,
    });
    const ctx = context();
    ctx.principal = { subject: "player-1", permissions: new Set() };
    await middleware(ctx, async () => undefined);
    await expect(middleware(ctx, async () => undefined)).rejects.toMatchObject({ statusCode: 429 });
  });

  it("counts by the given key, so players behind one address do not share a limit", async () => {
    const middleware = rateLimit({
      capacity: 1,
      refillPerSecond: 0.001,
      key: (request) => request.headers.cookie ?? "none",
    });
    const visitor = (cookie: string) => {
      const ctx = context();
      Object.assign(ctx.request, { headers: { cookie } });
      return middleware(ctx, async () => undefined);
    };
    await visitor("a");
    await visitor("b");
    await expect(visitor("a")).rejects.toMatchObject({ statusCode: 429 });
  });

  it("validates JSON bodies with a schema", async () => {
    const request = Readable.from([Buffer.from('{"name":"ship"}')]) as unknown as IncomingMessage;
    Object.assign(request, {
      headers: { "content-type": "application/json" },
    });
    const result = await readJsonBody(request, {
      parse(value: unknown) {
        if (typeof value !== "object" || value === null || !("name" in value)) {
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
    await expect(readJsonBody(malformed, { parse: (value) => value })).rejects.toMatchObject({
      code: "INVALID_JSON",
    });

    const oversized = Readable.from(["12345"]) as unknown as IncomingMessage;
    Object.assign(oversized, {
      headers: { "content-type": "application/json" },
    });
    await expect(readJsonBody(oversized, { parse: (value) => value }, 4)).rejects.toMatchObject({
      statusCode: 413,
    });
  });

  it("replays idempotent results and rejects changed input", async () => {
    const service = new IdempotencyService(new InMemoryIdempotencyStore<string>(), systemClock);
    let calls = 0;
    const run = () =>
      service.execute("player-1:transfer", "request-123456", { amount: 5 }, async () => {
        calls += 1;
        return "transfer-1";
      });
    expect(await run()).toBe("transfer-1");
    expect(await run()).toBe("transfer-1");
    expect(calls).toBe(1);
    await expect(
      service.execute("player-1:transfer", "request-123456", { amount: 6 }, async () => "other"),
    ).rejects.toBeInstanceOf(AppError);
  });

  it("rejects simultaneous duplicate commands", async () => {
    const service = new IdempotencyService(new InMemoryIdempotencyStore<string>(), systemClock);
    let finish!: (value: string) => void;
    const first = service.execute(
      "player-1:purchase",
      "purchase-123456",
      { item: "engine" },
      () =>
        new Promise<string>((resolve) => {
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
    await audit.record("admin-1", "player.suspend", "player", "player-2", { reasonCode: "abuse" });
    expect(sink.snapshot()).toHaveLength(1);
    expect(sink.snapshot()[0]?.actorId).toBe("admin-1");
    expect(Object.isFrozen(sink.snapshot()[0])).toBe(true);
  });
});

describe("logs and headers", () => {
  it("describes errors without their message", () => {
    const error = Object.assign(new Error('invalid input: "secret@example.invalid"'), {
      code: "22P02",
      detail: "Key (email)=(secret@example.invalid)",
    });
    const entry = describeError(error);
    expect(entry).toMatchObject({ error: "Error", code: "22P02" });
    expect(entry.places).not.toHaveLength(0);
    expect(JSON.stringify(entry)).not.toContain("secret");
    expect(describeError("secret")).toEqual({ error: "string" });
  });

  it("removes ids and queries from paths", () => {
    expect(anonymousPath("/api/x/0b8f7d9e-1c2d-4e3f-8a9b-0c1d2e3f4a5b/y?name=secret")).toBe(
      "/api/x/:id/y",
    );
  });

  it("allows the client neither inline scripts nor foreign hosts", () => {
    const policy = clientSecurityHeaders["content-security-policy"]!;
    expect(policy).toContain("default-src 'none'");
    expect(policy).toContain("script-src 'self';");
    expect(policy).not.toMatch(/unsafe-eval|https?:|\*/);
  });

  it("requires a strong previous key for second factors", () => {
    const key = "k".repeat(32);
    expect(
      loadConfig({ TOTP_ENCRYPTION_KEY: key, TOTP_ENCRYPTION_KEY_PREVIOUS: key })
        .previousTotpEncryptionKey,
    ).toBe(key);
    expect(() =>
      loadConfig({ TOTP_ENCRYPTION_KEY: key, TOTP_ENCRYPTION_KEY_PREVIOUS: "short" }),
    ).toThrow("TOTP_ENCRYPTION_KEY_PREVIOUS");
  });
});
