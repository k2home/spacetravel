import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import postgres, { type Sql } from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hashPassword } from "../src/server/accounts/crypto.js";
import { createApplication } from "../src/server/app.js";
import { crewConfig, CrewService, shareOut } from "../src/server/crews/service.js";
import { recipes } from "../src/server/crafting/recipes.js";
import { salvagePrice } from "../src/server/crews/salvage.js";
import type { MoneyService } from "../src/server/economy/service.js";
import { tradeConfig, type TradeService } from "../src/server/market/trade.js";
import type { InventoryService } from "../src/server/inventory/service.js";
import type { PlayerStorageService } from "../src/server/inventory/storage.js";
import { runMigrations } from "../src/server/persistence/migrate.js";
import type { TravelService } from "../src/server/navigation/travel.js";
import type { PersonalShipService } from "../src/server/ships/service.js";
import type { SocialService } from "../src/server/social/service.js";
import type { GalaxyWorldService } from "../src/server/world/service.js";

describe("crew shares", () => {
  it("lose nothing and follow the weights", () => {
    const members = [
      { id: "leader", share: 2 },
      { id: "a", share: 1 },
      { id: "b", share: 0 },
    ];
    expect([...shareOut(100n, members, "leader").values()]).toEqual([67n, 33n, 0n]);
    const nobody = members.map((member) => ({ ...member, share: 0 }));
    expect([...shareOut(100n, nobody, "leader").values()]).toEqual([100n, 0n, 0n]);
  });
});

const databaseUrl = process.env.DATABASE_URL;

describe.skipIf(!databaseUrl)("crews", () => {
  const admin = databaseUrl ? postgres(databaseUrl, { max: 1 }) : null;
  const databaseName = "crews_" + randomUUID().replaceAll("-", "");
  const password = "Crew-Password-For-Tests-1!";
  let passwordHash: string;
  let app: ReturnType<typeof createApplication>;
  let baseUrl: string;
  let sql: Sql;
  let trade: TradeService;
  let social: SocialService;
  let crews: CrewService;
  let inventory: InventoryService;
  let storage: PlayerStorageService;
  let clock = new Date();

  async function player() {
    const id = randomUUID();
    await sql`INSERT INTO accounts (id, email, player_name, password_hash, status, email_verified_at)
      VALUES (${id}::uuid, ${id + "@example.invalid"}, ${"Crw" + id.replaceAll("-", "").slice(0, 16)},
        ${passwordHash}, 'active', now())`;
    await sql`INSERT INTO account_roles (account_id, role) VALUES (${id}::uuid, 'player')`;
    return id;
  }
  const crewOf = async (id: string) => (await crews.overview(id)).crew!;
  const balance = async (id: string) => BigInt((await trade.overview(id)).balanceMinorUnits);
  const position = {
    name: "Neu",
    rights: [] as string[],
    dailyLimitMinorUnits: "0",
    share: 1,
  };
  /** A crew whose members all start with the lowest rank. */
  async function crewWith(size: number) {
    const leader = await player();
    await crews.found(leader, { name: "Crew " + randomUUID().slice(0, 8), emblem: "star" });
    const { id } = await crewOf(leader);
    const members: string[] = [];
    for (let index = 0; index < size; index += 1) {
      const member = await player();
      await crews.apply(member, id);
      await crews.invite(leader, member);
      members.push(member);
    }
    return { id, leader, members };
  }
  /** Gives a member a role with the given rights. */
  async function grant(leader: string, member: string, rights: string[], limit = "0") {
    const name = "R" + randomUUID().slice(0, 8);
    await crews.savePosition(leader, "role", null, {
      ...position,
      name,
      rights,
      dailyLimitMinorUnits: limit,
    });
    const crew = await crewOf(leader);
    const role = crew.positions.find((entry) => entry.name === name)!;
    const { rankId, roleIds } = crew.members.find((entry) => entry.id === member)!;
    await crews.assign(leader, member, rankId, [...roleIds, role.id]);
    return role.id;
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
    trade = app.modules.resolve<TradeService>("market.trade");
    social = app.modules.resolve<SocialService>("social.service");
    inventory = app.modules.resolve<InventoryService>("inventory.service");
    storage = app.modules.resolve<PlayerStorageService>("inventory.storage");
    crews = new CrewService(
      sql,
      app.modules.resolve<MoneyService>("money.service"),
      trade,
      inventory,
      () => clock,
    );
  });

  afterAll(async () => {
    await app?.close();
    await admin?.unsafe("DROP DATABASE IF EXISTS " + databaseName + " WITH (FORCE)");
    await admin?.end({ timeout: 5 });
  });

  it("are founded for free, once per player and with a unique name", async () => {
    const [anna, ben] = [await player(), await player()];
    const before = await balance(anna);
    const name = "Nordlicht " + randomUUID().slice(0, 6);
    const results = await Promise.allSettled([
      crews.found(anna, { name, emblem: "star" }),
      crews.found(anna, { name: name + "x", emblem: "star" }),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(await balance(anna)).toBe(before);
    const crew = await crewOf(anna);
    expect(crew).toMatchObject({ isLeader: true, treasuryMinorUnits: "0" });
    await expect(
      crews.found(ben, { name: crew.name.toUpperCase(), emblem: "star" }),
    ).rejects.toMatchObject({ code: "CREW_NAME_TAKEN" });
    await expect(crews.found(ben, { name: "ab", emblem: "star" })).rejects.toMatchObject({
      statusCode: 400,
    });
    expect((await crews.overview(ben)).crew).toBeNull();
    expect(await crews.directory(crew.name)).toEqual([
      {
        id: crew.id,
        name: crew.name,
        emblem: "star",
        description: "",
        acceptsApplications: true,
        members: 1,
        leader: { id: anna, name: crew.members[0]!.name },
      },
    ]);
    expect(await crews.directory("%")).toEqual([]);
  });

  it("take members by invitation or application", async () => {
    const { id, leader } = await crewWith(0);
    const [anna, ben, cara] = [await player(), await player(), await player()];
    await crews.invite(leader, anna);
    await crews.invite(leader, anna);
    expect((await crews.overview(anna)).requests).toMatchObject([
      { crewId: id, kind: "invitation" },
    ]);
    await crews.apply(anna, id);
    expect((await crewOf(anna)).id).toBe(id);
    // An ordinary member decides nothing.
    await expect(crews.invite(anna, ben)).rejects.toMatchObject({ code: "CREW_FORBIDDEN" });
    await crews.apply(ben, id);
    expect((await crewOf(anna)).requests).toEqual([]);
    expect((await crewOf(leader)).requests).toMatchObject([{ playerId: ben, kind: "application" }]);
    await crews.rejectRequest(leader, ben);
    expect((await crews.overview(ben)).requests).toEqual([]);

    await crews.apply(cara, id);
    await Promise.allSettled([
      crews.invite(leader, cara),
      crews.found(cara, { name: "Eigene " + randomUUID().slice(0, 6), emblem: "star" }),
    ]);
    const [count] = await sql<Array<{ count: number }>>`SELECT count(*)::int AS count
      FROM crew_members WHERE player_id = ${cara}::uuid`;
    expect(count!.count).toBe(1);
  });

  it("never let anybody grant or use more than the own rights", async () => {
    const { leader, members } = await crewWith(3);
    const [anna, ben, cara] = members as [string, string, string];
    const strong = await grant(leader, cara, ["treasury_withdraw"], "500");
    await grant(leader, anna, ["assign", "exclude", "pin"]);
    const weak = await grant(leader, ben, ["pin"]);
    const crew = await crewOf(leader);
    const [top, middle, low] = crew.positions.filter((entry) => entry.kind === "rank");
    // Equal rank: neither changing nor excluding.
    await expect(crews.assign(anna, ben, low!.id, [])).rejects.toMatchObject({
      code: "CREW_FORBIDDEN",
    });
    await expect(crews.exclude(anna, ben, "Grund")).rejects.toMatchObject({
      code: "CREW_FORBIDDEN",
    });
    const own = crew.members.find((entry) => entry.id === anna)!.roleIds;
    await crews.assign(leader, anna, middle!.id, own);
    await crews.assign(anna, ben, low!.id, []);
    await crews.assign(anna, ben, low!.id, [weak]);
    for (const attempt of [
      () => crews.assign(anna, ben, low!.id, [weak, strong]),
      () => crews.assign(anna, ben, middle!.id, [weak]),
      () => crews.assign(anna, ben, top!.id, [weak]),
      () => crews.assign(anna, cara, low!.id, []),
      () => crews.assign(anna, anna, top!.id, []),
      () => crews.assign(anna, leader, low!.id, []),
      () => crews.exclude(anna, leader, "Putsch"),
      () => crews.savePosition(anna, "role", null, position),
      () => crews.edit(anna, { name: "Gekapert" }),
      () => crews.edit(anna, { description: "Neu" }),
      () => crews.appointLeader(anna, anna),
      () => crews.dissolve(anna, crew.name),
    ]) {
      await expect(attempt()).rejects.toMatchObject({ code: "CREW_FORBIDDEN" });
    }
    // A right taken away is gone with the next request.
    await crews.savePosition(leader, "role", weak, position);
    await expect(crews.pin(ben, randomUUID(), true)).rejects.toMatchObject({
      code: "CREW_FORBIDDEN",
    });
  });

  it("keep the treasury within balance and personal limits", async () => {
    const { leader, members } = await crewWith(2);
    const [anna, ben] = members as [string, string];
    const start = await balance(ben);
    const id = randomUUID();
    await Promise.all([crews.deposit(ben, id, "5000"), crews.deposit(ben, id, "5000")]);
    expect(await balance(ben)).toBe(start - 5000n);
    await expect(crews.deposit(ben, id, "4000")).rejects.toMatchObject({
      code: "IDEMPOTENCY_CONFLICT",
    });
    await expect(crews.withdraw(anna, randomUUID(), "1")).rejects.toMatchObject({
      code: "CREW_FORBIDDEN",
    });
    await grant(leader, anna, ["treasury_withdraw"], "1000");
    const attempts = await Promise.allSettled(
      Array.from({ length: 5 }, () => crews.withdraw(anna, randomUUID(), "400")),
    );
    expect(attempts.filter((attempt) => attempt.status === "fulfilled")).toHaveLength(2);
    expect(await crewOf(anna)).toMatchObject({
      treasuryMinorUnits: "4200",
      withdrawableMinorUnits: "200",
      transactions: [],
    });
    clock = new Date(clock.getTime() + crewConfig.limitWindowMs + 1);
    await crews.withdraw(anna, randomUUID(), "1000");
    await expect(crews.withdraw(leader, randomUUID(), "3201")).rejects.toMatchObject({
      code: "INSUFFICIENT_FUNDS",
    });
    // Contributions of others and single bookings need the matching right.
    const contributed = (crew: Awaited<ReturnType<typeof crewOf>>, who: string) =>
      crew.members.find((entry) => entry.id === who)!.contributedMinorUnits;
    expect(contributed(await crewOf(anna), ben)).toBeNull();
    expect(contributed(await crewOf(ben), ben)).toBe("5000");
    expect(contributed(await crewOf(leader), ben)).toBe("5000");
    expect((await crewOf(leader)).transactions).toHaveLength(4);
  });

  it("exclude with a reason and allow one appeal", async () => {
    const { id, leader, members } = await crewWith(1);
    const anna = members[0]!;
    await expect(crews.exclude(leader, anna, " ")).rejects.toMatchObject({ statusCode: 400 });
    await crews.exclude(leader, anna, "Kein Kontakt");
    const { crew, exclusions } = await crews.overview(anna);
    expect(crew).toBeNull();
    expect(exclusions).toMatchObject([{ reason: "Kein Kontakt", appeal: null, decision: null }]);
    await expect(crews.appeal(leader, exclusions[0]!.id, "Nein")).rejects.toMatchObject({
      code: "APPEAL_NOT_POSSIBLE",
    });
    await crews.appeal(anna, exclusions[0]!.id, "Ich war im Urlaub");
    await expect(crews.appeal(anna, exclusions[0]!.id, "Nochmal")).rejects.toMatchObject({
      code: "APPEAL_NOT_POSSIBLE",
    });
    const [appeal] = (await crewOf(leader)).appeals;
    await crews.decideAppeal(leader, appeal!.id, true);
    await expect(crews.decideAppeal(leader, appeal!.id, false)).rejects.toMatchObject({
      code: "APPEAL_NOT_FOUND",
    });
    await crews.apply(anna, id);
    expect((await crewOf(anna)).id).toBe(id);
    const galaxy = app.modules.resolve<GalaxyWorldService>("world.galaxy");
    const { notifications } = await galaxy.getNotificationFeed(anna, 10);
    expect(notifications.map((entry) => entry.type)).toEqual([
      "crew.invited",
      "crew.excluded",
      "crew.joined",
    ]);
  });

  it("always keep a leader", async () => {
    const { leader, members } = await crewWith(2);
    const [anna, ben] = members as [string, string];
    await expect(crews.leave(leader)).rejects.toMatchObject({ code: "SUCCESSOR_REQUIRED" });
    await grant(leader, ben, ["deputy"]);
    await crews.leave(leader);
    expect(await crewOf(ben)).toMatchObject({ isLeader: true });
    await crews.appointLeader(ben, anna);
    expect((await crewOf(ben)).isLeader).toBe(false);
    // Only a permanently disabled account loses the leadership, not a suspended one.
    await sql`UPDATE accounts SET status = 'suspended' WHERE id = ${anna}::uuid`;
    expect((await crewOf(ben)).isLeader).toBe(false);
    await sql`UPDATE accounts SET status = 'disabled' WHERE id = ${anna}::uuid`;
    expect((await crewOf(ben)).isLeader).toBe(true);
  });

  describe("storage", () => {
    const ore = "resource.iron-ore";
    /** The personal inventory with some ore in it. */
    async function withOre(id: string, quantity: number) {
      const [own] = await storage.list(id, []);
      await inventory.add(own!.id, { type: "player", id }, ore, quantity, "test:" + randomUUID());
      return own!.id;
    }
    const stackIn = async (id: string, containerId: string) =>
      (await inventory.get(containerId, { type: "player", id })).stacks[0]!;
    const goods = (containerId: string, stackId: string, quantity: number) => ({
      id: randomUUID(),
      containerId,
      stackId,
      quantity,
    });
    const stored = async (id: string) =>
      (await crewOf(id)).storage.stacks.reduce((sum, stack) => sum + stack.quantity, 0);

    it("is moved only by members with the right and never twice", async () => {
      const { leader, members } = await crewWith(2);
      const [anna, ben] = members as [string, string];
      const [own, other] = [await withOre(anna, 50), await withOre(ben, 5)];
      const stack = await stackIn(anna, own);
      await expect(crews.storeGoods(anna, goods(own, stack.id, 5))).rejects.toMatchObject({
        code: "CREW_FORBIDDEN",
      });
      const role = await grant(leader, anna, ["storage_goods"]);
      const input = goods(own, stack.id, 30);
      await Promise.all([crews.storeGoods(anna, input), crews.storeGoods(anna, input)]);
      expect(await stored(ben)).toBe(30);
      expect((await stackIn(anna, own)).quantity).toBe(20);
      const crewStack = (await crewOf(anna)).storage.stacks[0]!;
      const attempts = await Promise.allSettled(
        Array.from({ length: 4 }, () => crews.takeGoods(anna, goods(own, crewStack.id, 12))),
      );
      expect(attempts.filter((attempt) => attempt.status === "fulfilled")).toHaveLength(2);
      expect(await stored(anna)).toBe(6);
      // Neither foreign inventories nor the storage of the crew itself can be named.
      const foreign = await stackIn(ben, other);
      await expect(crews.storeGoods(anna, goods(other, foreign.id, 1))).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
      await expect(crews.takeGoods(anna, goods(other, crewStack.id, 1))).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
      const [container] = await sql<Array<{ id: string }>>`SELECT id FROM inventory_containers
        WHERE owner_type = 'crew' AND owner_id = ${(await crewOf(anna)).id}`;
      await expect(
        crews.takeGoods(anna, goods(container!.id, crewStack.id, 1)),
      ).rejects.toMatchObject({ code: "INVENTORY_NOT_FOUND" });
      await expect(
        inventory.transfer(
          container!.id,
          own,
          { type: "player", id: anna },
          crewStack.id,
          1,
          "x".repeat(9),
        ),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      expect((await crewOf(anna)).storage.movements).toEqual([]);
      const { movements } = (await crewOf(leader)).storage;
      expect(movements.map((entry) => [entry.stored, entry.quantity])).toEqual([
        [false, 12],
        [false, 12],
        [true, 30],
      ]);
      await crews.savePosition(leader, "role", role, position);
      await expect(crews.takeGoods(anna, goods(own, crewStack.id, 1))).rejects.toMatchObject({
        code: "CREW_FORBIDDEN",
      });
    });

    it("is out of reach for a ship in a fight, but not on a journey", async () => {
      const { leader } = await crewWith(0);
      const ships = app.modules.resolve<PersonalShipService>("ships.personal");
      const ship = (await ships.overview(leader)).ships[0]!;
      const hold = (await storage.list(leader, [ship])).find(
        (entry) => entry.ownerType === "ship",
      )!;
      await inventory.add(hold.id, { type: "player", id: leader }, ore, 5, "test:" + randomUUID());
      const stack = await stackIn(leader, hold.id);
      await app.modules.resolve<TravelService>("navigation.travel").overview(leader);
      await sql`INSERT INTO ship_trips (id, idempotency_key, request_fingerprint, ship_id, player_id,
          origin, destination, route, graph_revision, fuel_reserved, status, started_at, arrives_at)
        VALUES (${randomUUID()}::uuid, ${"trip:" + randomUUID()}, 'test', ${ship.id}, ${leader},
          '{}', '{}', '{}', 'test', 0, 'paused', now(), now() + interval '1 day')`;
      await expect(crews.storeGoods(leader, goods(hold.id, stack.id, 1))).rejects.toMatchObject({
        code: "SHIP_BUSY",
      });
      await sql`UPDATE ship_trips SET status = 'running' WHERE ship_id = ${ship.id}`;
      await crews.storeGoods(leader, goods(hold.id, stack.id, 5));
      expect(await stored(leader)).toBe(5);
    });

    it("grows for money from the treasury up to a limit", async () => {
      const { startUnits, stepUnits, stepCostMinorUnits, maxUnits } = crewConfig.storage;
      const { id, leader, members } = await crewWith(1);
      const anna = members[0]!;
      await expect(crews.extendStorage(anna, startUnits)).rejects.toMatchObject({
        code: "CREW_FORBIDDEN",
      });
      await expect(crews.extendStorage(leader, startUnits)).rejects.toMatchObject({
        code: "INSUFFICIENT_FUNDS",
      });
      expect((await crewOf(leader)).storage.capacityUnits).toBe(startUnits);
      await grant(leader, anna, ["storage_capacity", "treasury_withdraw"], "100");
      await crews.deposit(leader, randomUUID(), String(stepCostMinorUnits + 500));
      await Promise.all([
        crews.extendStorage(anna, startUnits),
        crews.extendStorage(anna, startUnits),
      ]);
      // The extension leaves the personal limit untouched.
      expect(await crewOf(anna)).toMatchObject({
        treasuryMinorUnits: "500",
        withdrawableMinorUnits: "100",
        storage: {
          capacityUnits: startUnits + stepUnits,
          extension: { costMinorUnits: String(2 * stepCostMinorUnits) },
        },
      });
      // Both bookings carry the same time of the test clock.
      expect((await crewOf(leader)).transactions.map((entry) => entry.kind).sort()).toEqual([
        "cash",
        "storage",
      ]);
      await sql`UPDATE inventory_containers SET capacity_weight_grams = ${maxUnits * 1_000_000},
        capacity_volume_cm3 = ${maxUnits * 1_000_000} WHERE owner_type = 'crew' AND owner_id = ${id}`;
      await expect(crews.extendStorage(leader, maxUnits)).rejects.toMatchObject({
        code: "STORAGE_LIMIT",
      });
    });

    it("is sold when the crew is dissolved", async () => {
      const { id, leader, members } = await crewWith(1);
      const own = await withOre(leader, 10);
      await crews.storeGoods(leader, goods(own, (await stackIn(leader, own)).id, 10));
      const before = await balance(members[0]!);
      await crews.dissolve(leader, (await crewOf(leader)).name);
      const proceeds = salvagePrice(ore) * 10n;
      expect((await balance(members[0]!)) - before).toBe(proceeds / 2n);
      expect((await crews.overview(leader)).settlements).toMatchObject([
        { goodsMinorUnits: proceeds.toString() },
      ]);
      const left = await sql`SELECT 1 FROM inventory_containers WHERE owner_id = ${id}`;
      expect(left).toHaveLength(0);
    });

    it("never pays more than a station", () => {
      for (const [itemId, price] of Object.entries(tradeConfig.stationPrices)) {
        expect(Number(salvagePrice(itemId))).toBeLessThanOrEqual(
          price * (1 - tradeConfig.stationPriceSpread),
        );
      }
      for (const recipe of recipes) expect(salvagePrice(recipe.itemId)).toBeGreaterThan(0n);
      expect(salvagePrice("unknown.item")).toBe(0n);
    });
  });

  it("share out the treasury when they are dissolved", async () => {
    const { id, leader, members } = await crewWith(2);
    const [anna, ben] = members as [string, string];
    const { name, positions } = await crewOf(leader);
    const top = positions[0]!;
    await crews.savePosition(leader, "rank", top.id, { ...top, share: 2 });
    await crews.deposit(anna, randomUUID(), "1001");
    const before = await Promise.all([leader, anna, ben].map(balance));
    await expect(crews.dissolve(leader, "falsch")).rejects.toMatchObject({
      code: "CONFIRMATION_REQUIRED",
    });
    await crews.dissolve(leader, name);
    const after = await Promise.all([leader, anna, ben].map(balance));
    expect(after.map((amount, index) => amount - before[index]!)).toEqual([501n, 250n, 250n]);
    const { crew, settlements } = await crews.overview(ben);
    expect(crew).toBeNull();
    expect(settlements).toMatchObject([{ id, crewName: name }]);
    expect(settlements[0]!.payouts.map((entry) => entry.amountMinorUnits)).toEqual([
      "501",
      "250",
      "250",
    ]);
    expect((await crews.overview(await player())).settlements).toEqual([]);
    await crews.found(ben, { name, emblem: "comet" });
  });

  it("keep their log unchangeable and forget actions after 30 days", async () => {
    const { id, leader, members } = await crewWith(1);
    await crews.announce(leader, "Treffen am Samstag");
    await crews.invite(leader, await player());
    const types = async (who: string) => (await crewOf(who)).log.map((entry) => entry.type);
    expect(await types(leader)).toContain("member.invited");
    expect(await types(members[0]!)).not.toContain("member.invited");
    expect(await types(members[0]!)).toContain("announcement");
    await expect(
      sql`UPDATE crew_log SET subject = 'anders' WHERE crew_id = ${id}::uuid`,
    ).rejects.toThrow(/cannot be changed/);
    const now = clock;
    clock = new Date(now.getTime() - crewConfig.actionLogMs - 2 * 86_400_000);
    await crews.invite(leader, await player());
    await crews.announce(leader, "Lange her");
    clock = now;
    const stored = async () => {
      const rows = await sql<Array<{ event_type: string }>>`SELECT event_type FROM crew_log
        WHERE crew_id = ${id}::uuid AND event_type IN ('member.invited', 'announcement')
        ORDER BY event_type`;
      return rows.map((row) => row.event_type);
    };
    expect(await stored()).toHaveLength(4);
    await crews.sweep();
    expect(await stored()).toEqual(["announcement", "announcement", "member.invited"]);
    await expect(sql`DELETE FROM crew_log WHERE crew_id = ${id}::uuid`).rejects.toThrow(
      /cannot be deleted/,
    );
  });

  it("set rules for members and can stop taking applications", async () => {
    const { id, leader, members } = await crewWith(2);
    const [helper, member] = members as [string, string];
    const change = { internalRules: "Erst fragen, dann fliegen.", acceptsApplications: false };
    await expect(crews.edit(member, change)).rejects.toMatchObject({ code: "CREW_FORBIDDEN" });
    await grant(leader, helper, ["rules"]);
    await crews.edit(helper, change);
    await crews.edit(helper, change);
    expect(await crewOf(member)).toMatchObject(change);
    const logged = (await crewOf(member)).log.map((entry) => entry.type);
    expect(logged.filter((type) => type === "crew.rules")).toHaveLength(1);
    expect(logged.filter((type) => type === "applications.closed")).toHaveLength(1);
    // Others learn that the crew is closed, but not its rules.
    const [listed] = (await crews.directory("")).filter((entry) => entry.id === id);
    expect(listed).toMatchObject({ acceptsApplications: false });
    expect(JSON.stringify(listed)).not.toContain("fragen");
    const [invited, stranger] = [await player(), await player()];
    await expect(crews.apply(stranger, id)).rejects.toMatchObject({ code: "APPLICATIONS_CLOSED" });
    await crews.invite(leader, invited);
    await crews.apply(invited, id);
    expect((await crewOf(leader)).members).toHaveLength(4);
    await crews.edit(leader, { acceptsApplications: true });
    await crews.apply(stranger, id);
  });

  it("have a chat of their own with pinned messages", async () => {
    const [first, second] = [await crewWith(1), await crewWith(0)];
    const member = first.members[0]!;
    const id = randomUUID();
    const text = "Nur für uns " + id;
    await social.send({ id, senderId: member, recipientId: null, toCrew: true, text });
    const texts = async (who: string) =>
      (await social.crewMessages(who)).map((entry) => entry.text);
    expect(await texts(first.leader)).toEqual([text]);
    expect(await texts(second.leader)).toEqual([]);
    expect((await social.globalMessages()).map((entry) => entry.text)).not.toContain(text);
    await expect(
      social.send({
        id: randomUUID(),
        senderId: await player(),
        recipientId: null,
        toCrew: true,
        text,
      }),
    ).rejects.toMatchObject({ code: "NOT_IN_CREW" });
    // Neither another crew nor the global moderation reaches the message.
    await crews.pin(second.leader, id, true);
    await social.removeGlobal(second.leader, id);
    expect((await social.crewMessages(member))[0]!.pinned).toBe(false);
    await crews.pin(first.leader, id, true);
    await sql`UPDATE chat_messages SET sent_at = now() - interval '3 days',
      expires_at = now() - interval '2 days' WHERE id = ${id}::uuid`;
    await social.sweep();
    expect(await social.crewMessages(member)).toMatchObject([{ id, pinned: true }]);
    await crews.exclude(first.leader, member, "Test");
    expect(await texts(member)).toEqual([]);
    await crews.pin(first.leader, id, false);
    await social.sweep();
    expect(await texts(first.leader)).toEqual([]);
  });

  it("are served over HTTP", async () => {
    const id = await player();
    const login = await fetch(baseUrl + "/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: id + "@example.invalid", password }),
    });
    const { csrfToken } = (await login.json()) as { csrfToken: string };
    const cookie = login.headers.get("set-cookie")!.split(";")[0]!;
    const post = (path: string, body: object, token = csrfToken) =>
      fetch(baseUrl + "/api/crew/" + path, {
        method: "POST",
        headers: { "content-type": "application/json", cookie, "x-csrf-token": token },
        body: JSON.stringify(body),
      });
    const name = "Http " + randomUUID().slice(0, 8);
    expect((await fetch(baseUrl + "/api/crew")).status).toBe(401);
    expect((await post("found", { name, emblem: "star" }, "wrong")).status).toBe(403);
    const founded = await post("found", { name, emblem: "star" });
    expect(founded.status).toBe(200);
    const { crew } = (await founded.json()) as {
      crew: { name: string; positions: Array<{ id: string }> };
    };
    expect(crew.name).toBe(name);
    expect((await post("edit", { description: "" })).status).toBe(200);
    expect((await post("deposit", { id: randomUUID(), amountMinorUnits: "-5" })).status).toBe(400);
    expect((await post("deposit", { id: randomUUID(), amountMinorUnits: "500" })).status).toBe(200);
    expect((await post("remove-position", { id: crew.positions[0]!.id })).status).toBe(409);
    expect(
      (
        await post("position", {
          kind: "rank",
          name: "X",
          rights: ["all"],
          dailyLimitMinorUnits: "0",
          share: 1,
        })
      ).status,
    ).toBe(400);
    const list = await fetch(baseUrl + "/api/crews?name=" + encodeURIComponent(name), {
      headers: { cookie },
    });
    expect(await list.json()).toMatchObject({ crews: [{ name, members: 1 }] });
    const chat = await fetch(baseUrl + "/api/social/messages", {
      method: "POST",
      headers: { "content-type": "application/json", cookie, "x-csrf-token": csrfToken },
      body: JSON.stringify({ id: randomUUID(), text: "Hallo Crew", to: "crew" }),
    });
    expect(chat.status).toBe(200);
    const messages = await fetch(baseUrl + "/api/social/messages?with=crew", {
      headers: { cookie },
    });
    expect(await messages.json()).toMatchObject({ messages: [{ text: "Hallo Crew" }] });
    const dissolved = await post("dissolve", { name });
    expect(await dissolved.json()).toMatchObject({ crew: null, settlements: [{ crewName: name }] });
  });
});
