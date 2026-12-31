import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import postgres, { type Sql } from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hashPassword } from "../src/server/accounts/crypto.js";
import type { AccountService } from "../src/server/accounts/service.js";
import { adminConfig, type AdminService } from "../src/server/admin/service.js";
import { createApplication } from "../src/server/app.js";
import { ServerMonitor } from "../src/server/monitor.js";
import type { StationService } from "../src/server/stations/service.js";
import { runMigrations } from "../src/server/persistence/migrate.js";
import type { ShipyardService } from "../src/server/ships/shipyard.js";

describe("server monitor", () => {
  it("counts runs and failures without repeating messages", () => {
    const monitor = new ServerMonitor();
    monitor.jobScheduled("sweep", 1_000);
    monitor.jobStarted("sweep")();
    monitor.jobStarted("sweep")(new Error("secret"));
    monitor.jobStarted("sweep");
    const { jobs, errors } = monitor.snapshot();
    expect(jobs).toMatchObject([{ name: "sweep", runs: 2, failures: 1, running: 1 }]);
    expect(errors).toHaveLength(1);
    expect(JSON.stringify(errors)).not.toContain("secret");
    for (let index = 0; index < 60; index += 1) monitor.failed("request", new Error());
    expect(monitor.snapshot().errors).toHaveLength(50);
  });
});

const databaseUrl = process.env.DATABASE_URL;

describe.skipIf(!databaseUrl)("administration", () => {
  const root = databaseUrl ? postgres(databaseUrl, { max: 1 }) : null;
  const databaseName = "admin_" + randomUUID().replaceAll("-", "");
  const password = "Administration-Test-1!";
  const reason = "Begründung";
  let passwordHash: string;
  let app: ReturnType<typeof createApplication>;
  let baseUrl: string;
  let sql: Sql;
  let accounts: AccountService;
  let admin: AdminService;
  let shipyard: ShipyardService;
  const chief = { id: "", name: "" };

  async function account(role: "player" | "moderator" | "admin" = "player") {
    const id = randomUUID();
    const name = "P" + id.slice(0, 12);
    await sql`INSERT INTO accounts (id, email, player_name, password_hash, status, email_verified_at)
      VALUES (${id}::uuid, ${id + "@example.invalid"}, ${name}, ${passwordHash}, 'active', now())`;
    await sql`INSERT INTO account_roles (account_id, role) VALUES (${id}::uuid, ${role})`;
    await shipyard.overview(id);
    return { id, name };
  }
  async function client(id: string) {
    const response = await fetch(baseUrl + "/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: id + "@example.invalid", password }),
    });
    const { csrfToken } = (await response.json()) as { csrfToken: string };
    const cookie = response.headers.get("set-cookie")!.split(";")[0]!;
    return (path: string, body?: object, method = "POST", token = csrfToken) =>
      fetch(baseUrl + path, {
        method: body ? method : "GET",
        headers: { cookie, "content-type": "application/json", "x-csrf-token": token },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
  }
  const audits = (targetId: string) => admin.audit({ targetId });
  const balance = async (id: string) => BigInt((await admin.player(id)).balanceMinorUnits);

  beforeAll(async () => {
    if (!databaseUrl || !root) throw new Error("DATABASE_URL is required");
    passwordHash = await hashPassword(password);
    await root.unsafe("CREATE DATABASE " + databaseName);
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
    accounts = app.modules.resolve<AccountService>("accounts.service");
    admin = app.modules.resolve<AdminService>("admin.service");
    shipyard = app.modules.resolve<ShipyardService>("ships.shipyard");
    Object.assign(chief, await account("admin"));
  });
  afterAll(async () => {
    if (app) await app.close();
    if (root) {
      await root.unsafe("DROP DATABASE IF EXISTS " + databaseName + " WITH (FORCE)");
      await root.end();
    }
  });

  it("opens each area only for the matching role", async () => {
    const [player, moderator] = [await account(), await account("moderator")];
    const status = async (id: string) => {
      const call = await client(id);
      const paths = ["players", "reports", "audit", "invites", "economy", "world", "status"];
      return Promise.all(paths.map(async (path) => (await call("/api/admin/" + path)).status));
    };
    expect(await status(player.id)).toEqual([403, 403, 403, 403, 403, 403, 403]);
    expect(await status(moderator.id)).toEqual([200, 200, 200, 403, 403, 403, 403]);
    expect(await status(chief.id)).toEqual([200, 200, 200, 200, 200, 200, 200]);

    const call = await client(moderator.id);
    const body = { accountId: player.id, status: "suspended", reason };
    const path = "/api/admin/accounts/status";
    expect((await call(path, body, "PATCH", "wrong-token-wrong-token-wrong")).status).toBe(403);
    expect((await call(path, { ...body, reason: undefined }, "PATCH")).status).toBe(400);
    expect((await call(path, body, "PATCH")).status).toBe(200);
    expect((await call("/api/admin/accounts/role", { ...body, role: "admin" })).status).toBe(403);
    expect((await call("/api/admin/economy/correct", {})).status).toBe(403);
    expect((await audits(player.id))[0]).toMatchObject({
      action: "account.status.changed",
      actorName: moderator.name,
      targetName: player.name,
      metadata: { status: "suspended", reason },
    });
  });

  it("keeps moderators from deciding about their own kind", async () => {
    const [moderator, other] = [await account("moderator"), await account("moderator")];
    for (const target of [other.id, chief.id]) {
      await expect(
        accounts.setAccountStatus(moderator.id, target, "disabled", reason),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
    await accounts.setAccountStatus(chief.id, other.id, "disabled", reason);
    await expect(
      accounts.setRole(moderator.id, moderator.id, "admin", reason),
    ).rejects.toMatchObject({ code: "SELF_ROLE_CHANGE" });
    await expect(accounts.setRole(moderator.id, other.id, "admin", reason)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("never loses the last administrator to parallel changes", async () => {
    const second = await account("admin");
    const results = await Promise.allSettled([
      accounts.setRole(chief.id, second.id, "player", reason),
      accounts.setRole(second.id, chief.id, "player", reason),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const left = await sql<Array<{ id: string }>>`SELECT account_id AS id FROM account_roles
      WHERE role = 'admin'`;
    expect(left).toHaveLength(1);
    if (left[0]!.id !== chief.id) await accounts.setRole(second.id, chief.id, "admin", reason);
    if (left[0]!.id !== chief.id) await accounts.setRole(chief.id, second.id, "player", reason);
  });

  it("finds players by name, and by address only with the right", async () => {
    const anna = await account();
    const address = anna.id + "@example.invalid";
    expect(await admin.players(anna.name.toUpperCase(), false)).toMatchObject([{ id: anna.id }]);
    expect(await admin.players(address, false)).toEqual([]);
    expect(await admin.players(address, true)).toMatchObject([{ id: anna.id }]);
    expect(await admin.players("%", true)).toEqual([]);
    expect(await admin.player(anna.id)).toMatchObject({ roles: ["player"], crewName: null });
    expect(JSON.stringify(await admin.player(anna.id))).not.toContain("@");
  });

  it("lists and revokes invitations", async () => {
    const id = randomUUID();
    await sql`INSERT INTO account_invites
        (id, email, role, token_hash, created_by, created_at, expires_at)
      VALUES (${id}::uuid, 'new@example.invalid', 'player', ${id}, ${chief.id}::uuid, now(),
        now() + interval '1 day')`;
    const state = async () => (await accounts.listInvites()).find((entry) => entry.id === id);
    expect(await state()).toMatchObject({ state: "open", creatorName: chief.name });
    await accounts.revokeInvite(chief.id, id);
    expect(await state()).toMatchObject({ state: "revoked" });
    await expect(accounts.revokeInvite(chief.id, id)).rejects.toMatchObject({
      code: "INVITE_CLOSED",
    });
  });

  it("collects reports once and documents the decision", async () => {
    const [anna, ben] = [await account(), await account()];
    const report = (playerId: string) =>
      admin.report({ reporterId: anna.id, playerId, reason: "cheating", note: "Hinweis" });
    const results = await Promise.allSettled([report(ben.id), report(ben.id)]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    await expect(report(anna.id)).rejects.toMatchObject({ code: "SELF_CONTACT" });
    expect((await admin.players(ben.name, false))[0]!.openReports).toBe(1);
    const open = (await admin.reports()).find((entry) => entry.playerId === ben.id)!;
    expect(open).toMatchObject({ reporterName: anna.name, decision: null });
    // Nobody decides about a report against themselves.
    await expect(admin.closeReport(ben.id, open.id, reason)).rejects.toMatchObject({
      code: "REPORT_CLOSED",
    });
    await admin.closeReport(chief.id, open.id, reason);
    expect((await audits(ben.id))[0]).toMatchObject({ action: "report.closed" });
    await report(ben.id);
    for (let index = 2; index < adminConfig.reportsPerDay; index += 1) {
      await report((await account()).id);
    }
    await expect(report(chief.id)).rejects.toMatchObject({ code: "RATE_LIMITED" });
  });

  it("corrects money once, in both directions and only with a trace", async () => {
    const anna = await account();
    const before = await balance(anna.id);
    const input = { id: randomUUID(), actorId: chief.id, playerId: anna.id, reason };
    const add = () => admin.correctMoney({ ...input, amountMinorUnits: "5000" });
    await Promise.all([add(), add()]);
    expect(await balance(anna.id)).toBe(before + 5_000n);
    await admin.correctMoney({ ...input, id: randomUUID(), amountMinorUnits: "-2000" });
    expect(await balance(anna.id)).toBe(before + 3_000n);
    expect(
      (await audits(anna.id)).filter((entry) => entry.action === "money.corrected"),
    ).toHaveLength(2);
    await expect(
      admin.correctMoney({ ...input, id: randomUUID(), amountMinorUnits: "-99999999999" }),
    ).rejects.toMatchObject({ code: "INSUFFICIENT_FUNDS" });
    expect(await audits(anna.id)).toHaveLength(2);
    await expect(
      admin.correctMoney({ ...input, playerId: chief.id, amountMinorUnits: "1" }),
    ).rejects.toMatchObject({ code: "SELF_CORRECTION" });
    const { transactions, supply } = await admin.economy(anna.id);
    expect(transactions[0]).toMatchObject({
      kind: "admin-correction",
      amountMinorUnits: "2000",
      from: { type: "player", name: anna.name },
      to: { type: "treasury" },
    });
    expect(supply.map((entry) => entry.ownerType)).toContain("treasury");
  });

  it("starts and stops events in the world", async () => {
    const sector = { x: 0, y: 0, z: 0 };
    const trigger = (kind: "raid" | "anomaly" | "war" | "strike") =>
      admin.trigger({ actorId: chief.id, kind, sector, reason });
    const active = async (kind: string) =>
      (await admin.world("")).incidents.filter((entry) => entry.kind === kind);
    for (const kind of ["raid", "anomaly"] as const) {
      if ((await active(kind)).length === 0) await trigger(kind);
      await expect(trigger(kind)).rejects.toMatchObject({ code: "INCIDENT_RUNNING" });
      expect(await active(kind)).toHaveLength(1);
    }
    // A sector with a single faction has nobody to fight.
    await trigger("war").catch((error: { code: string }) =>
      expect(["INCIDENT_IMPOSSIBLE", "INCIDENT_RUNNING"]).toContain(error.code),
    );
    const helped = (await active("aid")).length;
    await trigger("strike");
    const aid = (await active("aid")).find((entry) => entry.crisis === "strike")!;
    expect(await active("aid")).toHaveLength(helped + 1);
    await admin.stopIncident(chief.id, aid.id, reason);
    const [region] = await sql<Array<{ crises: Array<{ kind: string }> }>>`SELECT crises
      FROM market_regions WHERE sector_x = 0 AND sector_y = 0 AND sector_z = 0`;
    expect(region!.crises.some((crisis) => crisis.kind === "strike")).toBe(false);
    await expect(admin.stopIncident(chief.id, aid.id, reason)).rejects.toMatchObject({
      code: "INCIDENT_NOT_FOUND",
    });
    expect((await admin.audit({})).map((entry) => entry.action)).toContain("incident.triggered");
  });

  it("starts a war wherever two factions meet", async () => {
    const sectors = Array.from({ length: 40 }, (_, x) => ({ x: x + 10, y: 0, z: 0 }));
    let started = 0;
    for (const sector of sectors) {
      await admin.trigger({ actorId: chief.id, kind: "war", sector, reason }).then(
        () => (started += 1),
        (error: { code: string }) => expect(error.code).toBe("INCIDENT_IMPOSSIBLE"),
      );
      if (started === 2) break;
    }
    expect(started).toBe(2);
    const [war] = await sql<Array<{ details: { attackerId: string; defenderId: string } }>>`
      SELECT details FROM world_incidents WHERE kind = 'war' AND status = 'active' LIMIT 1`;
    expect(war!.details.attackerId).not.toBe(war!.details.defenderId);
  });

  it("changes relations and stations", async () => {
    const [relation] = (await admin.world("")).relations;
    const factionIds = relation!.factions.map((entry) => entry.id) as [string, string];
    await admin.setRelation({ actorId: chief.id, factionIds, value: -80, reason });
    expect((await admin.world("")).relations[0]!.value).toBe(-80);
    await expect(
      admin.setRelation({ actorId: chief.id, factionIds, value: 101, reason }),
    ).rejects.toMatchObject({ code: "VALIDATION_FAILED" });

    const [system] = await sql<Array<{ id: string }>>`SELECT system_id AS id FROM world_systems
      LIMIT 1`;
    const stationId = await app.modules.resolve<StationService>("stations.service").create({
      systemId: system!.id,
      name: "Alte Station",
      type: "orbital",
      operatorType: "npc",
    });
    const edit = { actorId: chief.id, stationId, name: "Neue Station", open: false, reason };
    await admin.editStation(edit);
    expect((await admin.world("neue st")).stations).toMatchObject([
      { id: stationId, status: "disabled" },
    ]);
    await expect(admin.editStation({ ...edit, name: " " })).rejects.toMatchObject({
      code: "VALIDATION_FAILED",
    });
  });

  it("shows the state of server and world", async () => {
    const status = await admin.status();
    expect(status.jobs.map((job) => job.name)).toContain("account-deletion");
    expect(status.requests.total).toBeGreaterThan(0);
    expect(status.world.politicsHoursBehind).toBe(0);
    expect(status.liveConnections).toBe(0);
    expect(Object.values(await admin.diagnose()).every((count) => count === 0)).toBe(true);
  });
});
