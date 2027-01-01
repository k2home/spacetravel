import { randomUUID } from "node:crypto";
import { planetTrait } from "../src/server/world/traits.js";

/** Special planets change what bases can do, so tests with exact numbers need a plain one. */
export function plainPlanetId(type: Parameters<typeof planetTrait>[0]["type"]): string {
  for (;;) {
    const id = "pln_" + randomUUID().replaceAll("-", "");
    if (!planetTrait({ id, type })) return id;
  }
}
