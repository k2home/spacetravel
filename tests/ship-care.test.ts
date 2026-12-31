import { randomUUID } from "node:crypto";
import postgres, { type Sql } from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { hashPassword } from "../src/server/accounts/crypto.js";
import { createApplication } from "../src/server/app.js";
import { CombatService } from "../src/server/combat/service.js";
import { CrewService } from "../src/server/crews/service.js";
import { CrewShipService } from "../src/server/crews/ships.js";
import type { MoneyService } from "../src/server/economy/service.js";
import type { InventoryService } from "../src/server/inventory/service.js";
import type { PlayerStorageService } from "../src/server/inventory/storage.js";
import type { TradeService } from "../src/server/market/trade.js";
import { travelConfig, TravelService } from "../src/server/navigation/travel.js";
import { runMigrations } from "../src/server/persistence/migrate.js";
import { travelCost, upkeepConfig, wearFactor } from "../src/server/ships/costs.js";
import { LostShipService, rebuildCost } from "../src/server/ships/losses.js";
import { lossChance, lossConfig } from "../src/server/ships/lossRules.js";
import { type ManagedShip, type PersonalShipService } from "../src/server/ships/service.js";
import { supplyConfig, SupplyService } from "../src/server/ships/supplies.js";
import { UpkeepService } from "../src/server/ships/upkeep.js";
import { repairCost, type ShipyardService } from "../src/server/ships/shipyard.js";
import type { GalaxyWorldService } from "../src/server/world/service.js";

const databaseUrl = process.env.DATABASE_URL;
const hour = 3_600_000;

describe.skipIf(!databaseUrl)("ship care", () => {
  const admin = databaseUrl ? postgres(databaseUrl, { max: 1 }) : null;
  const databaseName = "shipcare_" + randomUUID().replaceAll("-", "");
  const password = "Crew-Ships-Password-Test-1!";
  let passwordHash: string;
  let app: ReturnType<typeof createApplication>;
  let sql: Sql;
  let galaxy: GalaxyWorldService;
  let ships: PersonalShipService;
  let shipyard: ShipyardService;
  let storage: PlayerStorageService;
  let crews: CrewService;
  let fleet: CrewShipService;
  let travel: TravelService;
  let upkeep: UpkeepService;
  let supplies: SupplyService;
  let lost: LostShipService;
  let combat: CombatService;
  let clock: Date;
  let luck: number;

  const cents = (credits: number) => BigInt(credits) * 100n;
  async function player() {
    const id = randomUUID();
    await sql`INSERT INTO accounts (id, email, player_name, password_hash, status, email_verified_at)
      VALUES (${id}::uuid, ${id + "@example.invalid"}, ${"P" + id.slice(0, 12)}, ${passwordHash},
        'active', now())`;
    await sql`INSERT INTO account_roles (account_id, role) VALUES (${id}::uuid, 'player')`;
    await shipyard.overview(id);
    return id;
  }
  async function crewWith(size: number, credits = 50_000) {
    const leader = await player();
    await crews.found(leader, { name: "Fleet " + randomUUID().slice(0, 8), emblem: "star" });
    const { id, name } = (await crews.overview(leader)).crew!;
    await sql`UPDATE currency_accounts SET balance_minor_units = ${cents(credits).toString()}
      WHERE owner_type = 'crew' AND owner_id = ${id}`;
    const members: string[] = [];
    for (let index = 0; index < size; index += 1) {
      const member = await player();
      await crews.apply(member, id);
      await crews.invite(leader, member);
      members.push(member);
    }
    return { id, name, leader, members };
  }
  const allow = async (crewId: string, rights: string[]) =>
    sql`UPDATE crew_positions SET rights = ${rights}::text[]
      WHERE crew_id = ${crewId}::uuid AND kind = 'rank'`;
  const treasury = async (crewId: string) => {
    const [row] = await sql<Array<{ balance: string }>>`SELECT balance_minor_units::text AS balance
      FROM currency_accounts WHERE owner_type = 'crew' AND owner_id = ${crewId}`;
    return BigInt(row!.balance);
  };
  const own = async (playerId: string) => (await ships.overview(playerId)).ships;
  async function buy(buyer: string, name = "Gemeinsam", shipClass: "scout" | "frigate" = "scout") {
    const [first] = await own(buyer);
    await fleet.buy(buyer, {
      deliveryShipId: first!.id,
      shipClass,
      name,
      idempotencyKey: randomUUID(),
    });
    return (await fleet.overview(buyer)).ships.find((ship) => ship.name === name)!.id;
  }
  async function depart(pilot: string, shipId: string) {
    const { ships: views } = await travel.overview(pilot);
    const { location } = views.find((ship) => ship.shipId === shipId)!;
    const target = galaxy
      .previewSector(location.sector)
      .systems.find((system) => system.id !== location.systemId)!;
    const preview = await travel.preview(pilot, shipId, location.sector, target.id);
    await travel.start({
      playerId: pilot,
      shipId,
      sector: location.sector,
      systemId: target.id,
      speedFactor: travelConfig.speedFactors[0],
      graphRevision: preview.graphRevision,
      idempotencyKey: randomUUID(),
    });
    return target.id;
  }
  async function load(shipId: string, itemId: string, quantity: number) {
    await sql`INSERT INTO inventory_stacks
      (id, container_id, item_id, definition_version, quantity, attributes)
      SELECT gen_random_uuid(), container.id, item.item_id, item.version, ${quantity}, '{}'
      FROM inventory_containers container, item_definitions item
      WHERE container.owner_type = 'ship' AND container.owner_id = ${shipId}
        AND item.item_id = ${itemId} AND item.active`;
  }

  const wallet = async (playerId: string) => {
    const [row] = await sql<Array<{ balance: string }>>`SELECT balance_minor_units::text AS balance
      FROM currency_accounts WHERE owner_type = 'player' AND owner_id = ${playerId}`;
    return BigInt(row!.balance);
  };
  const setWallet = (playerId: string, credits: number) =>
    sql`UPDATE currency_accounts SET balance_minor_units = ${cents(credits).toString()}
      WHERE owner_type = 'player' AND owner_id = ${playerId}`;
  const alter = async (playerId: string, shipId: string, changes: Partial<ManagedShip>) => {
    const list = (await own(playerId)).map((ship) =>
      ship.id === shipId ? { ...ship, ...changes } : ship,
    );
    await sql`UPDATE player_states SET version = version + 1,
      state = jsonb_set(state, '{ships}', ${JSON.stringify(list)}::text::jsonb)
      WHERE player_id = ${playerId}::uuid`;
  };
  const stock = async (playerId: string) =>
    (await storage.list(playerId, await own(playerId))).flatMap((container) =>
      container.stacks.map((stack) => [container.ownerType, stack.itemId, stack.quantity]),
    );
  async function arrive(pilot: string, shipId: string) {
    const { ships: views } = await travel.overview(pilot);
    clock = new Date(Date.parse(views.find((ship) => ship.shipId === shipId)!.trip!.arrivesAt));
    await travel.overview(pilot);
  }
  /** Pirates stop a very weak ship in a dangerous area and defeat it. */
  async function defeat(pilot: string, shipId: string, changes: Partial<ManagedShip> = {}) {
    await storage.list(pilot, await own(pilot));
    await depart(pilot, shipId);
    await alter(pilot, shipId, { hull: 1, shield: 1, maxShield: 1, ...changes });
    const encounterId = randomUUID();
    const state = {
      enemy: {
        name: "Test",
        hull: 100,
        maxHull: 100,
        attack: 50,
        weaponsDisabled: false,
        driveDisabled: false,
      },
      shield: 0,
      boostUsed: false,
      rounds: [],
      loot: [],
      recoveryCredits: 0,
    };
    await sql`WITH trip AS (UPDATE ship_trips SET status = 'paused', paused_at = started_at
        WHERE ship_id = ${shipId} AND status = 'running' RETURNING id, player_id, started_at)
      INSERT INTO ship_encounters (id, trip_id, player_id, ship_id, danger, status, round, state,
        starts_at)
      SELECT ${encounterId}::uuid, id, player_id, ${shipId}, 'dangerous', 'waiting', 0,
        ${JSON.stringify(state)}::text::jsonb, started_at FROM trip`;
    luck = 0;
    const input = {
      playerId: pilot,
      encounterId,
      round: 0,
      action: "attack" as const,
      target: "hull" as const,
    };
    await Promise.all([combat.act(input), combat.act(input)]);
    luck = 1;
    return encounterId;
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
    sql = app.modules.resolve<Sql>("persistence.client");
    galaxy = app.modules.resolve<GalaxyWorldService>("world.galaxy");
    ships = app.modules.resolve<PersonalShipService>("ships.personal");
    shipyard = app.modules.resolve<ShipyardService>("ships.shipyard");
    storage = app.modules.resolve<PlayerStorageService>("inventory.storage");
    const now = () => clock;
    crews = new CrewService(
      sql,
      app.modules.resolve<MoneyService>("money.service"),
      app.modules.resolve<TradeService>("market.trade"),
      app.modules.resolve<InventoryService>("inventory.service"),
      now,
    );
    fleet = new CrewShipService(sql, crews, ships, shipyard, now);
    travel = new TravelService(sql, galaxy, ships, now, () => luck);
    const inventory = app.modules.resolve<InventoryService>("inventory.service");
    const trade = app.modules.resolve<TradeService>("market.trade");
    upkeep = new UpkeepService(sql, trade, crews, now);
    travel.fuelMarket = upkeep;
    supplies = new SupplyService(sql, ships, storage, inventory, travel, trade);
    lost = new LostShipService(sql, trade, crews, now);
    combat = new CombatService(
      sql,
      ships,
      storage,
      inventory,
      trade,
      app.modules.resolve<MoneyService>("money.service"),
      () => luck,
      now,
    );
  });
  beforeEach(() => {
    // Ahead of the server's clock, so its background jobs find nothing due.
    clock = new Date(Date.now() + 60 * 24 * hour);
    luck = 1;
  });
  afterAll(async () => {
    await app?.close();
    await admin?.unsafe("DROP DATABASE IF EXISTS " + databaseName + " WITH (FORCE)");
    await admin?.end({ timeout: 5 });
  });

  it("bills journeys once, wears ships out and lets a station remove the wear", async () => {
    const pilot = await player();
    const [ship] = await own(pilot);
    const before = await wallet(pilot);
    await depart(pilot, ship!.id);
    await upkeep.settle(pilot);
    expect(await wallet(pilot)).toBe(before);
    const trip = (await travel.overview(pilot)).ships[0]!.trip!;
    const seconds = (Date.parse(trip.arrivesAt) - Date.parse(trip.startedAt)) / 1_000;
    await arrive(pilot, ship!.id);
    await Promise.all([upkeep.settle(pilot), upkeep.settle(pilot)]);
    const cost = travelCost(ship!, seconds);
    expect(cost).toBeGreaterThan(0);
    expect(before - (await wallet(pilot))).toBe(BigInt(cost));
    const [worn] = await own(pilot);
    expect(worn!.wear).toBeCloseTo(trip.distance * upkeepConfig.wearPerLightUnit, 1);
    expect((await upkeep.overview(pilot)).ships[ship!.id]).toEqual({
      amountMinorUnits: String(cost),
      unpaidMinorUnits: "0",
    });

    await alter(pilot, ship!.id, { wear: 80 });
    expect(repairCost((await own(pilot))[0]!)).toBe(80 * upkeepConfig.maintenanceCredits.scout);
    await shipyard.repair({ playerId: pilot, shipId: ship!.id, idempotencyKey: randomUUID() });
    expect((await own(pilot))[0]!.wear).toBe(0);
  });

  it("never stops a player without money, but wears the ship out faster", async () => {
    const pilot = await player();
    const [ship] = await own(pilot);
    await setWallet(pilot, 0);
    await depart(pilot, ship!.id);
    await arrive(pilot, ship!.id);
    await upkeep.settle(pilot);
    expect(await wallet(pilot)).toBe(0n);
    expect((await own(pilot))[0]!.wear).toBeGreaterThanOrEqual(upkeepConfig.unpaidWear);
    const report = (await upkeep.overview(pilot)).ships[ship!.id]!;
    expect(report.unpaidMinorUnits).toBe(report.amountMinorUnits);
    expect(wearFactor(50)).toBe(1);
    expect(wearFactor(100)).toBe(upkeepConfig.slowest);
  });

  it("charges the crew for its ships, also after the pilot has left them", async () => {
    const { id, leader } = await crewWith(0);
    const shipId = await buy(leader, "Gemeinsam", "frigate");
    await fleet.takeControl(leader, shipId);
    const [money, before] = [await wallet(leader), await treasury(id)];
    await depart(leader, shipId);
    const { arrivesAt } = (await travel.overview(leader)).ships.find(
      (ship) => ship.shipId === shipId,
    )!.trip!;
    await fleet.release(leader, shipId);
    clock = new Date(arrivesAt);
    await travel.settleArrivals();
    await upkeep.settle();
    expect(await wallet(leader)).toBe(money);
    expect(await treasury(id)).toBeLessThan(before);
    const [row] = await sql`SELECT state->'wear' AS wear FROM crew_ships WHERE ship_id = ${shipId}`;
    expect(Number(row!.wear)).toBeGreaterThan(0);
  });

  it("shares repair kits and fuel cells within a fleet at one place", async () => {
    const pilot = await player();
    const [first] = await own(pilot);
    await setWallet(pilot, 50_000);
    await shipyard.buyShip({
      playerId: pilot,
      deliveryShipId: first!.id,
      shipClass: "scout",
      name: "Helfer",
      idempotencyKey: randomUUID(),
    });
    const second = (await own(pilot)).find((ship) => ship.id !== first!.id)!;
    await storage.list(pilot, await own(pilot));
    await load(second.id, "consumable.repair-kit", 2);
    await load(second.id, "consumable.fuel-cell", 1);
    await alter(pilot, first!.id, { hull: 20, fuel: 10, damageZones: ["aft"] });
    const key = randomUUID();
    await expect(supplies.use(pilot, first!.id, "repair-kit", key)).rejects.toMatchObject({
      code: "INSUFFICIENT_ITEMS",
    });
    const wing = await ships.createFleet(pilot, "Verband");
    await travel.changeFleet(pilot, wing.id, first!.id, true);
    await travel.changeFleet(pilot, wing.id, second.id, true);
    await Promise.all([
      supplies.use(pilot, first!.id, "repair-kit", key),
      supplies.use(pilot, first!.id, "repair-kit", key),
    ]);
    expect((await own(pilot))[0]).toMatchObject({
      hull: 20 + supplyConfig.hullPerKit,
      damageZones: [],
    });
    expect((await supplies.overview(pilot)).ships).toContainEqual({
      shipId: second.id,
      repairKits: 1,
      fuelCells: 1,
    });

    await supplies.settle();
    expect((await own(pilot))[0]!.fuel).toBe(10);
    await ships.setFleetRules(pilot, wing.id, {
      speedFactor: 1,
      refuel: false,
      shareFuel: true,
      useSupplies: true,
    });
    await supplies.settle();
    expect((await own(pilot))[0]!.fuel).toBe(10 + supplyConfig.fuelPerCell);
    await depart(pilot, first!.id);
    await expect(supplies.use(pilot, first!.id, "repair-kit", randomUUID())).rejects.toMatchObject({
      code: "SHIP_IN_TRANSIT",
    });
  });

  it("sells fuel for a fixed price and never strands a ship", async () => {
    const pilot = await player();
    const [ship] = await own(pilot);
    await travel.overview(pilot);
    const price = BigInt(travelConfig.fuelPriceMinorUnits);
    const full = ship!.maxFuel;
    await alter(pilot, ship!.id, { fuel: 10 });
    await setWallet(pilot, 1_000);
    expect((await travel.overview(pilot)).ships[0]!.fuelPriceMinorUnits).toBe(
      Number(price) * (full - 10),
    );
    await Promise.all([travel.refuel(pilot, ship!.id), travel.refuel(pilot, ship!.id)]);
    expect((await own(pilot))[0]!.fuel).toBe(full);
    expect(await wallet(pilot)).toBe(cents(1_000) - price * BigInt(full - 10));

    // The money is enough for a part of the tank only.
    const units = Math.ceil(full * travelConfig.emergencyFuelShare) + 5;
    await alter(pilot, ship!.id, { fuel: 0 });
    await sql`UPDATE currency_accounts SET balance_minor_units = ${String(price * BigInt(units) + 1n)}
      WHERE owner_type = 'player' AND owner_id = ${pilot}`;
    await travel.refuel(pilot, ship!.id);
    expect((await own(pilot))[0]!.fuel).toBe(units);
    expect(await wallet(pilot)).toBe(1n);
    // Without money the emergency reserve is free.
    await alter(pilot, ship!.id, { fuel: 0 });
    await travel.refuel(pilot, ship!.id);
    expect((await own(pilot))[0]!.fuel).toBe(full * travelConfig.emergencyFuelShare);
    expect(await wallet(pilot)).toBe(1n);
  });

  it("charges the crew for its ships and the player at stops on the way", async () => {
    const { id, leader } = await crewWith(0);
    const shipId = await buy(leader);
    await fleet.takeControl(leader, shipId);
    await setWallet(leader, 500);
    await alter(leader, shipId, { fuel: 20 });
    const before = await treasury(id);
    const { maxFuel } = await travel.refuel(leader, shipId);
    const price = BigInt(travelConfig.fuelPriceMinorUnits);
    expect(await treasury(id)).toBe(before - price * BigInt(maxFuel - 20));
    expect(await wallet(leader)).toBe(cents(500));

    const pilot = await player();
    await setWallet(pilot, 500);
    const { ships: views } = await travel.overview(pilot);
    const { location, shipId: ownId } = views[0]!;
    const [stop, target] = galaxy
      .previewSector(location.sector)
      .systems.filter((system) => system.npcPresence && system.id !== location.systemId);
    const route = {
      refuel: true,
      stops: [{ sector: location.sector, systemId: stop!.id }],
    };
    const preview = await travel.preview(pilot, ownId, location.sector, target!.id, route);
    const [option] = preview.options;
    await travel.start({
      playerId: pilot,
      shipId: ownId,
      sector: location.sector,
      systemId: target!.id,
      ...route,
      speedFactor: 1,
      graphRevision: preview.graphRevision,
      idempotencyKey: randomUUID(),
    });
    clock = new Date(clock.getTime() + 30 * 24 * hour);
    await travel.overview(pilot);
    const fuelCost = BigInt(option!.ships[0]!.fuelCostMinorUnits);
    expect(fuelCost).toBeGreaterThan(0n);
    expect(await wallet(pilot)).toBe(cents(500) - fuelCost);
  });

  it("buys supplies at stations if the rules of the fleet say so", async () => {
    const pilot = await player();
    const [ship] = await own(pilot);
    await storage.list(pilot, await own(pilot));
    await travel.overview(pilot);
    const wing = await ships.createFleet(pilot, "Selbstversorger");
    await travel.changeFleet(pilot, wing.id, ship!.id, true);
    const rules = { speedFactor: 1, refuel: false, shareFuel: false };
    const { credits } = supplyConfig;
    const price = 2 * (credits["repair-kit"] + credits["fuel-cell"]);
    await setWallet(pilot, price - 1);
    await ships.setFleetRules(pilot, wing.id, { ...rules, restock: 2 });
    await supplies.settle();
    // Without enough money nothing is bought at all.
    expect((await supplies.overview(pilot)).ships[0]).toMatchObject({
      repairKits: 0,
      fuelCells: 0,
    });
    await setWallet(pilot, price + 5);
    await Promise.all([supplies.settle(), supplies.settle()]);
    expect((await supplies.overview(pilot)).ships[0]).toMatchObject({
      repairKits: 2,
      fuelCells: 2,
    });
    expect(await wallet(pilot)).toBe(cents(5));
  });

  it("raises the chance of a loss with danger and damage and lowers it with defence", async () => {
    const [ship] = await own(await player());
    expect(lossChance("guarded", ship!)).toBe(0);
    const chance = lossChance("dangerous", ship!);
    expect(chance).toBeGreaterThan(0);
    expect(lossChance("dangerous", ship!, true)).toBeGreaterThan(chance);
    expect(lossChance("dangerous", { ...ship!, damageZones: ["aft"] })).toBeGreaterThan(chance);
    expect(lossChance("dangerous", { ...ship!, maxShield: 200 })).toBeLessThan(chance);
    const modules = { ...ship!.modules, utility: lossConfig.beaconModuleId };
    expect(lossChance("dangerous", { ...ship!, modules })).toBeCloseTo(
      chance * lossConfig.beaconFactor,
    );
  });

  it("replaces the last destroyed ship and rebuilds the old one for credits", async () => {
    const pilot = await player();
    const [ship] = await own(pilot);
    await storage.list(pilot, await own(pilot));
    await load(ship!.id, "resource.iron-ore", 5);
    await load(ship!.id, "consumable.fuel-cell", 2);
    const modules = { ...ship!.modules, cargo: lossConfig.vaultModuleId };
    await defeat(pilot, ship!.id, { modules });
    const [substitute, ...others] = await own(pilot);
    expect(others).toEqual([]);
    expect(substitute).toMatchObject({ class: "scout", name: lossConfig.substituteName });
    expect(substitute!.id).not.toBe(ship!.id);
    expect((await combat.overview(pilot)).encounters[0]).toMatchObject({
      status: "defeated",
      shipName: ship!.name,
      destroyed: true,
      recoveryCredits: 0,
    });
    // Only the content of the vault survives.
    expect(await stock(pilot)).toEqual([["player", "consumable.fuel-cell", 2]]);
    expect((await travel.overview(pilot)).ships[0]).toMatchObject({ trip: null });

    const { ships: wrecks } = await lost.own(pilot);
    const cost = rebuildCost({ class: "scout", modules });
    expect(wrecks).toMatchObject([{ name: ship!.name, costMinorUnits: String(cost) }]);
    await setWallet(pilot, 1);
    await expect(lost.rebuild(pilot, wrecks[0]!.id)).rejects.toMatchObject({
      code: "INSUFFICIENT_FUNDS",
    });
    await setWallet(pilot, 5_000);
    const results = await Promise.allSettled([
      lost.rebuild(pilot, wrecks[0]!.id),
      lost.rebuild(pilot, wrecks[0]!.id),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(await wallet(pilot)).toBe(500_000n - BigInt(cost));
    expect((await own(pilot)).map((entry) => entry.id)).toEqual([substitute!.id, ship!.id]);
    expect((await own(pilot))[1]).toMatchObject({ hull: 100, modules });
    expect((await lost.own(pilot)).ships).toEqual([]);
  });

  it("lets members rebuild a ship of the crew together", async () => {
    const { id, leader, members } = await crewWith(1);
    const [anna] = members as [string];
    await allow(id, ["ships_use"]);
    const shipId = await buy(leader);
    await fleet.takeControl(anna, shipId);
    await defeat(anna, shipId);
    expect((await fleet.overview(leader)).ships).toEqual([]);
    expect(await own(anna)).toHaveLength(1);
    const [wreck] = (await lost.ofCrew(anna)).ships;
    const give = (
      playerId: string,
      source: "wallet" | "treasury",
      credits: number,
      key: string = randomUUID(),
    ) => lost.contribute(playerId, { lostShipId: wreck!.id, source, credits, idempotencyKey: key });
    await expect(give(anna, "treasury", 1)).rejects.toMatchObject({ code: "CREW_FORBIDDEN" });
    await setWallet(anna, 500);
    const key = randomUUID();
    await Promise.all([give(anna, "wallet", 200, key), give(anna, "wallet", 200, key)]);
    expect(await wallet(anna)).toBe(cents(300));
    const open = BigInt(wreck!.costMinorUnits) - cents(200);
    expect((await lost.ofCrew(leader)).ships[0]!.openMinorUnits).toBe(String(open));
    const before = await treasury(id);
    await give(leader, "treasury", 1);
    expect(before - (await treasury(id))).toBe(open);
    expect((await fleet.overview(leader)).ships).toMatchObject([{ id: shipId, pilot: null }]);
    expect((await lost.ofCrew(leader)).ships).toEqual([]);
  });

  it("returns contributions if a ship is not rebuilt in time or the crew ends", async () => {
    for (const end of ["deadline", "dissolution"]) {
      const { leader, name } = await crewWith(0);
      const shipId = await buy(leader);
      await fleet.takeControl(leader, shipId);
      await defeat(leader, shipId);
      const [wreck] = (await lost.ofCrew(leader)).ships;
      await setWallet(leader, 500);
      await lost.contribute(leader, {
        lostShipId: wreck!.id,
        source: "wallet",
        credits: 100,
        idempotencyKey: randomUUID(),
      });
      expect(await wallet(leader)).toBe(cents(400));
      if (end === "deadline") {
        clock = new Date(Date.parse(wreck!.expiresAt) + 1);
        await lost.settle();
        expect(await wallet(leader)).toBe(cents(500));
        expect((await lost.ofCrew(leader)).ships).toEqual([]);
      } else {
        await crews.dissolve(leader, name);
        expect(await wallet(leader)).toBeGreaterThanOrEqual(cents(500));
        const [left] = await sql`SELECT 1 FROM lost_ships WHERE id = ${wreck!.id}::uuid`;
        expect(left).toBeUndefined();
      }
    }
  });
});
