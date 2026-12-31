import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { apiRequest } from "../src/client/api/http.js";
import { createReleaseWatch } from "../src/client/api/release.js";
import {
  germanServerMessage,
  localizeServerMessage,
} from "../src/client/preferences/serverMessages.js";

const refusal = () =>
  vi.fn<typeof fetch>().mockResolvedValue(
    new Response(JSON.stringify({ error: { code: "ALREADY_MEMBER", message: "Base not found" } }), {
      status: 404,
      headers: { "content-type": "application/json" },
    }),
  );

describe("messages of the server", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("has German words for every message", () => {
    const messages = new Set<string>();
    for (const file of readdirSync("src/server", { recursive: true, encoding: "utf8" })) {
      if (!file.endsWith(".ts")) continue;
      const source = readFileSync(join("src/server", file), "utf8");
      for (const [, text] of source.matchAll(/new AppError\(\s*("(?:[^"\\]|\\.)*")/g)) {
        messages.add(JSON.parse(text!) as string);
      }
    }
    expect(messages.size).toBeGreaterThan(300);
    expect([...messages].filter((message) => !germanServerMessage(message))).toEqual([]);
  });

  it("covers messages that are put together", () => {
    for (const message of [
      "An unexpected error occurred",
      "Invalid shipId",
      "Crew name must contain 2 to 32 printable characters",
      "quantity exceeds the supported range",
      "x must be a safe integer between -5 and 5",
    ]) {
      expect(germanServerMessage(message), message).toBeDefined();
    }
  });

  it("follows the language of the page and keeps unknown messages", async () => {
    vi.stubGlobal("document", { documentElement: { lang: "de" } });
    await expect(apiRequest("/api/bases", {}, refusal())).rejects.toMatchObject({
      message: germanServerMessage("Base not found"),
      status: 404,
    });
    vi.stubGlobal("document", { documentElement: { lang: "en" } });
    await expect(apiRequest("/api/bases", {}, refusal())).rejects.toThrow("Base not found");
    expect(localizeServerMessage("Something new", "de")).toBe("Something new");
  });
});

describe("release of the client", () => {
  it("tells once that the server was updated", () => {
    const watch = createReleaseWatch();
    const listener = vi.fn();
    watch.subscribe(listener);
    watch.notice(null);
    watch.notice("a");
    watch.notice("a");
    expect(watch.isOutdated()).toBe(false);
    watch.notice("b");
    watch.notice("c");
    expect(watch.isOutdated()).toBe(true);
    expect(listener).toHaveBeenCalledOnce();
  });
});
