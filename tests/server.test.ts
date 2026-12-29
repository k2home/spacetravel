import { afterEach, describe, expect, it } from "vitest";
import { createApplication } from "../src/server/app.js";
import { loadConfig } from "../src/server/config.js";
import { AppError, errorResponse } from "../src/server/errors.js";
import { JobRunner } from "../src/server/jobs.js";
import { ModuleRegistry } from "../src/server/modules.js";
import {
  authentication,
  authorization,
} from "../src/server/security.js";

const apps: Array<ReturnType<typeof createApplication>> = [];

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

describe("Backend-Grundsystem", () => {
  it("validiert Konfiguration und Standardwerte", () => {
    expect(loadConfig({ NODE_ENV: "test" }).port).toBe(3000);
    expect(() => loadConfig({ PORT: "0" })).toThrow(/PORT/);
    expect(() => loadConfig({ NODE_ENV: "invalid" })).toThrow(/NODE_ENV/);
  });

  it("liefert einheitliche und sichere Fehlerantworten", () => {
    expect(
      errorResponse(new AppError("No access", 403, "FORBIDDEN")).statusCode,
    ).toBe(403);
    expect(
      errorResponse(new Error("secret")).body.error.message,
    ).not.toContain("secret");
  });

  it("schließt Module in umgekehrter Registrierungsreihenfolge", async () => {
    const registry = new ModuleRegistry();
    const closed: string[] = [];
    await registry.register({
      name: "one",
      register: () => undefined,
      close: () => {
        closed.push("one");
      },
    });
    await registry.register({
      name: "two",
      register: () => undefined,
      close: () => {
        closed.push("two");
      },
    });
    await registry.close();
    expect(closed).toEqual(["two", "one"]);
    expect(() => registry.resolve("missing")).toThrow(/not registered/);
  });

  it("begrenzt parallele Hintergrundjobs", async () => {
    const runner = new JobRunner({
      concurrency: 1,
      retries: 0,
      retryDelayMs: 0,
    });
    let active = 0;
    let maxActive = 0;
    const job = {
      name: "test",
      run: async () => {
        active++;
        maxActive = Math.max(active, maxActive);
        await new Promise((resolve) => setTimeout(resolve, 5));
        active--;
      },
    };
    await Promise.all([runner.run(job), runner.run(job)]);
    await runner.close(100);
    expect(maxActive).toBe(1);
  });

  it("retryt fehlgeschlagene Jobs mit begrenzter Anzahl", async () => {
    const runner = new JobRunner({
      concurrency: 1,
      retries: 1,
      retryDelayMs: 0,
    });
    let attempts = 0;
    await runner.run({
      name: "retry",
      run: async () => {
        attempts++;
        if (attempts === 1) throw new Error("transient");
      },
    });
    expect(attempts).toBe(2);
    await runner.close(100);
  });

  it("stellt Health-, Readiness- und Serverzeit-Endpunkte bereit", async () => {
    const app = createApplication({
      host: "127.0.0.1",
      port: 0,
      nodeEnv: "test",
      shutdownTimeoutMs: 1000,
      jobConcurrency: 1,
    });
    apps.push(app);
    await app.listen();
    const address = app.server.address();
    if (!address || typeof address === "string") {
      throw new Error("Expected TCP address");
    }
    const base = "http://127.0.0.1:" + address.port;
    expect((await fetch(base + "/health")).status).toBe(200);
    expect((await fetch(base + "/ready")).status).toBe(200);
    const time = await fetch(base + "/time");
    expect(time.status).toBe(200);
    expect((await time.json()).iso).toBeTypeOf("string");
    expect((await fetch(base + "/missing")).status).toBe(404);
  });

  it("führt authentifizierte und autorisierte API-Routen aus", async () => {
    const app = createApplication({
      host: "127.0.0.1",
      port: 0,
      nodeEnv: "test",
      shutdownTimeoutMs: 1000,
      jobConcurrency: 1,
    });
    apps.push(app);
    const auth = authentication(async (token) =>
      token === "valid-token"
        ? { subject: "player-1", permissions: new Set(["ship:read"]) }
        : null,
    );
    app.router.add(
      "GET",
      "/api/ships",
      ({ response }) => {
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({ ships: [] }));
      },
      [auth, authorization("ship:read")],
    );
    await app.listen();
    const address = app.server.address();
    if (!address || typeof address === "string") {
      throw new Error("Expected TCP address");
    }
    const url = "http://127.0.0.1:" + address.port + "/api/ships";
    expect((await fetch(url)).status).toBe(401);
    expect((await fetch(url, {
      headers: { authorization: "Bearer valid-token" },
    })).status).toBe(200);
  });
});
