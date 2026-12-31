import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import postgres, { type Sql } from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hashPassword } from "../src/server/accounts/crypto.js";
import { createApplication } from "../src/server/app.js";
import {
  attackChance,
  combatConfig,
  createEncounter,
  encounterWith,
  energyCost,
  energyFactor,
  energyLeft,
  pirateType,
  resolveRound,
  weaponFactor,
  type CombatAction,
  type EncounterState,
} from "../src/server/combat/rules.js";
import { forecastFight, winChance } from "../src/server/combat/forecast.js";
import { CombatService, type EncounterAction } from "../src/server/combat/service.js";
import type { MoneyService } from "../src/server/economy/service.js";
import type { InventoryService } from "../src/server/inventory/service.js";
import type { PlayerStorageService } from "../src/server/inventory/storage.js";
import type { TradeService } from "../src/server/market/trade.js";
import { TravelService } from "../src/server/navigation/travel.js";
import { runMigrations } from "../src/server/persistence/migrate.js";
import {
  buildShip,
  fitModule,
  PersonalShipService,
  type ManagedShip,
  type PlayerStateStore,
} from "../src/server/ships/service.js";
import { failuresOf } from "../src/server/ships/failures.js";
import { repairCost, resaleValue, type ShipyardService } from "../src/server/ships/shipyard.js";
import type { GalaxyWorldService } from "../src/server/world/service.js";

const ship: ManagedShip = {
  id: "ship",
  name: "Test",
  class: "scout",
  hull: 100,
  maxHull: 100,
  shield: 100,
  maxShield: 100,
  fuel: 100,
  maxFuel: 100,
  cargoUsed: 0,
  cargoCapacity: 20,
  status: "operational",
  energy: 100,
  maxEnergy: 100,
  damageZones: [],
  activity: null,
  modules: { drive: null, reactor: null, utility: null, cargo: null, weapon: null, computer: null },
};
const round = (
  own: ManagedShip,
  state: EncounterState,
  action: CombatAction,
  target: "hull" | "weapons" | "drive" = "hull",
  chance = 0.5,
) => resolveRound(own, state, action, target, () => chance);

describe("combat rules", () => {
  const pirates = createEncounter("dangerous");

  it("make attacks likelier with danger, distance and cargo", () => {
    expect(attackChance("secure", 1_000, 1)).toBe(0);
    expect(attackChance("dangerous", 100, 1)).toBeCloseTo(0.25);
    expect(attackChance("dangerous", 200, 1)).toBeGreaterThan(attackChance("dangerous", 100, 1));
    expect(attackChance("dangerous", 100, 1)).toBeGreaterThan(attackChance("dangerous", 100, 0));
    expect(attackChance("dangerous", 100_000, 5)).toBeLessThanOrEqual(1);
  });

  it("use weapons, shields and hull in this order", () => {
    const plain = round(ship, pirates, "attack");
    expect(plain.state.rounds[0]).toMatchObject({ dealt: 8, taken: 22 });
    expect(plain.state.shield).toBe(78);
    expect(plain.ship.hull).toBe(100);
    const armed = round(fitModule(ship, "weapon", "pulse-laser"), pirates, "attack");
    expect(armed.state.rounds[0]!.dealt).toBe(16);
    const bow = round({ ...ship, damageZones: ["bow"] }, pirates, "attack");
    expect(bow.state.rounds[0]!.dealt).toBe(4);
    const open = round(ship, { ...pirates, shield: 2 }, "attack", "hull", 0.2);
    expect(open.state.shield).toBe(0);
    expect(open.ship.hull).toBeLessThan(100);
    expect(open.ship.damageZones).toHaveLength(1);
  });

  it("weaken shields and aim while their side of the ship is damaged", () => {
    const port = round({ ...ship, damageZones: ["port"] }, pirates, "attack");
    expect(port.state.shield).toBe(ship.maxShield / 2 - 22);
    const aimed = (zones: ManagedShip["damageZones"]) =>
      round({ ...ship, damageZones: zones }, pirates, "attack", "weapons", 0.3).state.enemy
        .weaponsDisabled;
    expect(aimed([])).toBe(true);
    expect(aimed(["starboard"])).toBe(false);
    expect(failuresOf({ hull: 34, maxHull: 100, damageZones: ["aft"] })).toEqual([
      "drive",
      "lifeSupport",
    ]);
  });

  it("let aimed hits disable systems and make a retreat certain", () => {
    const weapons = round(ship, pirates, "attack", "weapons", 0.1);
    expect(weapons.state.enemy.weaponsDisabled).toBe(true);
    expect(weapons.state.rounds[0]!.taken).toBeLessThan(12);
    const drive = round(ship, pirates, "attack", "drive", 0.1);
    expect(drive.state.enemy.driveDisabled).toBe(true);
    expect(round(ship, pirates, "retreat", "hull", 0.9).outcome).toBe("waiting");
    expect(round(ship, drive.state, "retreat", "hull", 0.9).outcome).toBe("escaped");
  });

  it("spend energy on volleys and boosts and make reactors worthwhile", () => {
    const volley = round(ship, pirates, "volley", "weapons", 0.1);
    expect(volley.state.rounds[0]!.dealt).toBe(10);
    // A volley cannot aim at a system.
    expect(volley.state.enemy.weaponsDisabled).toBe(false);
    expect(volley.state.energy).toBe(65);
    const boosted = round(ship, pirates, "boost");
    expect(boosted.state).toMatchObject({ energy: 45, start: { shield: 100, hull: 100 } });
    const reactor = fitModule(ship, "reactor", "compact-reactor");
    expect(round(reactor, pirates, "boost").state.energy).toBeGreaterThan(energyCost("boost"));
    expect(energyFactor(reactor)).toBeCloseTo(1.2);
    // Fights from before energy counted allowed one boost.
    expect(energyLeft(ship, { ...pirates, boostUsed: true })).toBe(40);
  });

  it("give every weapon an enemy it suits", () => {
    const { pirates: usual, enemyTypes, weaknessFactor, resistanceFactor } = combatConfig;
    expect(encounterWith("dangerous", "armoured").enemy).toMatchObject({
      name: "Panzerkorvette",
      hull: Math.round(usual.dangerous.hull * enemyTypes.armoured.hull),
    });
    const laser = fitModule(ship, "weapon", "pulse-laser.fine");
    expect(weaponFactor(laser, "swarm")).toBe(weaknessFactor);
    expect(weaponFactor(laser, "armoured")).toBe(resistanceFactor);
    expect(weaponFactor(laser, "raider")).toBe(1);
    expect(weaponFactor(laser, undefined)).toBe(1);
    expect(weaponFactor(ship, "swarm")).toBe(1);
    // A frigate carries two weapons, and their average counts.
    const frigate = fitModule(buildShip("p", [], "frigate", "Fregatte"), "weapon", "pulse-laser");
    const mixed = fitModule(frigate, "weapon2", "ion-cannon");
    expect(weaponFactor(mixed, "swarm")).toBeCloseTo((weaknessFactor + 1) / 2);
    const jammer = encounterWith("dangerous", "jammer");
    const aim = (own: ManagedShip) =>
      round(own, jammer, "attack", "drive", 0.3).state.enemy.driveDisabled;
    expect(aim(ship)).toBe(false);
    expect(aim(fitModule(ship, "weapon", "ion-cannon"))).toBe(true);
    expect(pirateType(0)).toBe("raider");
    expect(new Set([0.1, 0.5, 0.7, 0.9].map(pirateType)).size).toBe(4);
  });

  it("estimate fights and suggest what helps", () => {
    const courier: ManagedShip = { ...ship, class: "courier", hull: 120, maxHull: 120 };
    const estimate = forecastFight(courier, "dangerous", "armoured");
    expect(forecastFight(courier, "dangerous", "armoured")).toEqual(estimate);
    expect(estimate.tip).toMatchObject({ kind: "module", moduleId: "railgun" });
    expect(estimate.tip!.winChance).toBeGreaterThan(estimate.winChance);
    const strong = fitModule(courier, "weapon", "railgun.superior");
    expect(winChance(strong, "dangerous", "armoured")).toBeGreaterThan(estimate.winChance);
    const wreck = { ...strong, hull: 40, damageZones: ["bow" as const] };
    expect(forecastFight(wreck, "dangerous", "raider").tip).toMatchObject({ kind: "repair" });
  });

  it("end with a win or a defeat", () => {
    const weak = { ...pirates, enemy: { ...pirates.enemy, hull: 1 } };
    const won = round(ship, weak, "attack");
    expect(won).toMatchObject({ outcome: "won" });
    expect(won.state.rounds[0]!.taken).toBe(0);
    expect(round({ ...ship, hull: 1 }, { ...pirates, shield: 0 }, "attack").outcome).toBe(
      "defeated",
    );
  });
});

describe("weapon slot", () => {
  it("appears on ships stored before it existed without losing their modules", async () => {
    const modules = { drive: "ion-drive", reactor: null, utility: null, cargo: null };
    const store: PlayerStateStore = {
      get: async () => ({ version: 1, state: { ships: [{ ...ship, modules }], fleets: [] } }),
      save: async (_id, state, version) => ({ state, version: version + 1 }),
    };
    const { ships } = await new PersonalShipService(store).overview("player");
    expect(ships[0]!.modules).toEqual({ ...ship.modules, drive: "ion-drive", weapon: null });
  });
});

const databaseUrl = process.env.DATABASE_URL;
const integration = databaseUrl ? describe : describe.skip;
const password = "Combat-Api-Password-2026!";
const sector = { x: 0, y: 0, z: 0 };

integration("pirate attacks", () => {
  // The account tests require a database without accounts, so this suite uses its own.
  const databaseName = "combat_" + randomUUID().replaceAll("-", "");
  const admin = databaseUrl ? postgres(databaseUrl, { max: 1, onnotice: () => undefined }) : null;
  let app: ReturnType<typeof createApplication>;
  let baseUrl = "";
  let sql: Sql;
  let galaxy: GalaxyWorldService;
  let ships: PersonalShipService;
  let storage: PlayerStorageService;
  let inventory: InventoryService;
  let trade: TradeService;
  let shipyard: ShipyardService;
  let travel: TravelService;
  let combat: CombatService;
  // Journeys of this suite lie in the future of the real clock, so the server's sweep ignores them.
  let clock = new Date(Date.now() + 86_400_000);
  /** Chance used for combat rounds. */
  let luck = 0.5;

  const firstShip = async (playerId: string) => (await ships.overview(playerId)).ships[0]!;
  const trip = async (playerId: string) => (await travel.overview(playerId)).ships[0]!.trip;
  const encounter = async (playerId: string) => (await combat.overview(playerId)).encounters[0]!;
  const hold = async (playerId: string) =>
    (await storage.list(playerId, (await ships.overview(playerId)).ships))[1]!;
  const balance = async (playerId: string) =>
    BigInt((await trade.overview(playerId)).balanceMinorUnits);
  const change = (playerId: string, path: string, value: unknown) =>
    sql`UPDATE player_states SET version = version + 1,
      state = jsonb_set(state, ${path}::text[], ${JSON.stringify(value)}::text::jsonb)
      WHERE player_id = ${playerId}`;
  const act = (
    playerId: string,
    id: string,
    seen: number,
    action: EncounterAction,
    target: "hull" | "weapons" | "drive" = "hull",
  ) => combat.act({ playerId, encounterId: id, round: seen, action, target });

  async function depart(playerId: string) {
    const { id: shipId } = await firstShip(playerId);
    const here = (await travel.overview(playerId)).ships[0]!.location.systemId;
    const systems = galaxy.previewSector(sector).systems.filter((entry) => entry.id !== here);
    for (const target of systems) {
      const preview = await travel.preview(playerId, shipId, sector, target.id);
      if (preview.risk.attackChance === 0 || !preview.options[0]!.affordable) continue;
      await travel.start({
        playerId,
        shipId,
        sector,
        systemId: target.id,
        speedFactor: 1,
        graphRevision: preview.graphRevision,
        idempotencyKey: randomUUID(),
      });
      return target;
    }
    throw new Error("No risky destination in reach");
  }

  /** A player whose ship was just stopped, with ten units of ore aboard. */
  async function attacked() {
    const playerId = randomUUID();
    await trade.overview(playerId);
    await inventory.add(
      (await hold(playerId)).id,
      { type: "player", id: playerId },
      "resource.iron-ore",
      10,
      randomUUID(),
    );
    const target = await depart(playerId);
    const planned = (await trip(playerId))!;
    const start = Date.parse(planned.startedAt);
    const duration = Date.parse(planned.arrivesAt) - start;
    // Sources of chance return zero here, so the attack happens at the earliest moment.
    clock = new Date(start + duration * combatConfig.attackFrom + 1_000);
    const stopped = await encounter(playerId);
    return { playerId, target, duration, id: stopped.id };
  }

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
      random: () => 0.5,
    });
    await app.listen();
    baseUrl = "http://127.0.0.1:" + (app.server.address() as AddressInfo).port;
    sql = app.modules.resolve<Sql>("persistence.client");
    galaxy = app.modules.resolve<GalaxyWorldService>("world.galaxy");
    ships = app.modules.resolve<PersonalShipService>("ships.personal");
    storage = app.modules.resolve<PlayerStorageService>("inventory.storage");
    inventory = app.modules.resolve<InventoryService>("inventory.service");
    trade = app.modules.resolve<TradeService>("market.trade");
    shipyard = app.modules.resolve<ShipyardService>("ships.shipyard");
    travel = new TravelService(
      sql,
      galaxy,
      ships,
      () => clock,
      () => 0,
    );
    combat = new CombatService(
      sql,
      ships,
      storage,
      inventory,
      {
        overview: async (playerId: string) => {
          await travel.settleArrivals(playerId);
          return trade.overview(playerId);
        },
      } as TradeService,
      app.modules.resolve<MoneyService>("money.service"),
      () => luck,
      () => clock,
    );
  });

  afterAll(async () => {
    await app?.close();
    await admin?.unsafe("DROP DATABASE IF EXISTS " + databaseName + " WITH (FORCE)");
    await admin?.end({ timeout: 5 });
  });

  it("stops the ship, waits without limit and continues at the same place", async () => {
    const { playerId, id, duration, target } = await attacked();
    const paused = (await trip(playerId))!;
    expect(paused.status).toBe("paused");
    expect(await encounter(playerId)).toMatchObject({ status: "waiting", round: 0 });
    // Neither time nor a new course gets the ship out of this.
    clock = new Date(clock.getTime() + duration * 10);
    await Promise.all([travel.settleArrivals(), travel.settleArrivals(playerId)]);
    expect((await trip(playerId))!.status).toBe("paused");
    const { id: shipId } = await firstShip(playerId);
    await expect(travel.preview(playerId, shipId, sector, target.id)).rejects.toMatchObject({
      code: "SHIP_UNDER_ATTACK",
    });
    const { notifications } = await galaxy.getNotificationFeed(playerId, 5);
    expect(notifications).toMatchObject([{ type: "encounter.started", shipName: "Pioneer" }]);

    luck = 0;
    await act(playerId, id, 0, "retreat");
    luck = 0.5;
    expect(await encounter(playerId)).toMatchObject({ status: "escaped" });
    const resumed = (await trip(playerId))!;
    const rest = Date.parse(resumed.arrivesAt) - clock.getTime();
    expect(rest / duration).toBeCloseTo(1 - combatConfig.attackFrom, 2);
    clock = new Date(clock.getTime() + rest);
    const arrived = (await travel.overview(playerId)).ships[0]!;
    expect(arrived).toMatchObject({ trip: null, location: { systemId: target.id } });
    expect((await hold(playerId)).stacks).toHaveLength(1);
  });

  it("resolves each round once and gives the loot once", async () => {
    const { playerId, id } = await attacked();
    await Promise.all([act(playerId, id, 0, "attack"), act(playerId, id, 0, "attack")]);
    expect((await encounter(playerId)).rounds).toHaveLength(1);
    await act(playerId, id, 1, "boost");
    await expect(act(playerId, id, 2, "boost")).rejects.toMatchObject({ code: "NO_ENERGY" });
    await expect(act(randomUUID(), id, 2, "attack")).rejects.toMatchObject({
      code: "ENCOUNTER_NOT_FOUND",
    });
    await change(playerId, "{ships,0,modules,weapon}", "pulse-laser");
    await Promise.all([act(playerId, id, 2, "auto"), act(playerId, id, 2, "auto")]);
    const finished = await encounter(playerId);
    expect(finished.status).toBe("won");
    expect(finished.loot.length).toBeGreaterThan(0);
    const { stacks } = await hold(playerId);
    const looted = stacks.filter((stack) => stack.itemId !== "resource.iron-ore");
    expect(looted.reduce((sum, stack) => sum + stack.quantity, 0)).toBe(
      finished.loot.reduce((sum, item) => sum + item.quantity, 0),
    );
    expect((await trip(playerId))!.status).toBe("running");
  });

  it("takes the cargo on surrender, but only if there is some", async () => {
    const { playerId, id } = await attacked();
    await act(playerId, id, 0, "surrender");
    expect((await hold(playerId)).stacks).toEqual([]);
    expect(await firstShip(playerId)).toMatchObject({ hull: 100, status: "operational" });
    expect((await trip(playerId))!.status).toBe("running");

    const other = await attacked();
    await sql`DELETE FROM inventory_stacks
      WHERE container_id = ${(await hold(other.playerId)).id}::uuid`;
    await expect(act(other.playerId, other.id, 0, "surrender")).rejects.toMatchObject({
      code: "NO_CARGO",
    });
    expect(await encounter(other.playerId)).toMatchObject({ status: "waiting", round: 0 });
  });

  it("cannot bribe drones and is rescued by security forces in guarded space", async () => {
    const { playerId, id } = await attacked();
    await sql`UPDATE ship_encounters SET danger = 'guarded', state = jsonb_set(
        jsonb_set(state, '{enemy,kind}', '"drones"'), '{enemy,hull}', '1000')
      WHERE id = ${id}::uuid`;
    await expect(act(playerId, id, 0, "surrender")).rejects.toMatchObject({
      code: "NO_SURRENDER",
    });
    luck = 0.1;
    await act(playerId, id, 0, "attack");
    expect(await encounter(playerId)).toMatchObject({ status: "waiting", round: 1 });
    await act(playerId, id, 1, "attack");
    luck = 0.5;
    expect(await encounter(playerId)).toMatchObject({ status: "rescued", loot: [] });
    expect((await trip(playerId))!.status).toBe("running");
  });

  it("recovers a defeated ship without its cargo, for a fee or for free", async () => {
    const { playerId, id, target } = await attacked();
    const origin = (await travel.overview(playerId)).ships[0]!.location;
    const before = await balance(playerId);
    await change(playerId, "{ships,0,hull}", 1);
    await change(playerId, "{ships,0,maxShield}", 1);
    await change(playerId, "{ships,0,shield}", 1);
    await Promise.all([act(playerId, id, 0, "attack"), act(playerId, id, 0, "attack")]);
    expect(await encounter(playerId)).toMatchObject({
      status: "defeated",
      recoveryCredits: combatConfig.recoveryCredits,
    });
    expect(before - (await balance(playerId))).toBe(BigInt(combatConfig.recoveryCredits * 100));
    expect(await firstShip(playerId)).toMatchObject({ hull: 50, status: "damaged" });
    expect((await hold(playerId)).stacks).toEqual([]);
    // Half of the cargo drifts near the destination.
    expect(
      await sql`SELECT owner_type, system_id, goods FROM lost_cargo WHERE owner_id = ${playerId}`,
    ).toEqual([
      {
        owner_type: "player",
        system_id: target.id,
        goods: [{ itemId: "resource.iron-ore", quantity: 5 }],
      },
    ]);
    expect((await travel.overview(playerId)).ships[0]).toMatchObject({
      trip: null,
      location: origin,
    });

    const poor = await attacked();
    await sql`UPDATE currency_accounts SET balance_minor_units = 0
      WHERE owner_type = 'player' AND owner_id = ${poor.playerId}`;
    await change(poor.playerId, "{ships,0,hull}", 1);
    await change(poor.playerId, "{ships,0,maxShield}", 1);
    await change(poor.playerId, "{ships,0,shield}", 1);
    await act(poor.playerId, poor.id, 0, "attack");
    expect(await encounter(poor.playerId)).toMatchObject({
      status: "defeated",
      recoveryCredits: 0,
    });
    expect(await balance(poor.playerId)).toBe(0n);
  });

  it("repairs once per key at a station and lowers the resale value until then", async () => {
    const playerId = randomUUID();
    const { id: shipId } = await firstShip(playerId);
    const before = await balance(playerId);
    const full = resaleValue(await firstShip(playerId));
    await change(playerId, "{ships,0,hull}", 60);
    await change(playerId, "{ships,0,damageZones}", ["aft"]);
    const damaged = await firstShip(playerId);
    const cost = repairCost(damaged);
    expect(cost).toBeGreaterThan(0);
    expect(resaleValue(damaged)).toBe(full - cost);
    const repair = { playerId, shipId, idempotencyKey: randomUUID() };
    await Promise.all([shipyard.repair(repair), shipyard.repair(repair)]);
    expect(await firstShip(playerId)).toMatchObject({
      hull: 100,
      damageZones: [],
      status: "operational",
    });
    expect(before - (await balance(playerId))).toBe(BigInt(cost * 100));
  });

  it("serves attacks over HTTP", async () => {
    const { playerId, id } = await attacked();
    const email = "combat-" + playerId + "@example.invalid";
    await sql`INSERT INTO accounts
      (id, email, player_name, password_hash, status, email_verified_at)
      VALUES (${playerId}::uuid, ${email}, ${"Cmb" + playerId.slice(0, 12)},
        ${await hashPassword(password)}, 'active', now())`;
    await sql`INSERT INTO account_roles (account_id, role) VALUES (${playerId}::uuid, 'player')`;
    const login = await fetch(baseUrl + "/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    const headers = {
      "content-type": "application/json",
      cookie: login.headers.get("set-cookie")!.split(";")[0]!,
      "x-csrf-token": ((await login.json()) as { csrfToken: string }).csrfToken,
    };
    expect((await fetch(baseUrl + "/api/encounters")).status).toBe(401);
    const send = (body: object, sent: Record<string, string> = headers) =>
      fetch(baseUrl + "/api/encounters/action", {
        method: "POST",
        headers: sent,
        body: JSON.stringify(body),
      });
    const { id: shipId } = await firstShip(playerId);
    const forecast = (query: string) =>
      fetch(`${baseUrl}/api/encounters/forecast?${query}`, { headers });
    const outlook = await forecast("shipId=" + shipId);
    expect(((await outlook.json()) as { fights: object[] }).fights).toHaveLength(9);
    expect((await forecast("shipId=x")).status).toBe(404);
    const body = { encounterId: id, round: 0, action: "attack" };
    const withoutCsrf = { "content-type": headers["content-type"], cookie: headers.cookie };
    expect((await send(body, withoutCsrf)).status).toBe(403);
    expect((await send({ ...body, action: "explode" })).status).toBe(400);
    expect((await send({ ...body, round: -1 })).status).toBe(400);
    const response = await send(body);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ encounters: [{ id, round: 1 }] });
  });
});
