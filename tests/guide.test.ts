import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import postgres, { type Sql } from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hashPassword } from "../src/server/accounts/crypto.js";
import { createApplication } from "../src/server/app.js";
import { codexFigures } from "../src/server/guide/codex.js";
import type { GuideService } from "../src/server/guide/service.js";
import { runMigrations } from "../src/server/persistence/migrate.js";
import type { PersonalShipService } from "../src/server/ships/service.js";
import { shipPrices } from "../src/server/ships/shipyard.js";

describe("codex figures", () => {
  it("shows the rules that apply", () => {
    const figures = codexFigures();
    expect(figures.ships.map((ship) => ship.price)).toEqual(
      Object.values(shipPrices).sort((a, b) => a - b),
    );
    expect(figures.trade.startingCredits).toBe(1_000);
    expect(figures.danger.find((entry) => entry.danger === "secure")?.lossPercent).toBe(0);
    expect(figures.bases.planets.every((planet) => planet.resourceName.length > 0)).toBe(true);
  });
});

const databaseUrl = process.env.DATABASE_URL;
const integration = databaseUrl ? describe : describe.skip;
const password = "Guide-Api-Password-2026!";

integration("overview and introduction", () => {
  const databaseName = "guide_" + randomUUID().replaceAll("-", "");
  const admin = databaseUrl ? postgres(databaseUrl, { max: 1, onnotice: () => undefined }) : null;
  let app: ReturnType<typeof createApplication>;
  let baseUrl = "";
  let sql: Sql;
  let guide: GuideService;
  let ships: PersonalShipService;

  async function account(name: string) {
    const id = randomUUID();
    await sql`INSERT INTO accounts (id, email, player_name, password_hash, status)
      VALUES (${id}::uuid, ${name + "@example.invalid"}, ${name},
        ${await hashPassword(password)}, 'active')`;
    return id;
  }
  const step = async (playerId: string, wanted: string) =>
    (await guide.overview(playerId)).guide.find((entry) => entry.step === wanted);

  beforeAll(async () => {
    if (!databaseUrl || !admin) throw new Error("DATABASE_URL is required");
    await admin.unsafe("CREATE DATABASE " + databaseName);
    const url = new URL(databaseUrl);
    url.pathname = "/" + databaseName;
    await runMigrations(url.href);
    app = createApplication({
      host: "127.0.0.1",
      port: 0,
      nodeEnv: "test",
      shutdownTimeoutMs: 2_000,
      jobConcurrency: 1,
      databaseUrl: url.href,
    });
    await app.listen();
    baseUrl = "http://127.0.0.1:" + (app.server.address() as AddressInfo).port;
    sql = app.modules.resolve<Sql>("persistence.client");
    guide = app.modules.resolve<GuideService>("guide.service");
    ships = app.modules.resolve<PersonalShipService>("ships.personal");
  });

  afterAll(async () => {
    await app?.close();
    await admin?.unsafe("DROP DATABASE IF EXISTS " + databaseName + " WITH (FORCE)");
    await admin?.end({ timeout: 5 });
  });

  it("shows a new player the first ship, the balance and open steps", async () => {
    const overview = await guide.overview(await account("Neuling"));
    expect(overview).toMatchObject({
      balanceMinorUnits: "100000",
      unreadMessages: 0,
      nextArrival: null,
      activities: [],
    });
    expect(overview.ships).toHaveLength(1);
    expect(overview.guide.map((entry) => [entry.step, entry.done])).toEqual([
      ["mine", false],
      ["sell", false],
      ["module", false],
      ["travel", false],
      ["scan", false],
    ]);
  });

  it("recognises a journey and names the next arrival", async () => {
    const playerId = await account("Reisende");
    const [ship] = (await guide.overview(playerId)).ships;
    const place = JSON.stringify({ ...ship!.location, name: "Zielsystem" });
    const arrivesAt = new Date(Date.now() + 600_000).toISOString();
    await sql`INSERT INTO ship_trips (id, idempotency_key, request_fingerprint, ship_id, player_id,
        origin, destination, route, graph_revision, fuel_reserved, status, started_at, arrives_at, stops)
      VALUES (${randomUUID()}, ${randomUUID()}, 'test', ${ship!.shipId}, ${playerId},
        ${place}::text::jsonb, ${place}::text::jsonb, '{"distance": 10}', 'test', 1, 'running',
        now(), ${arrivesAt}, '[]')`;
    expect((await guide.summary(playerId)).nextArrival).toEqual({
      shipName: ship!.name,
      name: "Zielsystem",
      at: arrivesAt,
    });
    expect((await step(playerId, "travel"))?.done).toBe(false);
    await sql`UPDATE ship_trips SET status = 'completed', finished_at = now()
      WHERE player_id = ${playerId}`;
    expect((await step(playerId, "travel"))?.done).toBe(true);
    expect((await guide.summary(playerId)).nextArrival).toBeNull();
  });

  it("counts only a bought module, and keeps the step after it was removed", async () => {
    const playerId = await account("Bastlerin");
    const { id: shipId } = await ships.get(playerId);
    await ships.installModule(playerId, shipId, "mining-laser");
    expect((await step(playerId, "module"))?.done).toBe(false);
    await sql`UPDATE player_states SET state = jsonb_set(state, '{ships,0,modules,drive}', '"ion-drive"')
      WHERE player_id = ${playerId}`;
    expect((await step(playerId, "module"))?.done).toBe(true);
    await sql`UPDATE player_states SET state = jsonb_set(state, '{ships,0,modules,drive}', 'null')
      WHERE player_id = ${playerId}`;
    expect((await step(playerId, "module"))?.done).toBe(true);
  });

  it("pays each reward once and only for finished steps", async () => {
    const playerId = await account("Sammlerin");
    await expect(guide.claim(playerId, "scan")).rejects.toMatchObject({
      code: "STEP_NOT_FINISHED",
    });
    await expect(guide.claim(playerId, "unknown")).rejects.toMatchObject({
      code: "STEP_NOT_FOUND",
    });
    await sql`INSERT INTO player_guide (player_id, step, completed_at)
      VALUES (${playerId}, 'scan', now())`;
    await Promise.all([guide.claim(playerId, "scan"), guide.claim(playerId, "scan")]);
    await guide.claim(playerId, "scan");
    const overview = await guide.overview(playerId);
    expect(overview.balanceMinorUnits).toBe("115000");
    expect(overview.guide.find((entry) => entry.step === "scan")?.claimed).toBe(true);
  });

  it("requires a session", async () => {
    for (const path of ["/api/overview", "/api/overview/summary", "/api/codex"]) {
      expect((await fetch(baseUrl + path)).status).toBe(401);
    }
  });
});
