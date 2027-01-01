import { randomUUID } from "node:crypto";
import postgres, { type Sql } from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApplication } from "../src/server/app.js";
import { factions, levelFrom } from "../src/server/factions/factions.js";
import type { FactionService } from "../src/server/factions/service.js";
import type { TradeService } from "../src/server/market/trade.js";
import type { SystemLocation } from "../src/server/navigation/travel.js";
import { runMigrations } from "../src/server/persistence/migrate.js";
import { shipModules, type PersonalShipService } from "../src/server/ships/service.js";
import type { ShipyardService } from "../src/server/ships/shipyard.js";
import { achievementConfig, AchievementService } from "../src/server/social/achievements.js";
import { socialConfig, type SocialService } from "../src/server/social/service.js";
import { NewsService } from "../src/server/world/news.js";
import type { GalaxyWorldService } from "../src/server/world/service.js";
import { factionPatterns, paintColours, paintPatterns } from "../src/shared/paint.js";
import { factionTitles } from "../src/shared/titles.js";

describe("rewards of the factions", () => {
  it("exist for every faction", () => {
    for (const { id } of factions) {
      expect(factionTitles[id]).toHaveLength(2);
      expect(Object.values(paintColours).filter((entry) => entry.factionId === id)).toHaveLength(1);
      const patterns = Object.keys(factionPatterns).filter(
        (entry) => factionPatterns[entry] === id,
      );
      expect(patterns).toHaveLength(1);
      expect(paintPatterns[patterns[0]!]).toBeDefined();
      expect(shipModules.filter((module) => module.factionId === id)).toHaveLength(1);
    }
  });
});

const databaseUrl = process.env.DATABASE_URL;

describe.skipIf(!databaseUrl)("community", () => {
  const admin = databaseUrl ? postgres(databaseUrl, { max: 1 }) : null;
  const databaseName = "community_" + randomUUID().replaceAll("-", "");
  let app: ReturnType<typeof createApplication>;
  let sql: Sql;
  let social: SocialService;
  let shipyard: ShipyardService;
  let ships: PersonalShipService;
  let factionService: FactionService;
  let galaxy: GalaxyWorldService;
  let clock = new Date();
  const later = (days: number) => (clock = new Date(clock.getTime() + days * 86_400_000));
  const at = () => clock.toISOString();

  async function player(name = "Com" + randomUUID().replaceAll("-", "").slice(0, 16)) {
    const id = randomUUID();
    await sql`INSERT INTO accounts (id, email, player_name, password_hash, status)
      VALUES (${id}::uuid, ${id + "@example.invalid"}, ${name}, 'x', 'active')`;
    return { id, name };
  }
  const befriend = (id: string, factionId: string, points: number) =>
    sql`INSERT INTO player_reputations (player_id, faction_id, points)
      VALUES (${id}, ${factionId}, ${points})
      ON CONFLICT (player_id, faction_id) DO UPDATE SET points = excluded.points`;
  const fight = (playerId: string, count: number) =>
    sql`INSERT INTO incident_contributions (incident_id, player_id, side, amount, last_key, last_at)
      SELECT incident.id, ${playerId}, '', 1, 'k', ${at()} FROM (SELECT id FROM world_incidents
        WHERE id LIKE 'help:%' ORDER BY id LIMIT ${count}) incident`;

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
    sql = app.modules.resolve<Sql>("persistence.client");
    social = app.modules.resolve<SocialService>("social.service");
    shipyard = app.modules.resolve<ShipyardService>("ships.shipyard");
    ships = app.modules.resolve<PersonalShipService>("ships.personal");
    factionService = app.modules.resolve<FactionService>("factions.service");
    galaxy = app.modules.resolve<GalaxyWorldService>("world.galaxy");
  });

  afterAll(async () => {
    await app?.close();
    await admin?.unsafe("DROP DATABASE IF EXISTS " + databaseName + " WITH (FORCE)");
    await admin?.end({ timeout: 5 });
  });

  it("shows a title only while the player is a friend of the faction", async () => {
    const [anna, ben] = [await player(), await player()];
    const profile = { avatar: "robot", hideOnline: false, unlisted: false, title: "miners-guild" };
    await befriend(anna.id, "miners-guild", levelFrom("friendly") - 1);
    await expect(social.updateProfile(anna.id, profile)).rejects.toMatchObject({
      code: "TITLE_LOCKED",
    });
    await befriend(anna.id, "miners-guild", levelFrom("friendly"));
    await social.updateProfile(anna.id, profile);
    expect(await social.overview(anna.id)).toMatchObject({
      self: { title: "miners-guild" },
      titles: ["miners-guild"],
    });
    expect(await social.find({ id: anna.id })).toMatchObject({ title: "miners-guild" });
    await social.send({ id: randomUUID(), senderId: anna.id, recipientId: ben.id, text: "Hi" });
    expect((await social.conversation(ben.id, anna.id))[0]!.sender.title).toBe("miners-guild");
    await befriend(anna.id, "miners-guild", 0);
    expect(await social.find({ id: anna.id })).toMatchObject({ title: null });
  });

  it("lists players who have not opted out, page by page", async () => {
    const own = await player("Liste Eins");
    const shy = await player("Liste_Zwei");
    const blocked = await player("Liste Drei");
    const names = async (viewer: string, search: string) =>
      (await social.players(viewer, search, 1)).players.map((entry) => entry.name);
    expect(await names(own.id, "liste")).toEqual(["Liste Drei", "Liste Eins", "Liste_Zwei"]);
    // Wildcards of the database are plain characters here.
    expect(await names(own.id, "liste_")).toEqual(["Liste_Zwei"]);
    expect(await names(own.id, "%")).toEqual([]);
    const profile = { avatar: "robot", hideOnline: false, title: null };
    await social.updateProfile(shy.id, { ...profile, unlisted: true });
    await social.contact(own.id, blocked.id, "block");
    expect(await names(own.id, "liste")).toEqual(["Liste Eins"]);
    expect(await names(blocked.id, "liste")).toEqual(["Liste Drei"]);
    // The exact name still works, for friends who know it.
    expect(await social.find({ name: "liste_zwei" })).toMatchObject({ id: shy.id });
    for (let index = 0; index < socialConfig.playersPerPage; index += 1) {
      await player(`Seite ${String(index).padStart(3, "0")}`);
    }
    await player("Seite 999");
    expect(await social.players(own.id, "seite", 2)).toMatchObject({
      total: socialConfig.playersPerPage + 1,
      pages: 2,
      players: [{ name: "Seite 999" }],
    });
  });

  it("keeps reached achievements and compares players who agree to it", async () => {
    const service = new AchievementService(sql, () => clock);
    const [anna, ben, shy] = [await player(), await player(), await player()];
    await sql`INSERT INTO world_incidents (id, kind, sector_x, sector_y, sector_z, location, status,
        progress, goal, details, started_at)
      SELECT 'help:' || lpad(number::text, 3, '0'), 'raid', 0, 0, 0,
        '{"systemId":"sys_help","name":"Hilf","sector":{"x":0,"y":0,"z":0}}'::jsonb, 'active',
        0, 10, '{}'::jsonb, ${new Date(0).toISOString()} FROM generate_series(1, 20) number`;
    const [, second] = achievementConfig.tiers.help;
    await fight(anna.id, second);
    await fight(ben.id, 1);
    await fight(shy.id, second + 1);
    await social.updateProfile(shy.id, {
      avatar: "robot",
      hideOnline: false,
      unlisted: true,
      title: null,
    });
    const help = async (id: string) =>
      (await service.overview(id)).achievements.find((entry) => entry.id === "help")!;
    await Promise.all([help(anna.id), help(anna.id)]);
    const own = await help(anna.id);
    expect(own.value).toBe(second);
    expect(own.tiers.map((tier) => tier.reachedAt !== null)).toEqual([true, true, false]);
    // One message, although two tiers were reached at once.
    const feed = await galaxy.getNotificationFeed(anna.id, 20, true);
    expect(feed.notifications).toMatchObject([
      { type: "achievement.reached", achievement: "help", tier: 2 },
    ]);

    const board = async (
      id: string,
      period: "week" | "all" = "week",
      scope: "all" | "friends" = "all",
    ) => {
      const { boards } = await service.leaderboards(id, period, scope);
      return boards
        .find((entry) => entry.id === "help")!
        .entries.map((entry) => [entry.rank, entry.player.id, entry.value]);
    };
    expect(await board(ben.id)).toEqual([
      [1, anna.id, second],
      [2, ben.id, 1],
    ]);
    expect(await board(ben.id, "week", "friends")).toEqual([[1, ben.id, 1]]);
    await social.contact(anna.id, ben.id, "request");
    await social.contact(ben.id, anna.id, "accept");
    expect(await board(ben.id, "week", "friends")).toHaveLength(2);
    expect((await service.leaderboards(shy.id, "all", "all")).listed).toBe(false);

    later(achievementConfig.weekDays + 1);
    expect(await board(ben.id)).toEqual([]);
    expect(await board(ben.id, "all")).toHaveLength(2);
    // A tier stays, even if the deed is no longer in the books.
    await sql`DELETE FROM incident_contributions WHERE player_id = ${anna.id}`;
    expect((await help(anna.id)).tiers[1]!.reachedAt).not.toBeNull();
  });

  it("counts sales, but not money from a withdrawn request", async () => {
    const service = new AchievementService(sql);
    const trade = app.modules.resolve<TradeService>("market.trade");
    const { id } = await player();
    await trade.openWallet(id);
    await trade.openWallet((await player()).id);
    const sales = async () =>
      (await service.overview(id)).achievements.find((entry) => entry.id === "sales")!.value;
    const [wallet] = await sql<Array<{ id: string }>>`SELECT id FROM currency_accounts
      WHERE owner_type = 'player' AND owner_id = ${id}`;
    const entry = async (payerType: string, key: string) => {
      const [payer] = await sql<Array<{ id: string }>>`SELECT id FROM currency_accounts
        WHERE owner_type = ${payerType} AND owner_id <> ${id} LIMIT 1`;
      await sql`INSERT INTO money_operations (idempotency_key, fingerprint, action, actor_type,
          actor_id)
        VALUES (${key}, repeat('0', 64), 'transfer', 'system', 'test')`;
      await sql`INSERT INTO money_ledger_entries (operation_key, account_id, currency_code,
          entry_type, amount_minor_units, balance_after_minor_units)
        SELECT ${key}, part.id, currency_code, part.type, 12300, 0
        FROM (VALUES (${payer!.id}::uuid, 'debit'), (${wallet!.id}::uuid, 'credit')) part(id, type)
        JOIN currency_accounts account ON account.id = part.id`;
    };
    await entry("player", "market:" + randomUUID());
    expect(await sales()).toBe(0);
    await entry("treasury", "market:" + randomUUID());
    expect(await sales()).toBe(123);
  });

  it("sells its module only to allies and its paint only to friends", async () => {
    const { id } = await player();
    const shipId = (await ships.get(id)).id;
    await shipyard.overview(id);
    await sql`UPDATE currency_accounts SET balance_minor_units = 1000000
      WHERE owner_type = 'player' AND owner_id = ${id}`;
    const [position] = await sql<Array<{ location: SystemLocation }>>`SELECT location
      FROM ship_positions WHERE ship_id = ${shipId}`;
    const home = await factionService.controller(position!.location);
    const own = shipModules.find((module) => module.factionId === home.id)!;
    const foreign = shipModules.find((module) => module.factionId === home.rivalId)!;
    const buy = (moduleId: string, idempotencyKey = randomUUID()) =>
      shipyard.buyModule({ playerId: id, shipId, moduleId, idempotencyKey });
    await befriend(id, home.id, levelFrom("allied") - 1);
    await befriend(id, home.rivalId, levelFrom("allied"));
    await expect(buy(own.id)).rejects.toMatchObject({ code: "NOT_ALLIED" });
    await expect(buy(foreign.id)).rejects.toMatchObject({ code: "WRONG_FACTION" });
    await befriend(id, home.id, levelFrom("allied"));
    const key = randomUUID();
    await Promise.all([buy(own.id, key), buy(own.id, key)]);
    const yard = await shipyard.overview(id);
    expect(yard.storedModules[shipId]).toEqual([own.id]);
    expect(Number(yard.balanceMinorUnits)).toBe(1_000_000 - own.cost * 100);
    expect(yard.factionModules.find((entry) => entry.moduleId === own.id)).toMatchObject({
      allied: true,
      shipIds: [shipId],
    });
    await shipyard.installModule(id, shipId, own.id);

    const colour = Object.keys(paintColours).find(
      (entry) => paintColours[entry]!.factionId === home.id,
    )!;
    await befriend(id, home.id, 0);
    await expect(ships.paint(id, shipId, { colour, pattern: "plain" })).rejects.toMatchObject({
      code: "PAINT_LOCKED",
    });
    await befriend(id, home.id, levelFrom("friendly"));
    await ships.paint(id, shipId, { colour, pattern: "plain" });
    // What a ship wears may stay after the friendship has ended.
    await befriend(id, home.id, 0);
    await ships.paint(id, shipId, { colour, pattern: "stripe" });
  });

  it("reports wars, names and finds without players who opted out", async () => {
    const news = new NewsService(sql, () => clock);
    const [anna, shy] = [await player(), await player()];
    await social.updateProfile(shy.id, {
      avatar: "robot",
      hideOnline: false,
      unlisted: true,
      title: null,
    });
    const place = { systemId: "sys_news", name: "X-1", sector: { x: 1, y: 2, z: 0 } };
    const name = (systemId: string, founder: string, given: string) =>
      sql`INSERT INTO system_names (system_id, location, founder_id, name, founded_at, named_at)
        VALUES (${systemId}, ${JSON.stringify({ ...place, systemId })}::text::jsonb, ${founder},
          ${given}, ${at()}, ${at()})`;
    await name("sys_news", anna.id, "Nova");
    await name("sys_other", shy.id, "Luna");
    await sql`INSERT INTO world_incidents (id, kind, sector_x, sector_y, sector_z, location, status,
        progress, goal, details, started_at, finished_at)
      VALUES ('war:news', 'war', 1, 2, 0, ${JSON.stringify(place)}::text::jsonb, 'succeeded', 9, 9,
        ${JSON.stringify({ attackerId: "trade-league", defenderId: "miners-guild" })}::text::jsonb,
        ${new Date(clock.getTime() - 86_400_000).toISOString()}, ${at()})`;
    const entries = (await news.latest()).news;
    const war = entries.filter((entry) => entry.id.startsWith("incident:war:news"));
    expect(war).toMatchObject([
      {
        phase: "succeeded",
        systemName: "Nova",
        attackerName: "Handelsliga",
        defenderName: "Bergbaugilde",
      },
      { phase: "started" },
    ]);
    const named = entries.flatMap((entry) => (entry.kind === "named" ? [entry] : []));
    expect(named.map((entry) => [entry.systemName, entry.playerName]).sort()).toEqual([
      ["Luna", null],
      ["Nova", anna.name],
    ]);
    later((await news.latest()).days + 1);
    expect((await news.latest()).news).toEqual([]);
  });
});
