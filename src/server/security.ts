import type { IncomingMessage, ServerResponse } from "node:http";
import { AppError } from "./errors.js";
import type { Clock } from "./clock.js";

export interface Principal {
  readonly subject: string;
  readonly permissions: ReadonlySet<string>;
}

export interface HttpContext {
  readonly request: IncomingMessage;
  readonly response: ServerResponse;
  principal?: Principal;
  body?: unknown;
}

export type Next = () => Promise<void>;
export type Middleware = (context: HttpContext, next: Next) => Promise<void>;
export type PrincipalResolver = (token: string) => Promise<Principal | null>;

export function compose(middleware: readonly Middleware[]): Middleware {
  return async (context, outerNext) => {
    let lastIndex = -1;
    const dispatch = async (index: number): Promise<void> => {
      if (index <= lastIndex) throw new Error("Middleware next() called more than once");
      lastIndex = index;
      const current = middleware[index];
      if (current) await current(context, () => dispatch(index + 1));
      else await outerNext();
    };
    await dispatch(0);
  };
}

export function authentication(resolver: PrincipalResolver): Middleware {
  return async (context, next) => {
    const header = context.request.headers.authorization;
    const match = header?.match(/^Bearer ([A-Za-z0-9._~+/-]+=*)$/);
    if (!match) throw new AppError("Authentication required", 401, "UNAUTHENTICATED");
    const principal = await resolver(match[1]!);
    if (!principal) throw new AppError("Invalid credentials", 401, "UNAUTHENTICATED");
    context.principal = principal;
    await next();
  };
}

export function authorization(...required: string[]): Middleware {
  return async (context, next) => {
    const principal = context.principal;
    if (!principal) throw new AppError("Authentication required", 401, "UNAUTHENTICATED");
    if (required.some((permission) => !principal.permissions.has(permission))) {
      throw new AppError("Insufficient permissions", 403, "FORBIDDEN");
    }
    await next();
  };
}

export interface RateLimitOptions {
  readonly capacity: number;
  readonly refillPerSecond: number;
  readonly clock?: Clock;
}

interface Bucket {
  tokens: number;
  updatedAt: number;
}

export function rateLimit(options: RateLimitOptions): Middleware {
  if (!Number.isFinite(options.capacity) || options.capacity < 1 ||
      !Number.isFinite(options.refillPerSecond) || options.refillPerSecond <= 0) {
    throw new Error("Invalid rate limit configuration");
  }
  const clock = options.clock ?? { now: () => new Date(), nowMs: () => Date.now() };
  const buckets = new Map<string, Bucket>();
  return async (context, next) => {
    // Do not trust X-Forwarded-For unless a trusted proxy policy is explicitly configured.
    const key = context.principal?.subject ?? context.request.socket.remoteAddress ?? "unknown";
    const now = clock.nowMs();
    const previous = buckets.get(key) ?? { tokens: options.capacity, updatedAt: now };
    const elapsed = Math.max(0, now - previous.updatedAt) / 1000;
    previous.tokens = Math.min(options.capacity, previous.tokens + elapsed * options.refillPerSecond);
    previous.updatedAt = now;
    if (previous.tokens < 1) {
      buckets.set(key, previous);
      throw new AppError("Too many requests", 429, "RATE_LIMITED");
    }
    previous.tokens -= 1;
    buckets.set(key, previous);
    await next();
  };
}

export interface JsonSchema<T> {
  parse(value: unknown): T;
}

export async function readJsonBody<T>(
  request: IncomingMessage,
  schema: JsonSchema<T>,
  maxBytes = 1_048_576,
): Promise<T> {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) {
    throw new Error("maxBytes must be a positive integer");
  }
  const contentType = request.headers["content-type"]?.split(";")[0]?.trim().toLowerCase();
  if (contentType !== "application/json") {
    throw new AppError("Content-Type must be application/json", 415, "UNSUPPORTED_MEDIA_TYPE");
  }
  const declaredLength = Number(request.headers["content-length"] ?? 0);
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    throw new AppError("Request body too large", 413, "PAYLOAD_TOO_LARGE");
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > maxBytes) {
      request.destroy();
      throw new AppError("Request body too large", 413, "PAYLOAD_TOO_LARGE");
    }
    chunks.push(buffer);
  }
  let value: unknown;
  try {
    value = JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
  } catch {
    throw new AppError("Malformed JSON body", 400, "INVALID_JSON");
  }
  try {
    return schema.parse(value);
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError("Request validation failed", 400, "VALIDATION_FAILED");
  }
}
