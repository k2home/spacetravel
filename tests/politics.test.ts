import { createHash, randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import postgres, { type Sql } from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApplication } from "../src/server/app.js";
import { combatConfig } from "../src/server/combat/rules.js";
import { CombatService } from "../src/server/combat/service.js";
import { qualityConfig } from "../src/server/crafting/blueprints.js";
import { RegionService } from "../src/server/economy/regions.js";
import type { MoneyService } from "../src/server/economy/service.js";
import { factions, serviceFactor } from "../src/server/factions/factions.js";
import { incidentConfig, IncidentService, systemsOf } from "../src/server/factions/incidents.js";
import {
  advancePolitics,
  incident,
  initialPolitics,
  initialRelations,
  nextFleetState,
  politicsConfig,
  relationKey,
  type Fleet,
  type World,
} from "../src/server/factions/politics.js";
import type { FactionService } from "../src/server/factions/service.js";
import type { InventoryService } from "../src/server/inventory/service.js";
import type { PlayerStorageService } from "../src/server/inventory/storage.js";
import type { TradeService } from "../src/server/market/trade.js";
import type { MissionService } from "../src/server/missions/service.js";
import { TravelService, type SystemLocation } from "../src/server/navigation/travel.js";
import { runMigrations } from "../src/server/persistence/migrate.js";
import type { PersonalShipService } from "../src/server/ships/service.js";
import type { ShipyardService } from "../src/server/ships/shipyard.js";
import type { SectorCoordinates } from "../src/server/world/generator.js";
import { GalaxyWorldService } from "../src/server/world/service.js";

const seed = "faction-politics-test-seed";
const known = new Map<number, ReturnType<typeof systemsOf>>();
const places = (sector: SectorCoordinates) => {
  const found =
    known.get(sector.x) ?? systemsOf(new GalaxyWorldService(null as unknown as Sql, seed), sector);
  known.set(sector.x, found);
  return found;
};
const start = (): World => ({
  relations: initialRelations(),
  sectors: [0, 1, 2, 3].map((x) => initialPolitics(seed, { x, y: 0, z: 0 })),
  incidents: [],
});

describe("faction politics", () => {
  it("repeat exactly, no matter how the hours are divided", () => {
    const whole = advancePolitics(seed, start(), [], places, 0, 500);
    const half = advancePolitics(seed, start(), [], places, 0, 217);
    expect(advancePolitics(seed, half, [], places, 217, 500)).toEqual(whole);
    expect(advancePolitics("another-politics-seed", start(), [], places, 0, 500)).not.toEqual(
      whole,
    );
  });

  it("bring wars, conquests, raids and anomalies, but stay within limits", () => {
    const world = advancePolitics(seed, start(), [], places, 0, 24 * 180);
    const kinds = new Set(world.incidents.map((entry) => `${entry.kind}:${entry.status}`));
    for (const kind of ["war:succeeded", "war:failed", "raid:succeeded", "raid:failed"]) {
      expect(kinds).toContain(kind);
    }
    expect(kinds).toContain("anomaly:failed");
    for (const value of Object.values(world.relations)) {
      expect(Math.abs(value)).toBeLessThanOrEqual(100);
    }
    for (const { sector, owners, fleets } of world.sectors) {
      expect(owners).toHaveLength(3);
      expect(owners.every((id) => factions.some((faction) => faction.id === id))).toBe(true);
      expect(fleets.every(({ strength }) => strength >= 0 && strength <= 100)).toBe(true);
      for (const kind of ["war", "raid", "anomaly"]) {
        const active = world.incidents.filter(
          (entry) =>
            entry.kind === kind &&
            entry.status === "active" &&
            entry.location.sector.x === sector.x,
        );
        expect(active.length).toBeLessThanOrEqual(1);
      }
    }
  });

  it("move fleets through clear states", () => {
    const fleet = (state: Fleet["state"], strength: number): Fleet => ({
      factionId: "trade-league",
      state,
      strength,
    });
    const calm = { war: false, raid: false };
    expect(nextFleetState(fleet("patrol", 90), calm)).toBe("patrol");
    expect(nextFleetState(fleet("patrol", 90), { war: true, raid: true })).toBe("battle");
    expect(nextFleetState(fleet("patrol", 90), { war: false, raid: true })).toBe("hunt");
    expect(nextFleetState(fleet("battle", 20), { war: true, raid: false })).toBe("repair");
    expect(nextFleetState(fleet("repair", 60), { war: true, raid: false })).toBe("repair");
    expect(nextFleetState(fleet("repair", 80), { war: true, raid: false })).toBe("battle");
    expect(nextFleetState(fleet("battle", 50), calm)).toBe("patrol");
    const pirates = { factionId: null, state: "hiding", strength: 50 } as const;
    expect(nextFleetState(pirates, { war: false, raid: true })).toBe("raiding");
    expect(nextFleetState({ ...pirates, state: "raiding" }, calm)).toBe("hiding");
  });

  it("follow what players do", () => {
    const world = start();
    const [sector] = world.sectors;
    const [attackerId, defenderId] = sector!.owners as [string, string];
    const war = {
      ...incident("war", "0,0,0", places(sector!.sector)[0]!.location, 100, {}, 0, null),
      details: { attackerId, defenderId, territory: 1, advantage: 0 },
    };
    const run = (factionId: string, progress = 0) =>
      advancePolitics(
        seed,
        { ...world, sectors: [sector!], incidents: [{ ...war, progress }] },
        [{ sector: sector!.sector, factionId, points: 20 }],
        places,
        0,
        1,
      );
    expect(run(attackerId).incidents[0]!.progress).toBeGreaterThan(
      run(defenderId).incidents[0]!.progress,
    );
    // Deliveries decided the war: the territory changes hands and peace follows.
    const conquered = run(defenderId, 100);
    expect(conquered.incidents[0]!.status).toBe("succeeded");
    expect(conquered.sectors[0]!.owners[1]).toBe(attackerId);
    expect(conquered.relations[relationKey(attackerId, defenderId)]).toBe(
      politicsConfig.relations.afterWar,
    );
    const defended = run(attackerId, -100);
    expect(defended.incidents[0]!.status).toBe("failed");
    expect(defended.sectors[0]!.owners).toEqual(sector!.owners);
  });
});

const databaseUrl = process.env.DATABASE_URL;
const integration = databaseUrl ? describe : describe.skip;

integration("shared events", () => {
  const databaseName = "politics_" + randomUUID().replaceAll("-", "");
  const admin = databaseUrl ? postgres(databaseUrl, { max: 1, onnotice: () => undefined }) : null;
  const hour = politicsConfig.tickMs;
  let app: ReturnType<typeof createApplication>;
  let sql: Sql;
  let galaxy: GalaxyWorldService;
  let ships: PersonalShipService;
  let storage: PlayerStorageService;
  let inventory: InventoryService;
  let trade: TradeService;
  let missions: MissionService;
  let factionService: FactionService;
  let clock = new Date();

  const incidents = (now = () => clock) =>
    new IncidentService(
      sql,
      galaxy,
      ships,
      app.modules.resolve<TravelService>("navigation.travel"),
      storage,
      inventory,
      trade,
      factionService,
      new RegionService(sql, seed, now),
      now,
    );

  async function createPlayer() {
    const playerId = randomUUID();
    const shipId = (await ships.get(playerId)).id;
    const travel = app.modules.resolve<TravelService>("navigation.travel");
    const home: SystemLocation = (await travel.overview(playerId)).ships[0]!.location;
    await trade.overview(playerId);
    return { playerId, shipId, home };
  }
  type Player = Awaited<ReturnType<typeof createPlayer>>;
  const hold = async (playerId: string) =>
    (await storage.list(playerId, (await ships.overview(playerId)).ships)).find(
      (entry) => entry.ownerType === "ship",
    )!;
  const load = async (playerId: string, itemId: string, quantity: number) =>
    inventory.add(
      (await hold(playerId)).id,
      { type: "player", id: playerId },
      itemId,
      quantity,
      randomUUID(),
    );
  const carried = async (playerId: string, itemId: string) =>
    (await hold(playerId)).stacks
      .filter((stack) => stack.itemId === itemId)
      .reduce((sum, stack) => sum + stack.quantity, 0);
  const balance = async (playerId: string) =>
    Number((await trade.overview(playerId)).balanceMinorUnits);

  /** Replaces all events by one at the player's place. */
  async function event(player: Player, kind: string, goal: number, details: object, progress = 0) {
    await sql`DELETE FROM world_incidents`;
    const id = `${kind}:test:${randomUUID()}`;
    const { x, y, z } = player.home.sector;
    await sql`INSERT INTO world_incidents (id, kind, sector_x, sector_y, sector_z, location, goal,
        progress, details, started_at, ends_at)
      VALUES (${id}, ${kind}, ${x}, ${y}, ${z}, ${JSON.stringify(player.home)}::text::jsonb,
        ${goal}, ${progress}, ${JSON.stringify(details)}::text::jsonb, ${clock.toISOString()},
        ${kind === "war" ? null : new Date(clock.getTime() + 90 * hour).toISOString()})`;
    return id;
  }
  const contribute = (
    { playerId, shipId }: Player,
    incidentId: string,
    change: { quantity?: number; side?: string; idempotencyKey?: string } = {},
  ) =>
    incidents().contribute({
      playerId,
      shipId,
      incidentId,
      quantity: 1,
      side: "",
      idempotencyKey: randomUUID(),
      ...change,
    });
  const stateOf = async (id: string) =>
    (
      await sql<Array<{ status: string; progress: number }>>`SELECT status, progress
        FROM world_incidents WHERE id = ${id}`
    )[0]!;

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
      galaxySeed: seed,
      databaseUrl: url.href,
    });
    await app.listen();
    sql = app.modules.resolve<Sql>("persistence.client");
    galaxy = app.modules.resolve<GalaxyWorldService>("world.galaxy");
    ships = app.modules.resolve<PersonalShipService>("ships.personal");
    storage = app.modules.resolve<PlayerStorageService>("inventory.storage");
    inventory = app.modules.resolve<InventoryService>("inventory.service");
    trade = app.modules.resolve<TradeService>("market.trade");
    missions = app.modules.resolve<MissionService>("missions.service");
    factionService = app.modules.resolve<FactionService>("factions.service");
  });

  afterAll(async () => {
    await app?.close();
    await admin?.unsafe("DROP DATABASE IF EXISTS " + databaseName + " WITH (FORCE)");
    await admin?.end({ timeout: 5 });
  });

  it("needs a session", async () => {
    const { port } = app.server.address() as AddressInfo;
    const url = `http://127.0.0.1:${port}/api/incidents`;
    expect((await fetch(url)).status).toBe(401);
    expect((await fetch(url + "/contribute", { method: "POST" })).status).toBe(401);
  });

  it("ends a crisis with donated goods, pays once and shares the bonus", async () => {
    const [first, second] = [await createPlayer(), await createPlayer()];
    const { sector } = first.home;
    const itemId = incidentConfig.aidItems.water;
    const tick = Math.floor(clock.getTime() / hour);
    await sql`UPDATE market_regions SET crises = ${JSON.stringify([
      { kind: "water", startedTick: tick, endsTick: tick + 50 },
    ])}::text::jsonb WHERE sector_x = ${sector.x} AND sector_y = ${sector.y}
      AND sector_z = ${sector.z}`;
    await incidents().settle();
    const listed = (await incidents().overview(first.playerId)).incidents.find(
      (entry) => entry.crisis === "water",
    )!;
    expect(listed).toMatchObject({ kind: "aid", itemId, progress: 0 });
    // The ships fly to the place of need.
    for (const { shipId } of [first, second]) {
      await sql`UPDATE ship_positions SET location = ${JSON.stringify(listed.location)}::text::jsonb
        WHERE ship_id = ${shipId}`;
    }
    await load(first.playerId, itemId, 20);
    await load(second.playerId, itemId, listed.goal);
    const before = await balance(first.playerId);
    const request = { quantity: 20, idempotencyKey: randomUUID() };
    await Promise.all([
      contribute(first, listed.id, request),
      contribute(first, listed.id, request),
    ]);
    expect(await carried(first.playerId, itemId)).toBe(0);
    const paid = (await balance(first.playerId)) - before;
    expect(paid).toBe(20 * 120 * incidentConfig.deliveryFactor);
    // More than needed stays aboard.
    await contribute(second, listed.id, { quantity: listed.goal });
    expect(await carried(second.playerId, itemId)).toBe(20);
    expect(await stateOf(listed.id)).toMatchObject({ status: "succeeded", progress: listed.goal });
    const [region] = await sql<Array<{ crises: unknown[] }>>`SELECT crises FROM market_regions
      WHERE sector_x = ${sector.x} AND sector_y = ${sector.y} AND sector_z = ${sector.z}`;
    expect(region!.crises).toEqual([]);
    await expect(contribute(first, listed.id)).rejects.toMatchObject({ code: "INCIDENT_FINISHED" });

    await Promise.all([incidents().settle(), incidents().settle()]);
    const bonus = Math.round((incidentConfig.bonusCredits.aid * 100 * 20) / listed.goal);
    expect((await balance(first.playerId)) - before).toBe(paid + bonus);
    const { notifications } = await galaxy.getNotificationFeed(first.playerId, 5);
    expect(notifications).toMatchObject([
      { type: "incident.finished", kind: "aid", won: true, bonusMinorUnits: String(bonus) },
    ]);
  });

  it("lets players decide a war and moves the border", async () => {
    const player = await createPlayer();
    const { owners } = (
      await sql<Array<{ owners: string[] }>>`SELECT owners FROM sector_politics
        WHERE sector_x = ${player.home.sector.x} AND sector_y = ${player.home.sector.y}
          AND sector_z = ${player.home.sector.z}`
    )[0]!;
    const before = await factionService.controller(player.home);
    const territory = owners.indexOf(before.id);
    const attackerId = owners.find((id) => id !== before.id)!;
    const { itemId } = politicsConfig.war;
    const details = { attackerId, defenderId: before.id, territory, advantage: 0, itemId };
    const id = await event(player, "war", 100, details, 95);
    await load(player.playerId, itemId, 5);
    await expect(contribute(player, id, { side: "somebody" })).rejects.toMatchObject({
      code: "VALIDATION_FAILED",
    });
    await contribute(player, id, { side: attackerId, quantity: 5 });
    expect((await stateOf(id)).progress).toBe(100);
    clock = new Date(clock.getTime() + hour);
    await incidents().settle();
    expect(await stateOf(id)).toMatchObject({ status: "succeeded" });
    expect((await factionService.controller(player.home)).id).toBe(attackerId);
    const overview = await factionService.overview(player.playerId);
    const system = overview.factions
      .find((entry) => entry.id === attackerId)!
      .systems.find((entry) => entry.id === player.home.systemId);
    expect(system).toMatchObject({ conquered: true });
    const reputation = await factionService.reputations(player.playerId);
    expect(reputation.get(attackerId)).toBeGreaterThanOrEqual(incidentConfig.bonusReputation);
  });

  it("limits research and refuses distant or wrong help", async () => {
    const player = await createPlayer();
    const id = await event(player, "anomaly", 3, {});
    await contribute(player, id);
    await expect(contribute(player, id)).rejects.toMatchObject({ code: "INCIDENT_COOLDOWN" });
    clock = new Date(clock.getTime() + incidentConfig.researchHours * hour);
    await contribute(player, id);
    expect(await stateOf(id)).toMatchObject({ progress: 2, status: "active" });
    await sql`UPDATE ship_positions SET location = jsonb_set(location, '{systemId}', '"away"')
      WHERE ship_id = ${player.shipId}`;
    clock = new Date(clock.getTime() + incidentConfig.researchHours * hour);
    await expect(contribute(player, id)).rejects.toMatchObject({ code: "NOT_AT_DESTINATION" });
    const raid = await event(player, "raid", 100, {});
    await expect(contribute(player, raid)).rejects.toMatchObject({ code: "INCIDENT_NEEDS_FIGHT" });
  });

  it("leads dangerous missions into a certain fight, which also weakens a raid", async () => {
    const player = await createPlayer();
    const { playerId, shipId, home } = player;
    const raid = await event(player, "raid", 100, {});
    const view = await missions.overview(playerId);
    const offer = view.stations[0]!.offers.find((entry) => entry.event)!;
    expect(offer).toMatchObject({ type: "hunt" });
    expect(view.network.length).toBeGreaterThan(0);
    // Offers of other stations can be accepted from afar.
    const distant = view.network.find((entry) => entry.origin.systemId !== home.systemId)!;
    await missions.accept(playerId, distant.key, shipId);
    await missions.accept(playerId, offer.key, shipId);
    const mission = (await missions.overview(playerId)).missions.find(
      (entry) => entry.target.systemId === offer.target.systemId && entry.type === "hunt",
    )!;
    expect(mission.ready).toBe(false);

    let now = new Date(Date.now() + 86_400_000);
    const travel = new TravelService(
      sql,
      galaxy,
      ships,
      () => now,
      () => 0.5,
    );
    const combat = new CombatService(
      sql,
      ships,
      storage,
      inventory,
      {
        overview: async (id: string) => {
          await travel.settleArrivals(id);
          return trade.overview(id);
        },
      } as TradeService,
      app.modules.resolve<MoneyService>("money.service"),
      () => 0.5,
      () => now,
    );
    await sql`UPDATE player_states SET state = jsonb_set(jsonb_set(jsonb_set(state,
        '{ships,0,fuel}', '100000'), '{ships,0,maxFuel}', '100000'),
        '{ships,0,modules,weapon}', '"pulse-laser"') WHERE player_id = ${playerId}`;
    const target = offer.target;
    const preview = await travel.preview(playerId, shipId, target.sector, target.systemId);
    expect(preview.risk).toMatchObject({ mission: true, unrest: true, attackChance: 1 });
    await travel.start({
      playerId,
      shipId,
      sector: target.sector,
      systemId: target.systemId,
      graphRevision: preview.graphRevision,
      idempotencyKey: randomUUID(),
      speedFactor: 1,
    });
    const trip = (await travel.overview(playerId)).ships[0]!.trip!;
    now = new Date(
      now.getTime() +
        (Date.parse(trip.arrivesAt) - now.getTime()) *
          ((combatConfig.attackFrom + combatConfig.attackTo) / 2) +
        1_000,
    );
    const [encounter] = (await combat.overview(playerId)).encounters;
    expect(encounter).toMatchObject({ status: "waiting", danger: "dangerous" });
    await combat.act({
      playerId,
      encounterId: encounter!.id,
      round: 0,
      action: "auto",
      target: "hull",
    });
    expect((await combat.overview(playerId)).encounters[0]).toMatchObject({ status: "won" });
    expect(await stateOf(raid)).toMatchObject({ progress: politicsConfig.raid.perVictory });
    // The certain fight is over, so the next journey is normal again.
    now = new Date(Date.parse((await travel.overview(playerId)).ships[0]!.trip!.arrivesAt) + 1_000);
    await travel.overview(playerId);
    // Whether a mission brings a blueprint follows from its id alone.
    const roll = (id: string) =>
      createHash("sha256")
        .update("spacetravel/loot/v1/" + id)
        .digest()
        .readUInt32BE() /
      2 ** 32;
    let lucky = randomUUID();
    while (roll(lucky) >= qualityConfig.missionChance) lucky = randomUUID();
    await sql`UPDATE ship_encounters
      SET state = jsonb_set(state, '{missionId}', to_jsonb(${lucky}::text))
      WHERE state->>'missionId' = ${mission.id}`;
    await sql`UPDATE missions SET id = ${lucky}::uuid WHERE id = ${mission.id}::uuid`;
    await Promise.allSettled([1, 2].map(() => missions.complete(playerId, lucky)));
    expect(
      (await missions.overview(playerId)).missions.find((entry) => entry.id === lucky),
    ).toMatchObject({ status: "completed" });
    const found = (await storage.list(playerId, (await ships.overview(playerId)).ships))
      .flatMap((container) => container.stacks)
      .filter((stack) => stack.itemId.startsWith("blueprint."));
    expect(found).toMatchObject([{ quantity: 1 }]);
    const [impulse] = await sql`SELECT 1 FROM politics_impulses WHERE points > 0`;
    expect(impulse).toBeDefined();
  });

  it("repairs ships of friends at a lower price", async () => {
    const { playerId, shipId, home } = await createPlayer();
    await sql`UPDATE player_states SET state = jsonb_set(state, '{ships,0,hull}', '50')
      WHERE player_id = ${playerId}`;
    const shipyard = app.modules.resolve<ShipyardService>("ships.shipyard");
    const cost = async () => (await shipyard.overview(playerId)).repairCosts[shipId]!;
    const usual = await cost();
    const { id } = await factionService.controller(home);
    await sql`INSERT INTO player_reputations (player_id, faction_id, points)
      VALUES (${playerId}, ${id}, 500)`;
    expect(await cost()).toBe(Math.ceil(usual * serviceFactor(500)));
    const before = await balance(playerId);
    await shipyard.repair({ playerId, shipId, idempotencyKey: randomUUID() });
    expect(before - (await balance(playerId))).toBe(Math.ceil(usual * serviceFactor(500)) * 100);
  });

  it("goes on while nobody is online, once per hour even in several processes", async () => {
    await createPlayer();
    const read = async () => ({
      clock: Number(
        (await sql<Array<{ tick: string }>>`SELECT last_tick::text AS tick FROM politics_clock`)[0]!
          .tick,
      ),
      sectors: await sql`SELECT owners, fleets FROM sector_politics
        ORDER BY sector_x, sector_y, sector_z`,
    });
    const before = await read();
    const later = () => new Date((before.clock + 60) * hour + 5);
    await Promise.all([incidents(later).settle(), incidents(later).settle()]);
    const after = await read();
    expect(after.clock).toBe(before.clock + 60);
    expect(after.sectors).not.toEqual(before.sectors);
    await incidents(later).settle();
    expect(await read()).toEqual(after);
  });
});
