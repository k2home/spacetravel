import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import postgres, { type Sql } from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { toLocalInput } from "../src/client/views/crewPlanModel.js";
import { hashPassword } from "../src/server/accounts/crypto.js";
import { createApplication } from "../src/server/app.js";
import {
  CrewPlanningService,
  deputyRights,
  planningConfig,
  pollWinner,
} from "../src/server/crews/planning.js";
import { CrewService } from "../src/server/crews/service.js";
import type { MoneyService } from "../src/server/economy/service.js";
import type { InventoryService } from "../src/server/inventory/service.js";
import type { TradeService } from "../src/server/market/trade.js";
import { runMigrations } from "../src/server/persistence/migrate.js";
import type { GalaxyWorldService } from "../src/server/world/service.js";

const hour = 3_600_000;

describe("poll results", () => {
  it("follow the chosen majority and never break a tie", () => {
    expect(pollWinner([3, 2, 0], 20, "relative")).toBe(0);
    expect(pollWinner([2, 2], 4, "relative")).toBeNull();
    expect(pollWinner([0, 0], 4, "relative")).toBeNull();
    expect(pollWinner([2, 0], 4, "absolute")).toBeNull();
    expect(pollWinner([0, 3], 4, "absolute")).toBe(1);
    expect(pollWinner([4, 2], 20, "two_thirds")).toBe(0);
    expect(pollWinner([3, 2], 20, "two_thirds")).toBeNull();
  });

  it("come from times that survive the input field", () => {
    const date = new Date(2027, 0, 5, 7, 3);
    expect(toLocalInput(date)).toBe("2027-01-05T07:03");
    expect(new Date(toLocalInput(date)).getTime()).toBe(date.getTime());
  });
});

const databaseUrl = process.env.DATABASE_URL;

describe.skipIf(!databaseUrl)("crew planning", () => {
  const admin = databaseUrl ? postgres(databaseUrl, { max: 1 }) : null;
  const databaseName = "planning_" + randomUUID().replaceAll("-", "");
  const password = "Planning-Password-For-Tests-1!";
  let passwordHash: string;
  let app: ReturnType<typeof createApplication>;
  let baseUrl: string;
  let sql: Sql;
  let galaxy: GalaxyWorldService;
  let crews: CrewService;
  let planning: CrewPlanningService;
  let clock: Date;

  const at = (ms: number) => new Date(clock.getTime() + ms).toISOString();
  const pass = (ms: number) => {
    clock = new Date(clock.getTime() + ms);
  };
  async function player() {
    const id = randomUUID();
    await sql`INSERT INTO accounts (id, email, player_name, password_hash, status, email_verified_at)
      VALUES (${id}::uuid, ${id + "@example.invalid"}, ${"P" + id.slice(0, 12)}, ${passwordHash},
        'active', now())`;
    await sql`INSERT INTO account_roles (account_id, role) VALUES (${id}::uuid, 'player')`;
    return id;
  }
  async function crewWith(size: number) {
    const leader = await player();
    await crews.found(leader, { name: "Plan " + randomUUID().slice(0, 8), emblem: "star" });
    const { id, name } = (await crews.overview(leader)).crew!;
    const members: string[] = [];
    for (let index = 0; index < size; index += 1) {
      const member = await player();
      await crews.apply(member, id);
      await crews.invite(leader, member);
      members.push(member);
    }
    return { id, name, leader, members };
  }
  const notified = async (playerId: string) =>
    (await galaxy.getNotificationFeed(playerId, 20)).notifications
      .map((entry) => entry.type)
      .filter((type) => !["crew.joined", "crew.invited"].includes(type));
  const poll = (overrides: object = {}) => ({
    id: randomUUID(),
    question: "Wohin?",
    options: ["Nord", "Süd"],
    positionIds: [] as string[],
    majority: "relative",
    secret: false,
    endsAt: at(hour),
    ...overrides,
  });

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
    crews = new CrewService(
      sql,
      app.modules.resolve<MoneyService>("money.service"),
      app.modules.resolve<TradeService>("market.trade"),
      app.modules.resolve<InventoryService>("inventory.service"),
      () => clock,
    );
    planning = new CrewPlanningService(sql, crews, () => clock);
  });
  beforeEach(() => {
    // Ahead of the server's clock, so its background job finds nothing due.
    clock = new Date(Date.now() + 60 * 24 * hour);
  });
  afterAll(async () => {
    await app?.close();
    await admin?.unsafe("DROP DATABASE IF EXISTS " + databaseName + " WITH (FORCE)");
    await admin?.end({ timeout: 5 });
  });

  it("gives tasks to others only with their consent", async () => {
    const { leader, members } = await crewWith(2);
    const [anna, ben] = members as [string, string];
    const outsider = await player();
    const task = {
      id: randomUUID(),
      assigneeId: ben,
      title: " Erz holen ",
      note: "",
      dueAt: at(hour),
    };
    await Promise.all([planning.createTask(anna, task), planning.createTask(anna, task)]);
    expect((await planning.overview(ben)).tasks).toMatchObject([
      { title: "Erz holen", status: "offered", creator: { id: anna } },
    ]);
    // Tasks stay between the two of them, even for the leader.
    expect((await planning.overview(leader)).tasks).toEqual([]);
    expect(await notified(ben)).toEqual(["crew.task.offered"]);
    await expect(planning.setTaskStatus(anna, task.id, "open")).rejects.toMatchObject({
      code: "TASK_NOT_FOUND",
    });
    await expect(planning.setTaskStatus(ben, task.id, "done")).rejects.toMatchObject({
      code: "TASK_STATE",
    });
    await planning.setTaskStatus(ben, task.id, "open");
    pass(hour);
    await Promise.all([planning.settle(), planning.settle()]);
    expect(await notified(ben)).toEqual(["crew.task.due", "crew.task.offered"]);
    await planning.setTaskStatus(ben, task.id, "done");

    await expect(
      planning.createTask(anna, { ...task, id: randomUUID(), dueAt: null, assigneeId: outsider }),
    ).rejects.toMatchObject({ code: "MEMBER_NOT_FOUND" });
    await expect(planning.overview(outsider)).rejects.toMatchObject({ code: "NOT_IN_CREW" });
    const own = { id: randomUUID(), assigneeId: ben, title: "Eigene", note: "", dueAt: null };
    await planning.createTask(ben, own);
    await planning.removeTask(anna, own.id);
    expect((await planning.overview(ben)).tasks).toHaveLength(2);

    // Leaving cancels what the member has taken on.
    await crews.leave(ben);
    expect((await planning.overview(anna)).tasks).toEqual([]);
  });

  it("reminds members of a date unless they have declined", async () => {
    const { leader, members } = await crewWith(2);
    const [anna, ben] = members as [string, string];
    const event = { id: randomUUID(), title: "Treffen", note: "", startsAt: at(5 * hour) };
    await expect(planning.saveEvent(anna, event)).rejects.toMatchObject({
      code: "CREW_FORBIDDEN",
    });
    await expect(
      planning.saveEvent(leader, { ...event, startsAt: at(-hour) }),
    ).rejects.toMatchObject({ statusCode: 400 });
    await planning.saveEvent(leader, event);
    await planning.answerEvent(anna, event.id, true);
    await planning.answerEvent(ben, event.id, true);
    await planning.answerEvent(ben, event.id, false);
    const [view] = (await planning.overview(anna)).events;
    expect(view).toMatchObject({ ownAnswer: true });
    expect([view!.attending.length, view!.declined.length]).toEqual([1, 1]);

    pass(4 * hour);
    await Promise.all([planning.settle(), planning.settle()]);
    expect(await notified(anna)).toEqual(["crew.event"]);
    expect(await notified(leader)).toEqual(["crew.event"]);
    expect(await notified(ben)).toEqual([]);
    // Another time is another reminder, a new text is not.
    await planning.saveEvent(leader, { ...event, title: "Großes Treffen" });
    await planning.settle();
    expect(await notified(anna)).toHaveLength(1);
    await planning.saveEvent(leader, { ...event, startsAt: at(3 * hour) });
    await planning.settle();
    expect(await notified(anna)).toHaveLength(1);
    pass(2 * hour);
    await planning.settle();
    expect(await notified(anna)).toHaveLength(2);

    const foreign = await crewWith(0);
    await expect(planning.answerEvent(foreign.leader, event.id, true)).rejects.toMatchObject({
      code: "EVENT_NOT_FOUND",
    });
    await expect(
      planning.saveEvent(foreign.leader, { ...event, startsAt: at(hour) }),
    ).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });
    await planning.removeEvent(foreign.leader, event.id);
    expect((await planning.overview(leader)).events).toHaveLength(1);
    pass(planningConfig.keepMs + 2 * hour);
    await planning.sweep();
    expect((await planning.overview(leader)).events).toEqual([]);
  });

  it("shows the work at the crew's own planets in the calendar", async () => {
    const { id, leader } = await crewWith(0);
    await sql`INSERT INTO planet_claims (planet_id, owner_type, owner_id, system_id, location,
        planet_type, orbital_index, status, attempt_id, pilot_id, ship_id, fee_minor_units,
        started_at, completes_at)
      VALUES (${"planet-" + id}, 'crew', ${id}, 'system', '{"name":"Vega"}'::jsonb, 'rocky', 0,
        'reserved', ${randomUUID()}::uuid, ${leader}, 'ship', 100, ${at(0)}, ${at(hour)})`;
    expect((await planning.overview(leader)).automatic).toEqual([
      expect.objectContaining({ kind: "claim", subject: "Vega", at: at(hour) }),
    ]);
  });

  it("counts one vote for each eligible member", async () => {
    const { leader, members } = await crewWith(3);
    const [anna, ben, cara] = members as [string, string, string];
    await expect(planning.createPoll(anna, poll())).rejects.toMatchObject({
      code: "CREW_FORBIDDEN",
    });
    await expect(
      planning.createPoll(leader, poll({ options: ["Gleich", "Gleich"] })),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      planning.createPoll(leader, poll({ positionIds: [randomUUID()] })),
    ).rejects.toMatchObject({ code: "POSITION_NOT_FOUND" });
    const { positions } = await planning.overview(leader);
    const lowest = positions.filter((entry) => entry.kind === "rank").at(-1)!;
    const secret = poll({ positionIds: [lowest.id], secret: true, majority: "absolute" });
    await planning.createPoll(leader, secret);
    await planning.createPoll(leader, secret);
    expect(await notified(anna)).toEqual(["crew.poll"]);
    expect(await notified(leader)).toEqual([]);
    await expect(planning.vote(leader, secret.id, 0)).rejects.toMatchObject({
      code: "CREW_FORBIDDEN",
    });
    await expect(planning.vote(anna, secret.id, 2)).rejects.toMatchObject({ statusCode: 400 });
    await Promise.all([
      planning.vote(anna, secret.id, 0),
      planning.vote(anna, secret.id, 0),
      planning.vote(ben, secret.id, 1),
      planning.vote(cara, secret.id, 1),
    ]);
    await planning.vote(anna, secret.id, 1);
    expect((await planning.overview(leader)).polls).toMatchObject([
      { tally: null, votes: 3, eligible: 3, closed: false, mayVote: false },
    ]);
    // The vote of somebody who leaves before the end does not count.
    await crews.leave(cara);
    pass(hour);
    await expect(planning.vote(ben, secret.id, 0)).rejects.toMatchObject({ code: "POLL_CLOSED" });
    await Promise.all([planning.settle(), planning.settle()]);
    const result = { tally: [0, 2], eligible: 2, winner: 1, closed: true };
    expect((await planning.overview(leader)).polls).toMatchObject([result]);
    const { log } = (await crews.overview(anna)).crew!;
    expect(log.filter((entry) => entry.type === "poll.decided")).toMatchObject([
      { subject: "Wohin? (Süd)" },
    ]);
    // Later changes of the crew leave the result alone.
    await crews.leave(ben);
    expect((await planning.overview(leader)).polls).toMatchObject([result]);
  });

  it("lends rights to a deputy only for a while", async () => {
    const { leader, members } = await crewWith(2);
    const [anna, ben] = members as [string, string];
    const event = () => ({ id: randomUUID(), title: "Treffen", note: "", startsAt: at(48 * hour) });
    await expect(
      planning.appointDeputy(leader, anna, ["treasury_withdraw"], at(hour)),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      planning.appointDeputy(leader, anna, ["calendar"], at(planningConfig.maxDeputyMs + hour)),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(planning.appointDeputy(anna, ben, ["calendar"], at(hour))).rejects.toMatchObject({
      code: "CREW_FORBIDDEN",
    });
    await planning.appointDeputy(leader, anna, [...deputyRights], at(hour));
    expect(await notified(anna)).toEqual(["crew.deputy"]);
    await planning.saveEvent(anna, event());

    // Borrowed rights cannot be made permanent, neither for oneself nor for others.
    const role = { name: "Planung", rights: ["calendar"], dailyLimitMinorUnits: "0", share: 1 };
    await crews.savePosition(leader, "role", null, role);
    await crews.savePosition(leader, "rank", null, { ...role, name: "Unten", rights: [] });
    const crew = (await crews.overview(leader)).crew!;
    const roleId = crew.positions.find((entry) => entry.name === "Planung")!.id;
    const bottom = crew.positions.find((entry) => entry.name === "Unten")!.id;
    await crews.assign(leader, ben, bottom, []);
    await expect(crews.assign(anna, ben, bottom, [roleId])).rejects.toMatchObject({
      code: "CREW_FORBIDDEN",
    });
    await expect(planning.dismissDeputy(ben, anna)).rejects.toMatchObject({
      code: "CREW_FORBIDDEN",
    });

    pass(hour);
    await expect(planning.saveEvent(anna, event())).rejects.toMatchObject({
      code: "CREW_FORBIDDEN",
    });
    expect((await planning.overview(leader)).deputies).toEqual([]);
    await planning.appointDeputy(leader, anna, ["calendar"], at(hour));
    await planning.dismissDeputy(anna, anna);
    await expect(planning.saveEvent(anna, event())).rejects.toMatchObject({
      code: "CREW_FORBIDDEN",
    });
  });

  it("disappears with the crew", async () => {
    const { id, name, leader, members } = await crewWith(1);
    const [anna] = members as [string];
    await planning.createTask(leader, {
      id: randomUUID(),
      assigneeId: anna,
      title: "A",
      note: "",
      dueAt: null,
    });
    await planning.saveEvent(leader, {
      id: randomUUID(),
      title: "B",
      note: "",
      startsAt: at(hour * 9),
    });
    const question = poll();
    await planning.createPoll(leader, question);
    await planning.vote(anna, question.id, 0);
    await planning.appointDeputy(leader, anna, ["calendar"], at(hour));
    await crews.dissolve(leader, name);
    for (const table of [
      "crew_tasks",
      "crew_events",
      "crew_polls",
      "crew_votes",
      "crew_deputies",
    ]) {
      expect(await sql`SELECT 1 FROM ${sql(table)} WHERE crew_id = ${id}::uuid`).toHaveLength(0);
    }
  });

  it("is served over HTTP", async () => {
    clock = new Date();
    const { leader } = await crewWith(0);
    const login = await fetch(baseUrl + "/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: leader + "@example.invalid", password }),
    });
    const { csrfToken } = (await login.json()) as { csrfToken: string };
    const cookie = login.headers.get("set-cookie")!.split(";")[0]!;
    const post = (action: string, body: object, token = csrfToken) =>
      fetch(baseUrl + "/api/crew/planning/" + action, {
        method: "POST",
        headers: { "content-type": "application/json", cookie, "x-csrf-token": token },
        body: JSON.stringify(body),
      });
    const event = { id: randomUUID(), title: "Treffen", note: "", startsAt: at(5 * hour) };
    expect((await post("event", event, "wrong")).status).toBe(403);
    expect((await post("event", event)).status).toBe(200);
    expect((await post("answer", { id: event.id, attending: true })).status).toBe(200);
    expect((await post("poll", poll())).status).toBe(200);
    expect((await post("poll", poll({ options: "Nord" }))).status).toBe(400);
    expect((await fetch(baseUrl + "/api/crew/planning")).status).toBe(401);
    const overview = await fetch(baseUrl + "/api/crew/planning", { headers: { cookie } });
    expect(await overview.json()).toMatchObject({
      events: [{ title: "Treffen", ownAnswer: true }],
      polls: [{ question: "Wohin?" }],
    });
  });
});
