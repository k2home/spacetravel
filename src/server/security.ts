import { isIP } from "node:net";
import type { IncomingMessage, ServerResponse } from "node:http";
import { AppError } from "./errors.js";
import type { Clock } from "./clock.js";

/**
 * Headers for the browser client. Only own scripts and own connections are allowed, so injected
 * markup can neither run code nor send data elsewhere. React sets some styles as attributes.
 */
export const clientSecurityHeaders: Readonly<Record<string, string>> = {
  "content-security-policy": [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "media-src 'self'",
    "connect-src 'self'",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "form-action 'self'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
  ].join("; "),
  "cross-origin-opener-policy": "same-origin",
  "permissions-policy": "camera=(), geolocation=(), microphone=(), payment=()",
  "referrer-policy": "strict-origin-when-cross-origin",
  "x-content-type-options": "nosniff",
};

export interface Principal {
  readonly subject: string;
  readonly permissions: ReadonlySet<string>;
}

export interface HttpContext {
  readonly request: IncomingMessage;
  readonly response: ServerResponse;
  principal?: Principal;
  accountSession?: { readonly token: string; readonly sessionId: string };
  body?: unknown;
}

export type Next = () => Promise<void>;
export type Middleware = (context: HttpContext, next: Next) => Promise<void>;
export type PrincipalResolver = (token: string) => Promise<Principal | null>;

export function compose(middleware: readonly Middleware[]): Middleware {
  return async (context, outerNext) => {
    let lastIndex = -1;
    const dispatch = async (index: number): Promise<void> => {
      if (index <= lastIndex) {
        throw new Error("Middleware next() called more than once");
      }
      lastIndex = index;
      const current = middleware[index];
      if (current) {
        await current(context, () => dispatch(index + 1));
      } else {
        await outerNext();
      }
    };
    await dispatch(0);
  };
}

export function authentication(resolver: PrincipalResolver): Middleware {
  return async (context, next) => {
    const header = context.request.headers.authorization;
    const match = header?.match(/^Bearer ([A-Za-z0-9._~+/-]+=*)$/);
    if (!match) {
      throw new AppError("Authentication required", 401, "UNAUTHENTICATED");
    }
    const principal = await resolver(match[1]!);
    if (!principal) {
      throw new AppError("Invalid credentials", 401, "UNAUTHENTICATED");
    }
    context.principal = principal;
    await next();
  };
}

export function authorization(...required: string[]): Middleware {
  return async (context, next) => {
    const principal = context.principal;
    if (!principal) {
      throw new AppError("Authentication required", 401, "UNAUTHENTICATED");
    }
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
  readonly maxBuckets?: number;
  /** Who is counted. Without it, the signed-in account or else the address. */
  readonly key?: (request: IncomingMessage) => string;
}

interface Bucket {
  tokens: number;
  updatedAt: number;
}

const forwardedAddresses = new WeakMap<IncomingMessage, string>();

/** Only for a configured proxy. Its own entry is the last one, everything before is a claim. */
export function trustForwardedAddress(request: IncomingMessage): void {
  const header = request.headers["x-forwarded-for"];
  const address = (Array.isArray(header) ? header.join(",") : header)?.split(",").at(-1)?.trim();
  if (address && isIP(address)) forwardedAddresses.set(request, address);
}

export const clientAddress = (request: IncomingMessage): string =>
  forwardedAddresses.get(request) ?? request.socket.remoteAddress ?? "unknown";

export function rateLimit(
  options: RateLimitOptions,
): (context: Pick<HttpContext, "request" | "principal">, next: Next) => Promise<void> {
  const maxBuckets = options.maxBuckets ?? 10_000;
  if (
    !Number.isFinite(options.capacity) ||
    options.capacity < 1 ||
    !Number.isFinite(options.refillPerSecond) ||
    options.refillPerSecond <= 0 ||
    !Number.isSafeInteger(maxBuckets) ||
    maxBuckets < 1
  ) {
    throw new Error("Invalid rate limit configuration");
  }
  const clock = options.clock ?? {
    now: () => new Date(),
    nowMs: () => Date.now(),
  };
  const buckets = new Map<string, Bucket>();
  let requestCount = 0;

  return async (context, next) => {
    const key =
      options.key?.(context.request) ??
      context.principal?.subject ??
      clientAddress(context.request);
    const now = clock.nowMs();
    const previous = buckets.get(key) ?? {
      tokens: options.capacity,
      updatedAt: now,
    };
    const elapsed = Math.max(0, now - previous.updatedAt) / 1000;
    previous.tokens = Math.min(
      options.capacity,
      previous.tokens + elapsed * options.refillPerSecond,
    );
    previous.updatedAt = now;

    if (previous.tokens < 1) {
      buckets.set(key, previous);
      throw new AppError("Too many requests", 429, "RATE_LIMITED");
    }

    previous.tokens -= 1;
    buckets.set(key, previous);
    requestCount += 1;
    if (buckets.size > maxBuckets) {
      const oldest = buckets.keys().next().value;
      if (oldest !== undefined) buckets.delete(oldest);
    } else if (requestCount % 1000 === 0) {
      for (const [bucketKey, bucket] of buckets) {
        if (now - bucket.updatedAt > 60_000) buckets.delete(bucketKey);
      }
    }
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

  const rawLength = request.headers["content-length"];
  if (rawLength !== undefined) {
    const declaredLength = Number(rawLength);
    if (!Number.isSafeInteger(declaredLength) || declaredLength < 0) {
      throw new AppError("Invalid Content-Length", 400, "INVALID_CONTENT_LENGTH");
    }
    if (declaredLength > maxBytes) {
      throw new AppError("Request body too large", 413, "PAYLOAD_TOO_LARGE");
    }
  }

  const chunks: Buffer[] = [];
  let size = 0;
  let tooLarge = false;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > maxBytes) {
      tooLarge = true;
    } else if (!tooLarge) {
      chunks.push(buffer);
    }
  }
  if (tooLarge) {
    throw new AppError("Request body too large", 413, "PAYLOAD_TOO_LARGE");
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
