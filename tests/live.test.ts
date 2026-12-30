import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import postgres, { type Sql } from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { hashPassword } from "../src/server/accounts/crypto.js";
import { createApplication } from "../src/server/app.js";
import type { CrewService } from "../src/server/crews/service.js";
import { liveClose, liveConfig, type LiveHub } from "../src/server/live/hub.js";
import { runMigrations } from "../src/server/persistence/migrate.js";
import type { SocialService } from "../src/server/social/service.js";

const databaseUrl = process.env.DATABASE_URL;

describe.skipIf(!databaseUrl)("live connection", () => {
  const admin = databaseUrl ? postgres(databaseUrl, { max: 1 }) : null;
  const databaseName = "live_" + randomUUID().replaceAll("-", "");
  const password = "Live-Password-For-Tests-1!";
  let passwordHash: string;
  let app: ReturnType<typeof createApplication>;
  let origin: string;
  let sql: Sql;
  let social: SocialService;
  let crews: CrewService;
  let hub: LiveHub;

  async function player() {
    const id = randomUUID();
    await sql`INSERT INTO accounts (id, email, player_name, password_hash, status, email_verified_at)
      VALUES (${id}::uuid, ${id + "@example.invalid"}, ${"Liv" + id.replaceAll("-", "").slice(0, 16)},
        ${passwordHash}, 'active', now())`;
    await sql`INSERT INTO account_roles (account_id, role) VALUES (${id}::uuid, 'player')`;
    const login = await fetch(origin + "/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: id + "@example.invalid", password }),
    });
    expect(login.status).toBe(200);
    return { id, cookie: login.headers.get("set-cookie")!.split(";")[0]! };
  }

  /** Opens a connection and waits for the first message. */
  async function connect(cookie: string) {
    const socket = new WebSocket(origin.replace("http", "ws") + "/api/live", {
      headers: { cookie, origin },
    });
    const messages: Array<{ type: string; topic?: string }> = [];
    socket.on("message", (data) => messages.push(JSON.parse(String(data))));
    const closed = new Promise<number>((resolve) => socket.on("close", resolve));
    await new Promise<void>((resolve, reject) => {
      socket.once("message", () => resolve());
      socket.once("error", reject);
    });
    expect(messages.splice(0)).toEqual([{ type: "resync" }]);
    const topics = () => messages.map((message) => message.topic);
    return { socket, messages, topics, closed };
  }

  /** The status of a refused handshake. */
  const refused = (headers: Record<string, string>, path = "/api/live") =>
    new Promise<number>((resolve, reject) => {
      const socket = new WebSocket(origin.replace("http", "ws") + path, { headers });
      socket.on("unexpected-response", (request, response) => {
        resolve(response.statusCode!);
        request.destroy();
      });
      socket.on("open", () => reject(new Error("The connection was accepted")));
      socket.on("error", () => undefined);
    });

  const say = (senderId: string, recipientId: string | null, toCrew = false) =>
    social.send({ id: randomUUID(), senderId, recipientId, toCrew, text: "Geheimer Text" });

  beforeAll(async () => {
    if (!databaseUrl || !admin) throw new Error("DATABASE_URL is required");
    passwordHash = await hashPassword(password);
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
      publicAppUrl: "https://game.example.invalid",
    });
    await app.listen();
    origin = "http://127.0.0.1:" + (app.server.address() as AddressInfo).port;
    sql = app.modules.resolve<Sql>("persistence.client");
    social = app.modules.resolve<SocialService>("social.service");
    crews = app.modules.resolve<CrewService>("crews.service");
    hub = app.modules.resolve<LiveHub>("live.hub");
  });

  afterAll(async () => {
    await app?.close();
    await admin?.unsafe("DROP DATABASE IF EXISTS " + databaseName + " WITH (FORCE)");
    await admin?.end({ timeout: 5 });
  });

  it("opens only with a session, from the own site and at the right path", async () => {
    const { cookie } = await player();
    expect(await refused({ origin })).toBe(401);
    expect(await refused({ origin, cookie: "st_session=" + "x".repeat(43) })).toBe(401);
    expect(await refused({ cookie })).toBe(403);
    expect(await refused({ cookie, origin: "https://other.example.invalid" })).toBe(403);
    expect(await refused({ cookie, origin: "http://game.example.invalid" })).toBe(403);
    expect(await refused({ cookie, origin }, "/api/other")).toBe(404);
    const proxied = new WebSocket(origin.replace("http", "ws") + "/api/live", {
      headers: { cookie, origin: "https://game.example.invalid" },
    });
    await new Promise((resolve, reject) => {
      proxied.once("open", resolve);
      proxied.once("error", reject);
    });
    proxied.close();
  });

  it("names the topic to those concerned and never the content", async () => {
    const [anna, ben, cara] = [await player(), await player(), await player()];
    const [a, b, c] = [
      await connect(anna.cookie),
      await connect(ben.cookie),
      await connect(cara.cookie),
    ];
    await say(anna.id, ben.id);
    await expect.poll(() => b.topics()).toContain("social");
    await expect.poll(() => a.topics()).toContain("social");
    // A message to everybody marks the end: until then the third player heard nothing.
    await say(anna.id, null);
    await expect.poll(() => c.topics()).toEqual(["chat"]);
    expect(JSON.stringify([a.messages, b.messages, c.messages])).not.toContain("Geheim");

    await crews.found(anna.id, { name: "Live " + randomUUID().slice(0, 8), emblem: "star" });
    const { id } = (await crews.overview(anna.id)).crew!;
    await crews.apply(ben.id, id);
    await crews.invite(anna.id, ben.id);
    await expect.poll(() => b.topics()).toContain("events");
    b.messages.length = 0;
    await say(anna.id, null, true);
    await expect.poll(() => b.topics()).toContain("crew");
    await crews.exclude(anna.id, ben.id, "Test");
    await expect.poll(() => b.topics()).toContain("events");
    await say(anna.id, null);
    await expect.poll(() => b.topics()).toContain("chat");
    b.messages.length = 0;
    await say(anna.id, null, true);
    await say(anna.id, null);
    await expect.poll(() => b.topics()).toEqual(["chat"]);
    expect(c.topics()).not.toContain("crew");
    for (const { socket } of [a, b, c]) socket.close();
  });

  it("does not tell the sender that a message was read", async () => {
    const [anna, ben] = [await player(), await player()];
    await say(anna.id, ben.id);
    const [a, b] = [await connect(anna.cookie), await connect(ben.cookie)];
    await sql`UPDATE chat_messages SET read_at = now() WHERE recipient_id = ${ben.id}::uuid`;
    await expect.poll(() => b.topics()).toEqual(["social"]);
    await say(ben.id, null);
    await expect.poll(() => a.topics()).toEqual(["chat"]);
    for (const { socket } of [a, b]) socket.close();
  });

  it("ends with the session, on messages from the client and when nobody answers", async () => {
    const { id, cookie } = await player();
    const talkative = await connect(cookie);
    talkative.socket.send("{}");
    expect(await talkative.closed).toBe(liveClose.protocol);
    const large = await connect(cookie);
    large.socket.send("x".repeat(liveConfig.maxPayloadBytes + 1));
    expect(await large.closed).toBe(1009);

    const [healthy, silent] = [await connect(cookie), await connect(cookie)];
    silent.socket.pong = () => undefined;
    silent.socket.removeAllListeners("ping");
    (silent.socket as unknown as { _autoPong: boolean })._autoPong = false;
    const ponged = new Promise((resolve) => healthy.socket.once("ping", resolve));
    await hub.beat();
    await ponged;
    await expect.poll(() => healthy.messages).toEqual([{ type: "beat" }]);
    await new Promise((resolve) => setTimeout(resolve, 50));
    await hub.beat();
    expect(await silent.closed).toBe(1006);
    expect(healthy.socket.readyState).toBe(WebSocket.OPEN);
    await sql`UPDATE account_sessions SET revoked_at = now() WHERE account_id = ${id}::uuid`;
    await hub.beat();
    expect(await healthy.closed).toBe(liveClose.sessionEnded);
  });

  it("limits the connections of one account", async () => {
    const { cookie } = await player();
    const open = [];
    for (let index = 0; index < liveConfig.maxPerAccount; index += 1) {
      open.push(await connect(cookie));
    }
    expect(await refused({ cookie, origin })).toBe(429);
    open[0]!.socket.close();
    await open[0]!.closed;
    await expect
      .poll(async () => {
        const next = await connect(cookie).catch(() => null);
        next?.socket.close();
        return next !== null;
      })
      .toBe(true);
    for (const { socket } of open) socket.close();
  });

  it("asks everybody to look again after a lost database connection", async () => {
    const { cookie } = await player();
    const { socket, messages } = await connect(cookie);
    await admin!`SELECT pg_terminate_backend(pid) FROM pg_stat_activity
      WHERE datname = ${databaseName} AND query ILIKE 'listen%'`;
    await expect.poll(() => messages, { timeout: 10_000 }).toContainEqual({ type: "resync" });
    socket.close();
  }, 15_000);

  it("does not hold up the shutdown", async () => {
    const { cookie } = await player();
    const { closed } = await connect(cookie);
    const started = Date.now();
    await app.close();
    expect(await closed).toBe(liveClose.restart);
    expect(Date.now() - started).toBeLessThan(2_000);
  });
});
