import { createPublicKey, randomUUID, verify } from "node:crypto";
import postgres, { type Sql } from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { codeMail, alertMail } from "../src/server/alerts/mail.js";
import { isPushEndpoint, PushSender } from "../src/server/alerts/push.js";
import { alertConfig, AlertService, type AlertMailer } from "../src/server/alerts/service.js";
import { alertText } from "../src/server/alerts/texts.js";
import { createApplication } from "../src/server/app.js";
import { runMigrations } from "../src/server/persistence/migrate.js";
import type { GalaxyWorldService } from "../src/server/world/service.js";

describe("messages outside of the game", () => {
  it("only go to the push services of browsers", () => {
    for (const good of [
      "https://fcm.googleapis.com/fcm/send/abc:def",
      "https://updates.push.services.mozilla.com/wpush/v2/abc",
      "https://web.push.apple.com/abc",
      "https://wns2-par02p.notify.windows.com/w/?token=abc",
    ]) {
      expect(isPushEndpoint(good)).toBe(true);
    }
    for (const bad of [
      "http://fcm.googleapis.com/fcm/send/abc",
      "https://127.0.0.1/abc",
      "https://evilpush.apple.com.example.net/abc",
      "https://notpush.apple.com/abc",
      "https://fcm.googleapis.com:8080/abc",
      "https://user@fcm.googleapis.com/abc",
      "nonsense",
    ]) {
      expect(isPushEndpoint(bad)).toBe(false);
    }
  });

  it("name what has happened in both languages", () => {
    const event = {
      id: 1,
      occurredAt: "2027-01-01T00:00:00.000Z",
      read: false,
      type: "message.received",
      playerId: "p",
      playerName: "Ada",
    } as const;
    expect(alertText(event, "de")).toBe("Neue private Nachricht: Ada");
    expect(alertText(event, "en")).toBe("New private message: Ada");
    const mail = {
      to: "a@example.net",
      url: "https://x.example/",
      settingsUrl: "https://x.example/#s",
    };
    const one = alertMail({
      ...mail,
      language: "de",
      count: 1,
      lines: ["Schiff angekommen: Komet"],
    });
    expect(one.subject).toBe("Schiff angekommen: Komet");
    const many = alertMail({ ...mail, language: "en", count: 12, lines: ["A", "B"] });
    expect(many.subject).toBe("12 new events in SpaceTravel");
    expect(many.paragraphs.at(-1)).toBe("• A\n• B\n• and 10 more");
    expect(codeMail({ to: "", code: "012345", minutes: 30, language: "de" }).subject).toContain(
      "012345",
    );
  });
});

const databaseUrl = process.env.DATABASE_URL;

describe.skipIf(!databaseUrl)("alert service", () => {
  const admin = databaseUrl ? postgres(databaseUrl, { max: 1 }) : null;
  const databaseName = "alerts_" + randomUUID().replaceAll("-", "");
  const endpoint = (name: string) => "https://fcm.googleapis.com/fcm/send/" + name;
  let app: ReturnType<typeof createApplication>;
  let sql: Sql;
  let alerts: AlertService;
  let galaxy: GalaxyWorldService;
  let clock = new Date();
  const later = (minutes: number) => (clock = new Date(clock.getTime() + minutes * 60_000));
  const requests: Array<{ url: string; headers: Record<string, string> }> = [];
  let status = 201;
  const mails: Array<Parameters<AlertMailer["sendAlerts"]>[0]> = [];
  const codes: string[] = [];
  let mailFails = false;
  let sender: PushSender;

  async function player(confirmed = true) {
    const id = randomUUID();
    const sessionId = randomUUID();
    await sql`INSERT INTO accounts (id, email, player_name, password_hash, status, email_verified_at)
      VALUES (${id}::uuid, ${id + "@example.invalid"}, ${"Alert" + id.slice(0, 12)}, 'x', 'active',
        ${confirmed ? clock.toISOString() : null})`;
    await sql`INSERT INTO account_sessions
      (id, account_id, token_hash, csrf_hash, created_at, last_seen_at, expires_at)
      VALUES (${sessionId}::uuid, ${id}::uuid, ${sessionId}, 'x', ${clock.toISOString()},
        ${clock.toISOString()}, ${new Date(clock.getTime() + 30 * 86_400_000).toISOString()})`;
    return { id, sessionId };
  }
  const event = (playerId: string, type = "message.received") =>
    sql`INSERT INTO world_events
      (aggregate_type, aggregate_id, event_type, payload, idempotency_key, occurred_at)
      VALUES ('player', ${playerId}, ${type},
        ${sql.json({ playerId: "x", playerName: "Ada" })}, ${randomUUID()}, ${clock.toISOString()})`;

  beforeAll(async () => {
    await admin!`CREATE DATABASE ${admin!(databaseName)}`;
    const url = new URL(databaseUrl!);
    url.pathname = "/" + databaseName;
    await runMigrations(url.toString());
    app = createApplication({
      host: "127.0.0.1",
      port: 0,
      nodeEnv: "test",
      shutdownTimeoutMs: 1_000,
      jobConcurrency: 1,
      databaseUrl: url.toString(),
    });
    await app.listen();
    sql = postgres(url.toString(), { max: 4 });
    galaxy = app.modules.resolve<GalaxyWorldService>("world.galaxy");
    sender = new PushSender(
      sql,
      "https://game.example",
      (async (address: string, init: RequestInit) => {
        requests.push({ url: address, headers: init.headers as Record<string, string> });
        return new Response(null, { status });
      }) as unknown as typeof fetch,
      () => clock,
    );
    alerts = new AlertService(
      sql,
      galaxy,
      sender,
      {
        async sendCode({ code }) {
          codes.push(code);
        },
        async sendAlerts(mail) {
          if (mailFails) throw new Error("down");
          mails.push(mail);
        },
      },
      "https://game.example",
      () => clock,
    );
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    await sql?.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${databaseName} WITH (FORCE)`);
    await admin?.end();
  });

  it("wakes the browser once for chosen kinds, without any content", async () => {
    const { id, sessionId } = await player();
    await event(id);
    await alerts.save(id, { language: "de", push: ["people", "unknown"], mail: [] });
    await alerts.subscribe(id, sessionId, endpoint("a"));
    requests.length = 0;
    await alerts.sweep();
    // What waited before the player asked for messages is no news.
    expect(requests).toHaveLength(0);
    await event(id, "trade.proposed");
    await alerts.sweep();
    expect(requests).toHaveLength(0);
    await event(id);
    await alerts.sweep();
    await alerts.sweep();
    expect(requests).toHaveLength(1);
    expect(requests[0]!.url).toBe(endpoint("a"));
    expect(await alerts.waiting(id)).toEqual({
      count: 2,
      lines: ["Neue private Nachricht: Ada", "Neue private Nachricht: Ada"],
    });

    const [, token, key] = /^vapid t=(.+), k=(.+)$/.exec(requests[0]!.headers.authorization!)!;
    expect(key).toBe(await sender.publicKey());
    const raw = Buffer.from(key!, "base64url");
    const publicKey = createPublicKey({
      format: "jwk",
      key: {
        kty: "EC",
        crv: "P-256",
        x: raw.subarray(1, 33).toString("base64url"),
        y: raw.subarray(33).toString("base64url"),
      },
    });
    const [header, claims, signature] = token!.split(".");
    expect(
      verify(
        "sha256",
        Buffer.from(`${header}.${claims}`),
        { key: publicKey, dsaEncoding: "ieee-p1363" },
        Buffer.from(signature!, "base64url"),
      ),
    ).toBe(true);
    expect(JSON.parse(Buffer.from(claims!, "base64url").toString())).toMatchObject({
      aud: "https://fcm.googleapis.com",
      sub: "https://game.example",
    });
    // The key stays the same after a restart of the server.
    expect(await new PushSender(sql, "https://game.example").publicKey()).toBe(key);
  });

  it("forgets browsers that are gone or signed out", async () => {
    const { id, sessionId } = await player();
    await alerts.save(id, { language: "en", push: ["people"], mail: [] });
    await alerts.subscribe(id, sessionId, endpoint("gone"));
    await event(id);
    status = 410;
    await alerts.sweep();
    status = 201;
    expect(await sql`SELECT 1 FROM push_subscriptions WHERE account_id = ${id}::uuid`).toHaveLength(
      0,
    );

    await alerts.subscribe(id, sessionId, endpoint("out"));
    await sql`UPDATE account_sessions SET revoked_at = now() WHERE id = ${sessionId}::uuid`;
    requests.length = 0;
    await event(id);
    await alerts.sweep();
    expect(requests).toHaveLength(0);
    await expect(alerts.subscribe(id, sessionId, "https://127.0.0.1/x")).rejects.toMatchObject({
      code: "INVALID_PUSH_ENDPOINT",
    });
  });

  it("collects events in one mail and skips what was read in the game", async () => {
    const { id } = await player();
    await alerts.save(id, { language: "en", push: [], mail: ["people"] });
    mails.length = 0;
    await event(id);
    await event(id);
    await alerts.sweep();
    expect(mails).toHaveLength(0);
    later(alertConfig.mailDelayMinutes + 1);
    mailFails = true;
    await alerts.sweep();
    mailFails = false;
    later(alertConfig.mailPauseMinutes + 1);
    await alerts.sweep();
    await alerts.sweep();
    expect(mails).toHaveLength(1);
    expect(mails[0]).toMatchObject({
      to: id + "@example.invalid",
      count: 2,
      lines: ["New private message: Ada", "New private message: Ada"],
      settingsUrl: "https://game.example/#/settings",
    });

    await event(id);
    const { latestEventId } = await galaxy.getNotificationFeed(id, 1, true);
    await galaxy.markNotificationsRead(id, latestEventId);
    later(alertConfig.mailPauseMinutes + alertConfig.mailDelayMinutes + 1);
    await alerts.sweep();
    expect(mails).toHaveLength(1);
  });

  it("needs a code before it sends mails to an address nobody has confirmed", async () => {
    const { id } = await player(false);
    const wish = { language: "de", push: [], mail: ["danger"] } as const;
    await expect(alerts.save(id, wish)).rejects.toMatchObject({ code: "EMAIL_NOT_CONFIRMED" });
    codes.length = 0;
    await alerts.sendCode(id, "de");
    await expect(alerts.sendCode(id, "de")).rejects.toMatchObject({ code: "CODE_ALREADY_SENT" });
    const wrong = codes[0] === "000000" ? "000001" : "000000";
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await expect(alerts.confirmCode(id, wrong)).rejects.toMatchObject({ code: "INVALID_CODE" });
    }
    // Too many wrong codes make the right one useless as well.
    await expect(alerts.confirmCode(id, codes[0]!)).rejects.toMatchObject({ code: "INVALID_CODE" });
    later(11);
    await alerts.sendCode(id, "de");
    expect((await alerts.confirmCode(id, codes[1]!)).mail.confirmed).toBe(true);
    expect((await alerts.save(id, wish)).mail.kinds).toEqual(["danger"]);
  });
});
