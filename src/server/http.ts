import type { IncomingMessage, ServerResponse } from "node:http";
import type { ApiPath, ApiResponses } from "../shared/contracts.js";
import { AppError } from "./errors.js";
import type { JsonSchema } from "./security.js";
import type { SectorCoordinates } from "./world/generator.js";

export const objectSchema = <T>(parse: (value: Record<string, unknown>) => T): JsonSchema<T> => ({
  parse(value) {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      throw new Error("Expected object");
    }
    return parse(value as Record<string, unknown>);
  },
});

export function stringField(value: unknown, name: string, max = 4096): string {
  if (typeof value !== "string" || value.length === 0 || value.length > max) {
    throw new AppError("Invalid " + name, 400, "VALIDATION_FAILED");
  }
  return value;
}

export function uuidField(value: unknown, name: string): string {
  const text = stringField(value, name, 36).toLowerCase();
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(text)) {
    throw new AppError("Invalid " + name, 400, "VALIDATION_FAILED");
  }
  return text;
}

export function quantityField(value: unknown, max = Number.MAX_SAFE_INTEGER): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1 || value > max) {
    throw new AppError("Invalid quantity", 400, "VALIDATION_FAILED");
  }
  return value;
}

export function sectorField(read: (key: "x" | "y" | "z") => unknown): SectorCoordinates {
  const coordinate = (key: "x" | "y" | "z") => {
    const value = read(key);
    if (typeof value !== "number" || !Number.isSafeInteger(value) || Math.abs(value) > 1_000_000) {
      throw new AppError("Invalid sector coordinate", 400, "VALIDATION_FAILED");
    }
    return value;
  };
  return { x: coordinate("x"), y: coordinate("y"), z: coordinate("z") };
}

export function send(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
  });
  response.end(JSON.stringify(body));
}

/** Answers a reading request with exactly what the contract promises for its address. */
export function reply<Path extends ApiPath>(
  response: ServerResponse,
  _path: Path,
  body: ApiResponses[Path],
): void {
  send(response, 200, body);
}

export function cookieValue(request: IncomingMessage, name: string): string | null {
  const header = request.headers.cookie;
  if (!header) return null;
  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0) continue;
    if (part.slice(0, separator).trim() === name) return part.slice(separator + 1).trim();
  }
  return null;
}

export const sessionCookieName = (secure: boolean) => (secure ? "__Host-st_session" : "st_session");
