import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import postgres, { type Sql } from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hashPassword } from "../src/server/accounts/crypto.js";
import { createApplication } from "../src/server/app.js";
import { AuditLogger } from "../src/server/audit.js";
import type { TradeService } from "../src/server/market/trade.js";
import { runMigrations } from "../src/server/persistence/migrate.js";
import { socialConfig, SocialService } from "../src/server/social/service.js";
import type { GalaxyWorldService } from "../src/server/world/service.js";

const databaseUrl = process.env.DATABASE_URL;

describe.skipIf(!databaseUrl)("social functions", () => {
  const admin = databaseUrl ? postgres(databaseUrl, { max: 1 }) : null;
  const databaseName = "social_" + randomUUID().replaceAll("-", "");
  const password = "Social-Password-For-Tests-1!";
  let passwordHash: string;
  let app: ReturnType<typeof createApplication>;
  let baseUrl: string;
  let sql: Sql;
  let galaxy: GalaxyWorldService;
  let social: SocialService;
  // Ahead of the server's clock, so its own expiry job leaves these messages alone.
  let clock = new Date(Date.now() + 60 * 60_000);
  const audited: string[] = [];

  async function player(role = "player") {
    const id = randomUUID();
    const name = "Soc" + id.replaceAll("-", "").slice(0, 16);
    const email = id + "@example.invalid";
    await sql`INSERT INTO accounts (id, email, player_name, password_hash, status, email_verified_at)
      VALUES (${id}::uuid, ${email}, ${name}, ${passwordHash}, 'active', now())`;
    await sql`INSERT INTO account_roles (account_id, role) VALUES (${id}::uuid, ${role})`;
    return { id, name, email };
  }
  const send = (senderId: string, recipientId: string | null, text: string, id = randomUUID()) =>
    social.send({ id, senderId, recipientId, text });
  const notifications = async (id: string) =>
    (await galaxy.getNotificationFeed(id, 20)).notifications.map((entry) => entry.type);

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
    });
    await app.listen();
    baseUrl = "http://127.0.0.1:" + (app.server.address() as AddressInfo).port;
    sql = app.modules.resolve<Sql>("persistence.client");
    galaxy = app.modules.resolve<GalaxyWorldService>("world.galaxy");
    social = new SocialService(
      sql,
      new AuditLogger(
        {
          append: async (event) => {
            audited.push(event.action + ":" + event.targetId);
          },
        },
        { now: () => clock, nowMs: () => clock.getTime() },
      ),
      () => clock,
    );
  });

  afterAll(async () => {
    await app?.close();
    await admin?.unsafe("DROP DATABASE IF EXISTS " + databaseName + " WITH (FORCE)");
    await admin?.end({ timeout: 5 });
  });

  it("makes friends only with the consent of both players", async () => {
    const [anna, ben] = [await player(), await player()];
    await expect(social.contact(anna.id, ben.id, "accept")).rejects.toMatchObject({
      code: "REQUEST_NOT_FOUND",
    });
    await Promise.all([
      social.contact(anna.id, ben.id, "request"),
      social.contact(anna.id, ben.id, "request"),
    ]);
    expect(await social.overview(anna.id)).toMatchObject({
      friends: [],
      outgoing: [{ id: ben.id }],
    });
    // The sender cannot confirm the own request.
    await expect(social.contact(anna.id, ben.id, "accept")).rejects.toMatchObject({
      code: "REQUEST_NOT_FOUND",
    });
    expect((await social.overview(ben.id)).incoming).toMatchObject([{ id: anna.id }]);
    expect(await notifications(ben.id)).toEqual(["friend.requested"]);
    await social.contact(ben.id, anna.id, "accept");
    await social.contact(ben.id, anna.id, "accept");
    expect((await social.overview(anna.id)).friends).toMatchObject([{ id: ben.id, online: false }]);
    expect(await notifications(anna.id)).toEqual(["friend.accepted"]);
    // This is no important event, so it neither counts nor appears among those.
    const important = await galaxy.getNotificationFeed(anna.id, 20, true);
    expect(important).toMatchObject({ notifications: [], unreadCount: 0 });

    await social.contact(anna.id, ben.id, "remove");
    expect((await social.overview(ben.id)).friends).toEqual([]);
    await social.contact(anna.id, ben.id, "request");
    expect(await notifications(ben.id)).toEqual(["friend.requested"]);

    const [cara, dave] = [await player(), await player()];
    await Promise.all([
      social.contact(cara.id, dave.id, "request"),
      social.contact(dave.id, cara.id, "request"),
    ]);
    expect((await social.overview(cara.id)).friends).toHaveLength(1);
    expect((await social.overview(dave.id)).friends).toHaveLength(1);
  });

  it("delivers private messages only to the two players", async () => {
    const [anna, ben, cara] = [await player(), await player(), await player()];
    const id = randomUUID();
    await Promise.all([send(anna.id, ben.id, " Hallo ", id), send(anna.id, ben.id, "Hallo", id)]);
    await send(anna.id, ben.id, "<b>Zweite</b>");
    await expect(send(cara.id, ben.id, "Hallo", id)).rejects.toMatchObject({
      code: "IDEMPOTENCY_CONFLICT",
    });
    expect((await social.overview(ben.id)).conversations).toMatchObject([
      { id: anna.id, unread: 2 },
    ]);
    expect(await notifications(ben.id)).toEqual(["message.received"]);
    expect(JSON.stringify(await galaxy.getNotificationFeed(ben.id, 5))).not.toContain("Hallo");
    // The sender's own view does not count as reading.
    await social.conversation(anna.id, ben.id);
    expect((await social.overview(ben.id)).conversations[0]!.unread).toBe(2);
    expect((await social.conversation(ben.id, anna.id)).map((entry) => entry.text)).toEqual([
      "Hallo",
      "<b>Zweite</b>",
    ]);
    expect((await social.overview(ben.id)).conversations[0]!.unread).toBe(0);
    expect(await social.conversation(cara.id, anna.id)).toEqual([]);
    // Only the sender sees whether a message has arrived, and nobody whether it was read.
    await send(anna.id, ben.id, "Dritte");
    const delivered = async (reader: string, other: string) =>
      (await social.conversation(reader, other)).map((entry) => entry.delivered);
    expect(await delivered(anna.id, ben.id)).toEqual([true, true, false]);
    await social.markDelivered(ben.id);
    expect(await delivered(anna.id, ben.id)).toEqual([true, true, true]);
    expect((await social.overview(ben.id)).conversations[0]!.unread).toBe(1);
    expect(await delivered(ben.id, anna.id)).toEqual([null, null, null]);
    expect(await social.conversation(cara.id, ben.id)).toEqual([]);
    expect((await social.globalMessages()).some((entry) => entry.text === "Hallo")).toBe(false);
  });

  it("collects all important events of a long absence", async () => {
    const [anna, ben] = [await player(), await player()];
    await sql`INSERT INTO world_events (aggregate_type, aggregate_id, event_type, payload,
        idempotency_key, occurred_at)
      SELECT 'player', ${anna.id}, 'friend.requested',
        jsonb_build_object('playerId', ${ben.id}::text, 'playerName', ${ben.name}::text),
        'missed:' || ${anna.id} || number, now()
      FROM generate_series(1, 60) number`;
    const missed = await galaxy.getNotificationFeed(anna.id, 20, true);
    expect(missed.unreadCount).toBe(60);
    expect(missed.notifications).toHaveLength(60);
    await galaxy.markNotificationsRead(anna.id, missed.latestEventId);
    const later = await galaxy.getNotificationFeed(anna.id, 20, true);
    expect(later.unreadCount).toBe(0);
    expect(later.notifications).toHaveLength(20);
  });

  it("stops messages and requests of blocked players", async () => {
    const [anna, ben] = [await player(), await player()];
    await social.contact(anna.id, ben.id, "request");
    await social.contact(ben.id, anna.id, "accept");
    await social.contact(ben.id, anna.id, "block");
    expect(await social.overview(ben.id)).toMatchObject({
      friends: [],
      blocked: [{ id: anna.id }],
    });
    // Nothing tells the blocked player about it in advance.
    expect((await social.overview(anna.id)).blocked).toEqual([]);
    for (const attempt of [
      () => send(anna.id, ben.id, "Hallo"),
      () => social.contact(anna.id, ben.id, "request"),
    ]) {
      await expect(attempt()).rejects.toMatchObject({ code: "CONTACT_REFUSED" });
    }
    await expect(send(ben.id, anna.id, "Hallo")).rejects.toMatchObject({ code: "PLAYER_BLOCKED" });
    await social.contact(ben.id, anna.id, "unblock");
    await send(anna.id, ben.id, "Hallo");
  });

  it("limits the messages of a player, even in parallel", async () => {
    const [anna, ben] = [await player(), await player()];
    const results = await Promise.allSettled(
      Array.from({ length: socialConfig.spamLimit + 4 }, (_, index) =>
        send(anna.id, index % 2 ? ben.id : null, "Nachricht " + index),
      ),
    );
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(
      socialConfig.spamLimit,
    );
    clock = new Date(clock.getTime() + socialConfig.spamWindowMs + 1);
    await send(anna.id, null, "Wieder da");
    await expect(send(anna.id, null, "x".repeat(501))).rejects.toMatchObject({ statusCode: 400 });
    await expect(send(anna.id, null, "   ")).rejects.toMatchObject({ statusCode: 400 });
  });

  it("forgets messages after a while", async () => {
    const [anna, ben] = [await player(), await player()];
    const start = clock;
    const later = (ms: number) => {
      clock = new Date(start.getTime() + ms);
    };
    await send(anna.id, null, "global");
    await send(anna.id, ben.id, "gelesen");
    await social.conversation(ben.id, anna.id);
    await send(anna.id, ben.id, "ungelesen");
    later(socialConfig.globalMessageMs);
    expect((await social.globalMessages()).filter((entry) => entry.sender.id === anna.id)).toEqual(
      [],
    );
    later(socialConfig.readMessageMs);
    expect((await social.conversation(anna.id, ben.id)).map((entry) => entry.text)).toEqual([
      "ungelesen",
    ]);
    later(socialConfig.privateMessageMs);
    await social.sweep();
    const [rest] = await sql<Array<{ count: number }>>`SELECT count(*)::int AS count
      FROM chat_messages WHERE sender_id = ${anna.id}::uuid`;
    expect(rest!.count).toBe(0);
    clock = start;
  });

  it("serves profiles, search, status and moderation over HTTP", async () => {
    const [anna, ben, boss] = [await player(), await player(), await player("admin")];
    const login = async (email: string) => {
      const response = await fetch(baseUrl + "/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const { csrfToken } = (await response.json()) as { csrfToken: string };
      const headers = {
        "content-type": "application/json",
        cookie: response.headers.get("set-cookie")!.split(";")[0]!,
        "x-csrf-token": csrfToken,
      };
      return {
        get: (path: string) => fetch(baseUrl + path, { headers }),
        post: (path: string, body: object) =>
          fetch(baseUrl + path, { method: "POST", headers, body: JSON.stringify(body) }),
      };
    };
    const [a, b, c] = [await login(anna.email), await login(ben.email), await login(boss.email)];
    expect((await fetch(baseUrl + "/api/social")).status).toBe(401);

    const found = await a.get("/api/social/player?name=" + ben.name.toUpperCase());
    expect(await found.json()).toEqual({
      player: { id: ben.id, name: ben.name, avatar: "astronaut", title: null },
    });
    expect((await a.get("/api/social/player?name=" + ben.name.slice(0, -1))).status).toBe(404);
    expect((await a.get("/api/social/messages?with=invalid")).status).toBe(400);
    expect(await (await a.get("/api/social/player?id=" + ben.id)).json()).toMatchObject({
      player: { name: ben.name },
    });

    await a.post("/api/social/contacts", { playerId: ben.id, action: "request" });
    await b.post("/api/social/contacts", { playerId: anna.id, action: "accept" });
    const friend = async () =>
      ((await (await a.get("/api/social")).json()) as { friends: unknown[] }).friends[0];
    expect(await friend()).toMatchObject({ id: ben.id, online: true });
    expect(
      (
        await b.post("/api/social/profile", {
          avatar: "robot",
          hideOnline: true,
          unlisted: false,
          title: null,
        })
      ).status,
    ).toBe(200);
    expect(await friend()).toMatchObject({ avatar: "robot", online: null });
    expect(
      (
        await b.post("/api/social/profile", {
          avatar: "http://x",
          hideOnline: true,
          unlisted: false,
          title: null,
        })
      ).status,
    ).toBe(400);

    const [global, secret] = [randomUUID(), randomUUID()];
    expect((await a.post("/api/social/messages", { id: global, text: "Hallo" })).status).toBe(200);
    await a.post("/api/social/messages", { id: secret, text: "Geheim", to: ben.id });
    expect((await b.post("/api/admin/chat/remove", { messageId: global })).status).toBe(403);
    expect((await c.post("/api/admin/chat/remove", { messageId: global })).status).toBe(200);
    // Private messages are out of reach for administrators.
    await c.post("/api/admin/chat/remove", { messageId: secret });
    const texts = async (path: string) =>
      ((await (await b.get(path)).json()) as { messages: Array<{ text: string }> }).messages.map(
        (entry) => entry.text,
      );
    expect(await texts("/api/social/messages")).not.toContain("Hallo");
    expect(await texts("/api/social/messages?with=" + anna.id)).toEqual(["Geheim"]);
  });

  it("records removals and lists players in the same system", async () => {
    const [anna, ben] = [await player(), await player()];
    const id = randomUUID();
    await send(anna.id, null, "Weg damit", id);
    await social.removeGlobal(ben.id, id);
    await social.removeGlobal(ben.id, id);
    expect(audited).toEqual(["chat.message.removed:" + id]);

    const trade = app.modules.resolve<TradeService>("market.trade");
    await trade.overview(anna.id);
    await trade.overview(ben.id);
    await sql`UPDATE ship_positions SET location = (SELECT location FROM ship_positions
      WHERE player_id = ${anna.id}) WHERE player_id = ${ben.id}`;
    expect((await social.overview(anna.id)).nearby.map((entry) => entry.id)).toContain(ben.id);
    await sql`UPDATE ship_positions
      SET location = jsonb_set(location, '{systemId}', '"elsewhere"') WHERE player_id = ${ben.id}`;
    expect((await social.overview(anna.id)).nearby.map((entry) => entry.id)).not.toContain(ben.id);
  });
});
