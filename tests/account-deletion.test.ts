import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import postgres, { type Sql } from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { encryptSecret, hashPassword, totpAt } from "../src/server/accounts/crypto.js";
import { AccountDeletionService, deletionConfig } from "../src/server/accounts/deletion.js";
import { RetentionService } from "../src/server/accounts/retention.js";
import { AccountService } from "../src/server/accounts/service.js";
import { createApplication } from "../src/server/app.js";
import { AuditLogger, InMemoryAuditSink } from "../src/server/audit.js";
import { systemClock } from "../src/server/clock.js";
import type { CrewService } from "../src/server/crews/service.js";
import type { MoneyService } from "../src/server/economy/service.js";
import { tradeConfig } from "../src/server/market/trade.js";
import { runMigrations } from "../src/server/persistence/migrate.js";
import type { ShipyardService } from "../src/server/ships/shipyard.js";

const day = 86_400_000;
const databaseUrl = process.env.DATABASE_URL;

describe.skipIf(!databaseUrl)("account deletion", () => {
  const admin = databaseUrl ? postgres(databaseUrl, { max: 1 }) : null;
  const databaseName = "deletion_" + randomUUID().replaceAll("-", "");
  const password = "Account-Deletion-Test-1!";
  const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
  const oldKey = "previous-key-with-at-least-32-bytes-000";
  const newKey = "current-key-with-at-least-32-bytes-0000";
  let passwordHash: string;
  let app: ReturnType<typeof createApplication>;
  let baseUrl: string;
  let sql: Sql;
  let accounts: AccountService;
  let crews: CrewService;
  let deletion: AccountDeletionService;
  let money: MoneyService;
  let shipyard: ShipyardService;
  let clock = new Date();
  const audit = () => new AuditLogger(new InMemoryAuditSink(), systemClock);

  async function player(role = "player") {
    const id = randomUUID();
    const name = "P" + id.slice(0, 12);
    await sql`INSERT INTO accounts (id, email, player_name, password_hash, status, email_verified_at)
      VALUES (${id}::uuid, ${id + "@example.invalid"}, ${name}, ${passwordHash}, 'active', now())`;
    await sql`INSERT INTO account_roles (account_id, role) VALUES (${id}::uuid, ${role})`;
    if (role === "player") await shipyard.overview(id);
    return { id, name };
  }
  const request = (account: { id: string; name: string }) =>
    deletion.request({ accountId: account.id, playerName: account.name, password });
  const exists = async (id: string) =>
    (await sql`SELECT 1 FROM accounts WHERE id = ${id}::uuid`).length === 1;
  async function erase(...ids: string[]) {
    clock = new Date(clock.getTime() + deletionConfig.waitDays * day);
    await deletion.settle();
    for (const id of ids) expect(await exists(id)).toBe(false);
  }
  /** Tables with a row that contains the text anywhere. */
  async function tablesWith(text: string) {
    const tables = await sql<Array<{ name: string }>>`SELECT table_name AS name
      FROM information_schema.tables WHERE table_schema = 'public' ORDER BY 1`;
    const found: string[] = [];
    for (const { name } of tables) {
      const rows = await sql`SELECT 1 FROM ${sql(name)} entry
        WHERE strpos(entry::text, ${text}) > 0 LIMIT 1`;
      if (rows.length > 0) found.push(name);
    }
    return found;
  }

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
    crews = app.modules.resolve<CrewService>("crews.service");
    money = app.modules.resolve<MoneyService>("money.service");
    shipyard = app.modules.resolve<ShipyardService>("ships.shipyard");
    accounts = new AccountService(sql, audit(), undefined, undefined, newKey);
    deletion = new AccountDeletionService(sql, accounts, crews, money, audit(), () => clock);
  });
  afterAll(async () => {
    if (app) await app.close();
    if (admin) {
      await admin.unsafe("DROP DATABASE IF EXISTS " + databaseName + " WITH (FORCE)");
      await admin.end();
    }
  });

  it("needs name and password, waits and can be withdrawn", async () => {
    const anna = await player();
    const input = { accountId: anna.id, playerName: anna.name, password };
    await expect(deletion.request({ ...input, playerName: "Other" })).rejects.toMatchObject({
      code: "CONFIRMATION_REQUIRED",
    });
    await expect(deletion.request({ ...input, password: "wrong" })).rejects.toMatchObject({
      code: "INVALID_CREDENTIALS",
    });
    const { dueAt } = await deletion.request(input);
    expect(new Date(dueAt!).getTime() - clock.getTime()).toBe(deletionConfig.waitDays * day);
    // Asking again does not extend the period.
    clock = new Date(clock.getTime() + day);
    expect((await deletion.request(input)).dueAt).toBe(dueAt);
    await deletion.settle();
    expect(await exists(anna.id)).toBe(true);
    await deletion.cancel(anna.id);
    await expect(deletion.cancel(anna.id)).rejects.toMatchObject({
      code: "DELETION_NOT_REQUESTED",
    });
    clock = new Date(clock.getTime() + 30 * day);
    await deletion.settle();
    expect(await exists(anna.id)).toBe(true);
  });

  it("asks for the second factor and accepts every code once", async () => {
    const anna = await player();
    await sql`UPDATE accounts SET totp_enabled_at = now(),
      totp_secret_encrypted = ${encryptSecret(secret, newKey)} WHERE id = ${anna.id}::uuid`;
    await expect(request(anna)).rejects.toMatchObject({ code: "INVALID_CREDENTIALS" });
    const { code } = totpAt(secret, Date.now());
    const input = { accountId: anna.id, playerName: anna.name, password, code };
    expect((await deletion.request(input)).dueAt).not.toBeNull();
    await expect(deletion.request(input)).rejects.toMatchObject({ code: "INVALID_CREDENTIALS" });
  });

  it("leaves nothing behind but the random id in books that must stay complete", async () => {
    const anna = await player();
    const ben = await player();
    const now = clock.toISOString();
    const supply = async () =>
      (await sql`SELECT sum(balance_minor_units)::text AS sum FROM currency_accounts`)[0]!.sum;
    const before = await supply();
    const [ship] = await sql`SELECT ship->>'id' AS id FROM player_states,
      jsonb_array_elements(state->'ships') ship WHERE player_id = ${anna.id}::uuid`;
    const place = { name: "Test", systemId: "test", sector: { x: 0, y: 0, z: 0 } };
    const location = JSON.stringify(place);
    const container = async (type: string, owner: string) => {
      const id = randomUUID();
      await sql`INSERT INTO inventory_containers
          (id, owner_type, owner_id, capacity_weight_grams, capacity_volume_cm3)
        VALUES (${id}::uuid, ${type}, ${owner}, 1000000000, 1000000000)
        ON CONFLICT (owner_type, owner_id) DO NOTHING`;
      const [row] = await sql<Array<{ id: string }>>`SELECT id FROM inventory_containers
        WHERE owner_type = ${type} AND owner_id = ${owner}`;
      await sql`INSERT INTO inventory_stacks
          (id, container_id, item_id, definition_version, quantity, attributes)
        SELECT gen_random_uuid(), ${row!.id}::uuid, item_id, version, 5, '{}'
        FROM item_definitions WHERE active LIMIT 1`;
      return row!.id;
    };
    await sql`INSERT INTO ship_positions (ship_id, player_id, location, updated_at)
      VALUES (${ship!.id}, ${anna.id}, ${location}::text::jsonb, ${now})
      ON CONFLICT (ship_id) DO NOTHING`;
    const trip = randomUUID();
    await sql`INSERT INTO ship_trips (id, idempotency_key, request_fingerprint, ship_id, player_id,
        origin, destination, route, graph_revision, fuel_reserved, status, started_at, arrives_at)
      VALUES (${trip}::uuid, ${"trip:" + trip}, 'x', ${ship!.id}, ${anna.id},
        ${location}::text::jsonb, ${location}::text::jsonb, '{}', 'x', 1, 'running',
        ${now}, ${new Date(clock.getTime() + 90 * day).toISOString()})`;
    const hold = await container("ship", String(ship!.id));
    await sql`INSERT INTO player_reputations (player_id, faction_id, points, updated_at)
      VALUES (${anna.id}, 'free-traders', 5, ${now})`;
    await sql`INSERT INTO system_surveys (player_id, system_id, location, level, scanned_at)
      VALUES (${anna.id}, 'test', ${location}::text::jsonb, 1, ${now})`;
    await sql`INSERT INTO location_visits
        (player_id, location_id, system_id, location_type, reward, visited_at)
      VALUES (${anna.id}, 'place', 'test', 'wreck', '[]', ${now})`;

    await sql`INSERT INTO abuse_reports (id, reporter_id, player_id, reason, note, created_at)
      VALUES (gen_random_uuid(), ${ben.id}::uuid, ${anna.id}::uuid, 'other', ${anna.name}, ${now}),
        (gen_random_uuid(), ${anna.id}::uuid, ${ben.id}::uuid, 'other', '', ${now})`;

    // A crew that Anna leads, with money, votes and entries under this name.
    await crews.found(anna.id, { name: "Crew " + anna.id.slice(0, 8), emblem: "star" });
    const crewId = (await crews.overview(anna.id)).crew!.id;
    await crews.apply(ben.id, crewId);
    await crews.invite(anna.id, ben.id);
    await crews.deposit(anna.id, randomUUID(), "1000");
    await sql`INSERT INTO crew_polls (id, crew_id, creator_name, question, options, position_ids,
        majority, secret, ends_at)
      VALUES (gen_random_uuid(), ${crewId}::uuid, ${anna.name}, 'Wohin?', '{Ja,Nein}', '{}',
        'relative', false, ${now})`;

    // A planet with a base, and a storage and a shop at a station.
    const base = randomUUID();
    const planet = "pln_" + base.replaceAll("-", "");
    await sql`INSERT INTO planet_claims (planet_id, system_id, location, orbital_index, planet_type,
        owner_type, owner_id, attempt_id, ship_id, pilot_id, status, fee_minor_units, started_at,
        completes_at)
      VALUES (${planet}, 'test', ${location}::text::jsonb, 1, 'rocky', 'player', ${anna.id},
        ${randomUUID()}::uuid, 'ship', ${anna.id}, 'owned', 1000, ${now}, ${now})`;
    await sql`INSERT INTO bases (id, planet_id, site, site_kind, name, settled_at, created_at)
      VALUES (${base}::uuid, ${planet}, 'orbit-1', 'orbital', 'Basis', ${now}, ${now})`;
    await container("base", base);
    const station = randomUUID();
    const systemId = "sys_" + station.replaceAll("-", "");
    await sql`INSERT INTO world_sectors (x, y, z, seed, generator_version, state, generated_at)
      VALUES (900, 0, 0, 'seed', 1, '{}', now()) ON CONFLICT DO NOTHING`;
    await sql`INSERT INTO world_systems
        (system_id, sector_x, sector_y, sector_z, seed, generator_version, state,
          materialized_at)
      VALUES (${systemId}, 900, 0, 0, ${"d".repeat(64)}, 1, '{"name": "Test"}', now())`;
    await sql`INSERT INTO stations (id, system_id, name, station_type, operator_type, status)
      VALUES (${station}::uuid, ${systemId}, 'Station', 'orbital', 'npc', 'operational')`;
    const store = await container("station", station + ":" + anna.id);
    await sql`INSERT INTO station_storages (container_id, station_id, player_id)
      VALUES (${store}::uuid, ${station}::uuid, ${anna.id})`;
    await sql`INSERT INTO inventory_access (container_id, principal_type, principal_id, can_view,
        can_deposit, can_withdraw, granted_by)
      VALUES (${store}::uuid, 'player', ${anna.id}, true, true, true, 'system')`;
    const shop = randomUUID();
    await sql`INSERT INTO market_shops (id, station_id, owner_type, owner_id, shop_name)
      VALUES (${shop}::uuid, ${station}::uuid, 'player', ${anna.id}, ${"Laden " + anna.name})`;
    const wallet = (type: string, owner: string) =>
      sql<Array<{ id: string; balance: string }>>`SELECT id,
        balance_minor_units::text AS balance FROM currency_accounts
        WHERE owner_type = ${type} AND owner_id = ${owner}`.then((rows) => rows[0]!);
    const { code } = tradeConfig.currency;
    const escrow = await money.createAccount("system", "market-escrow", code);
    await money.transfer(
      (await wallet("player", anna.id)).id,
      escrow.id,
      { type: "player", id: anna.id },
      "3000",
      "test-escrow:" + anna.id,
    );
    for (const side of ["buy", "sell"]) {
      const offer = randomUUID();
      await sql`INSERT INTO market_offers (id, shop_id, offer_side, item_id, definition_version,
          currency_code, unit_price_minor_units, initial_quantity, remaining_quantity, status)
        SELECT ${offer}::uuid, ${shop}::uuid, ${side}, item.item_id, item.version, currency_code,
          1000, 3, 3, 'open' FROM item_definitions item, currencies WHERE active LIMIT 1`;
      if (side === "sell") {
        await sql`INSERT INTO market_offer_escrow (offer_id, attributes, quantity)
          VALUES (${offer}::uuid, '{}', 3)`;
      }
    }
    await sql`INSERT INTO direct_trades (id, idempotency_key, proposer_id, partner_id, container_id,
        system_id, system_name, give_item_id, give_quantity, give_minor_units, want_minor_units,
        status, created_at, expires_at)
      SELECT gen_random_uuid(), ${"trade:" + anna.id}, ${anna.id}, ${ben.id}, ${hold}::uuid,
        'test', 'Test', item_id, 1, 0, 100, 'open', ${now}, ${now}
      FROM item_definitions LIMIT 1`;

    // Traces at other players.
    await sql`INSERT INTO friendships (requester_id, addressee_id, requested_at)
      VALUES (${anna.id}::uuid, ${ben.id}::uuid, ${now})`;
    await sql`INSERT INTO chat_messages (id, sender_id, recipient_id, body, sent_at, expires_at)
      VALUES (gen_random_uuid(), ${anna.id}::uuid, ${ben.id}::uuid, 'Hallo', ${now},
        ${new Date(clock.getTime() + 90 * day).toISOString()})`;
    await sql`INSERT INTO world_events
        (aggregate_type, aggregate_id, event_type, payload, idempotency_key, occurred_at)
      VALUES ('player', ${ben.id}, 'friend.requested',
        jsonb_build_object('playerId', ${anna.id}::text, 'playerName', ${anna.name}::text),
        ${"friend:" + anna.id}, now())`;
    await sql`INSERT INTO account_invites
        (id, email, role, token_hash, created_by, created_at, expires_at)
      VALUES (gen_random_uuid(), ${anna.id + "@example.invalid"}, 'player', ${"a" + anna.id},
          ${ben.id}::uuid, now(), now() + interval '1 day'),
        (gen_random_uuid(), 'someone@example.invalid', 'player', ${"b" + ben.id},
          ${anna.id}::uuid, now(), now() + interval '1 day')`;

    await request(anna);
    await erase(anna.id);

    expect(await tablesWith(anna.name)).toEqual([]);
    expect(await tablesWith(anna.id)).toEqual([
      "account_deletions",
      "currency_accounts",
      "money_ledger_entries",
      "money_operations",
    ]);
    expect((await sql`SELECT 1 FROM planet_claims WHERE planet_id = ${planet}`).length).toBe(0);
    expect((await sql`SELECT 1 FROM inventory_containers WHERE id = ${store}::uuid`).length).toBe(
      0,
    );
    expect((await wallet("player", anna.id)).balance).toBe("0");
    expect((await wallet("system", "market-escrow")).balance).toBe("0");
    expect(await supply()).toBe(before);

    // Ben never was a deputy, but nobody ranks higher.
    const crew = (await crews.overview(ben.id)).crew!;
    expect(crew.members.map((member) => [member.id, member.leader])).toEqual([[ben.id, true]]);
    expect(crew.transactions[0]).toMatchObject({ playerName: null, amountMinorUnits: "1000" });
    // Otherwise the log cannot be changed.
    await expect(sql`UPDATE crew_log SET subject = 'x'`).rejects.toThrow("cannot be changed");
  });

  it("dissolves a crew without other members and is repeated after a restored backup", async () => {
    const anna = await player();
    await crews.found(anna.id, { name: "Allein " + anna.id.slice(0, 8), emblem: "star" });
    await request(anna);
    await erase(anna.id);
    const [settlement] = await sql`SELECT payouts FROM crew_settlements
      WHERE payouts::text LIKE ${"%" + anna.id + "%"}`;
    expect(settlement!.payouts).toMatchObject([{ playerId: anna.id, playerName: "" }]);

    await sql`INSERT INTO accounts (id, email, player_name, password_hash, status, email_verified_at)
      VALUES (${anna.id}::uuid, 'restored@example.invalid', ${anna.name}, ${passwordHash},
        'active', now())`;
    await expect(deletion.cancel(anna.id)).rejects.toMatchObject({
      code: "DELETION_NOT_REQUESTED",
    });
    await Promise.all([deletion.settle(), deletion.settle()].map((run) => run.catch(() => {})));
    expect(await exists(anna.id)).toBe(false);
  });

  it("keeps the last administrator", async () => {
    const [first, second] = [await player("admin"), await player("admin")];
    const results = await Promise.allSettled([request(first), request(second)]);
    expect(results.map((result) => result.status).sort()).toEqual(["fulfilled", "rejected"]);
    const [requested, remaining] =
      results[0]!.status === "fulfilled" ? [first, second] : [second, first];
    // The other account is lost during the waiting period.
    await sql`UPDATE accounts SET status = 'disabled' WHERE id = ${remaining.id}::uuid`;
    clock = new Date(clock.getTime() + 20 * day);
    await expect(deletion.settle()).rejects.toMatchObject({ code: "LAST_ADMIN" });
    expect(await exists(requested.id)).toBe(true);
    await sql`UPDATE accounts SET status = 'active' WHERE id = ${remaining.id}::uuid`;
    await deletion.settle();
    expect(await exists(requested.id)).toBe(false);
  });

  it("is offered over HTTP and ends every session", async () => {
    const anna = await player();
    const login = () =>
      fetch(baseUrl + "/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: anna.id + "@example.invalid", password }),
      });
    const response = await login();
    const { csrfToken } = (await response.json()) as { csrfToken: string };
    const cookie = response.headers.get("set-cookie")!.split(";")[0]!;
    const send = (method: string, body?: object, token = csrfToken) =>
      fetch(baseUrl + "/api/account/deletion", {
        method,
        headers: { cookie, "content-type": "application/json", "x-csrf-token": token },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    expect(await (await send("GET")).json()).toEqual({
      waitDays: deletionConfig.waitDays,
      dueAt: null,
    });
    const body = { playerName: anna.name, password };
    expect((await send("POST", body, "wrong-token-wrong-token-wrong")).status).toBe(403);
    expect((await send("POST", { ...body, password: "wrong" })).status).toBe(401);
    expect((await send("POST", body)).status).toBe(200);
    expect((await send("DELETE")).status).toBe(200);
    expect((await send("POST", body)).status).toBe(200);
    clock = new Date(Math.max(clock.getTime(), Date.now()) + 20 * day);
    await deletion.settle();
    expect((await send("GET")).status).toBe(401);
    expect((await login()).status).toBe(401);
  });

  it("re-encrypts second factors when the key changes", async () => {
    const anna = await player();
    const store = (key: string) =>
      sql`UPDATE accounts SET totp_enabled_at = now(), last_totp_step = NULL,
        totp_secret_encrypted = ${encryptSecret(secret, key)} WHERE id = ${anna.id}::uuid`;
    await store(oldKey);
    const service = (current: string, previous?: string) =>
      new AccountService(sql, audit(), undefined, undefined, current, systemClock, previous);
    const { code } = totpAt(secret, Date.now());
    // Codes work even before the secrets are converted.
    await service(newKey, oldKey).confirmIdentity(anna.id, password, code);
    expect(await service(newKey, oldKey).rotateTotpSecrets()).toBe(1);
    expect(await service(newKey, oldKey).rotateTotpSecrets()).toBe(0);
    await sql`UPDATE accounts SET last_totp_step = NULL WHERE id = ${anna.id}::uuid`;
    await service(newKey).confirmIdentity(anna.id, password, totpAt(secret, Date.now()).code);
    await store("a-key-that-nobody-knows-any-more-0000");
    await expect(service(newKey, oldKey).rotateTotpSecrets()).rejects.toThrow();
    await sql`DELETE FROM accounts WHERE id = ${anna.id}::uuid`;
  });

  it("removes old credentials and notifications by their kind", async () => {
    const anna = await player();
    const ago = (days: number) => new Date(Date.now() - days * day).toISOString();
    for (const [type, days] of [
      ["friend.requested", 29],
      ["message.received", 31],
      ["trip.completed", 31],
      ["trip.completed", 91],
    ] as const) {
      await sql`INSERT INTO world_events
          (aggregate_type, aggregate_id, event_type, payload, idempotency_key, occurred_at)
        VALUES ('player', ${anna.id}, ${type}, '{}', ${randomUUID()}, ${ago(days)})`;
    }
    for (const [expires, revoked] of [
      [-5, null],
      [29, null],
      [31, null],
      [-5, 31],
    ] as const) {
      await sql`INSERT INTO account_sessions
          (id, account_id, token_hash, csrf_hash, created_at, last_seen_at, expires_at, revoked_at)
        VALUES (gen_random_uuid(), ${anna.id}::uuid, ${randomUUID()}, 'x', ${ago(60)}, ${ago(60)},
          ${ago(expires)}, ${revoked === null ? null : ago(revoked)})`;
    }
    for (const handled of [364, 366]) {
      await sql`INSERT INTO abuse_reports
          (id, player_id, reason, note, created_at, decision, handled_at)
        VALUES (gen_random_uuid(), ${anna.id}::uuid, 'other', '', ${ago(400)}, 'Test',
          ${ago(handled)})`;
    }
    await new RetentionService(sql).sweep();
    expect(await sql`SELECT 1 FROM abuse_reports WHERE player_id = ${anna.id}::uuid`).toHaveLength(
      1,
    );
    const kept = await sql`SELECT event_type FROM world_events
      WHERE aggregate_id = ${anna.id} ORDER BY occurred_at DESC`;
    expect(kept.map((row) => row.event_type)).toEqual(["friend.requested", "trip.completed"]);
    expect(
      (await sql`SELECT 1 FROM account_sessions WHERE account_id = ${anna.id}::uuid`).length,
    ).toBe(2);
  });
});
