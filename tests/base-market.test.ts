import { randomUUID } from "node:crypto";
import postgres, { type Sql } from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { plainPlanetId } from "./plain-planet.js";
import { createApplication } from "../src/server/app.js";
import { moduleCosts } from "../src/server/bases/rules.js";
import type { BaseService } from "../src/server/bases/service.js";
import type { CrewService } from "../src/server/crews/service.js";
import { factions, stationKindOf, stationView } from "../src/server/factions/factions.js";
import type { InventoryService } from "../src/server/inventory/service.js";
import type { TradeService } from "../src/server/market/trade.js";
import type { SystemLocation } from "../src/server/navigation/travel.js";
import { runMigrations } from "../src/server/persistence/migrate.js";
import { setAdrift } from "../src/server/salvage/adrift.js";
import { buybackPrice, drifting, salvageConfig } from "../src/server/salvage/rules.js";
import { SalvageService } from "../src/server/salvage/service.js";
import { fitModule, type PersonalShipService } from "../src/server/ships/service.js";
import type { ShipyardService } from "../src/server/ships/shipyard.js";

const databaseUrl = process.env.DATABASE_URL;

describe("station kinds and lost cargo", () => {
  it("give every faction one advantage", () => {
    for (const { id } of factions) {
      const { name, ...factors } = stationKindOf(id);
      expect(Boolean(name) && stationView(id).advantages.length === 1).toBe(true);
      expect(Object.values(factors).filter((factor) => factor !== 1)).toHaveLength(1);
    }
  });

  it("leave a part of the cargo and price it below its worth", () => {
    const goods = drifting([
      { itemId: "resource.iron-ore", quantity: 9 },
      { itemId: "component.circuit", quantity: 1 },
    ]);
    expect(goods).toEqual([{ itemId: "resource.iron-ore", quantity: 4 }]);
    expect(buybackPrice(goods)).toBeGreaterThan(0n);
  });
});

describe.skipIf(!databaseUrl)("markets of bases and salvage", () => {
  const admin = databaseUrl ? postgres(databaseUrl, { max: 1 }) : null;
  const databaseName = "basemarket_" + randomUUID().replaceAll("-", "");
  let app: ReturnType<typeof createApplication>;
  let sql: Sql;
  let ships: PersonalShipService;
  let trade: TradeService;
  let inventory: InventoryService;
  let crews: CrewService;
  let bases: BaseService;
  let salvage: SalvageService;
  let clock = new Date();

  async function player() {
    const id = randomUUID();
    await sql`INSERT INTO accounts (id, email, player_name, password_hash, status, email_verified_at)
      VALUES (${id}::uuid, ${id + "@example.invalid"}, ${"P" + id.slice(0, 12)}, 'x', 'active',
        now())`;
    await sql`INSERT INTO account_roles (account_id, role) VALUES (${id}::uuid, 'player')`;
    await app.modules.resolve<ShipyardService>("ships.shipyard").overview(id);
    const shipId = (await ships.overview(id)).ships[0]!.id;
    return { id, shipId, holdId: await hold(id) };
  }
  type Player = Awaited<ReturnType<typeof player>>;
  const hold = async (playerId: string) =>
    (await trade.overview(playerId)).containers.find((entry) => entry.ownerType === "ship")!.id;
  const place = async (shipId: string) => {
    const [row] = await sql<Array<{ location: SystemLocation }>>`SELECT location
      FROM ship_positions WHERE ship_id = ${shipId}`;
    return row!.location;
  };
  const give = (owner: Player, itemId: string, quantity: number) =>
    inventory.add(owner.holdId, { type: "player", id: owner.id }, itemId, quantity, randomUUID());
  const amount = async (owner: Player, itemId: string) =>
    (await trade.overview(owner.id)).containers
      .find((entry) => entry.id === owner.holdId)!
      .stacks.filter((stack) => stack.itemId === itemId)
      .reduce((sum, stack) => sum + stack.quantity, 0);
  const balance = async (type: string, id: string) => {
    const [row] = await sql<Array<{ balance: string }>>`
      SELECT balance_minor_units::text AS balance FROM currency_accounts
      WHERE owner_type = ${type} AND owner_id = ${id}`;
    return Number(row!.balance);
  };
  const move = (target: Player, location: SystemLocation) =>
    sql`UPDATE ship_positions SET location = ${JSON.stringify(location)}::text::jsonb
      WHERE ship_id = ${target.shipId}`;
  const install = async (target: Player, moduleId: string) => {
    const [ship] = (await ships.overview(target.id)).ships;
    await sql`UPDATE player_states SET version = version + 1, state = jsonb_set(state, '{ships,0}',
      ${JSON.stringify(fitModule(ship!, "utility", moduleId))}::text::jsonb)
      WHERE player_id = ${target.id}::uuid`;
  };

  /** A finished base in the system of the ship. */
  async function base(owner: { type: "player" | "crew"; id: string }, shipId: string) {
    const location = await place(shipId);
    const id = randomUUID();
    const planet = plainPlanetId("gas-giant");
    await sql`INSERT INTO planet_claims (planet_id, system_id, location, orbital_index, planet_type,
        owner_type, owner_id, attempt_id, ship_id, pilot_id, status, fee_minor_units, started_at,
        completes_at)
      VALUES (${planet}, ${location.systemId}, ${JSON.stringify(location)}::text::jsonb, 1,
        'gas-giant', ${owner.type}, ${owner.id}, ${randomUUID()}::uuid, 'ship', 'pilot', 'owned',
        1000, now(), now())`;
    await sql`INSERT INTO bases (id, planet_id, site, site_kind, name, settled_at, created_at)
      VALUES (${id}::uuid, ${planet}, 'orbit-1', 'orbital', 'Vorposten', now(), now())`;
    await sql`INSERT INTO inventory_containers
      (id, owner_type, owner_id, capacity_weight_grams, capacity_volume_cm3)
      VALUES (${randomUUID()}::uuid, 'base', ${id}, 1000000000, 1000000000)`;
    await sql`INSERT INTO base_modules (id, base_id, kind, started_at, finishes_at, completed)
      VALUES (${randomUUID()}::uuid, ${id}::uuid, 'core', now() - interval '1 hour', now(), true)`;
    return id;
  }
  async function market(owner: Player, baseId: string) {
    const id = randomUUID();
    await sql`UPDATE inventory_containers SET capacity_weight_grams = 1000000000,
      capacity_volume_cm3 = 1000000000 WHERE id = ${owner.holdId}::uuid`;
    for (const [itemId, quantity] of Object.entries(moduleCosts.trade.materials)) {
      await give(owner, itemId, quantity);
    }
    const input = { id, shipId: owner.shipId, baseId, kind: "trade" };
    await bases.extend(owner.id, input);
    await bases.extend(owner.id, input);
    await sql`UPDATE base_modules SET started_at = now() - interval '2 hours',
      finishes_at = now() - interval '1 second'
      WHERE id = ${id}::uuid`;
    await bases.settle(owner.id);
    return id;
  }
  async function offer(seller: Player, stationId: string) {
    await give(seller, "resource.iron-ore", 10);
    const { containers } = await trade.overview(seller.id);
    const stack = containers
      .find((entry) => entry.id === seller.holdId)!
      .stacks.find((entry) => entry.itemId === "resource.iron-ore")!;
    await trade.createOffer({
      playerId: seller.id,
      stationId,
      containerId: seller.holdId,
      stackId: stack.id,
      quantity: 10,
      unitPriceMinorUnits: "1000",
      idempotencyKey: randomUUID(),
    });
    const { ownOffers } = await trade.overview(seller.id);
    return ownOffers.find((entry) => entry.stationId === stationId)!.id;
  }
  const buy = (buyer: Player, offerId: string, quantity: number) =>
    trade.purchase({
      playerId: buyer.id,
      offerId,
      containerId: buyer.holdId,
      quantity,
      idempotencyKey: randomUUID(),
    });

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
    sql = app.modules.resolve("persistence.client");
    ships = app.modules.resolve("ships.personal");
    trade = app.modules.resolve("market.trade");
    inventory = app.modules.resolve("inventory.service");
    crews = app.modules.resolve("crews.service");
    bases = app.modules.resolve("bases.service");
    salvage = new SalvageService(
      sql,
      ships,
      app.modules.resolve("navigation.travel"),
      app.modules.resolve("inventory.storage"),
      inventory,
      trade,
      app.modules.resolve("money.service"),
      crews,
      () => clock,
    );
  });
  afterAll(async () => {
    await app?.close();
    await admin?.unsafe("DROP DATABASE IF EXISTS " + databaseName + " WITH (FORCE)");
    await admin?.end({ timeout: 5 });
  });

  it("open with the module, pay their owner and close with it", async () => {
    const owner = await player();
    const seller = await player();
    const buyer = await player();
    const location = await place(owner.shipId);
    await move(seller, location);
    await move(buyer, location);
    const baseId = await base({ type: "player", id: owner.id }, owner.shipId);
    const stationId = await market(owner, baseId);
    const view = async (of: Player) =>
      (await trade.overview(of.id)).stations.find((entry) => entry.id === stationId);
    expect(await view(seller)).toMatchObject({
      name: "Markt Vorposten",
      operatorType: "player",
      kind: null,
      region: null,
      feeBasisPoints: 300,
      storageOpeningMinorUnits: null,
    });
    expect(await view(owner)).toMatchObject({ feeBasisPoints: 0 });
    await expect(
      bases.extend(owner.id, { id: randomUUID(), shipId: owner.shipId, baseId, kind: "trade" }),
    ).rejects.toMatchObject({ code: "MODULE_LIMIT" });

    await expect(bases.setMarketFee(seller.id, baseId, 100)).rejects.toMatchObject({
      code: "BASE_NOT_FOUND",
    });
    await expect(bases.setMarketFee(owner.id, baseId, 1_001)).rejects.toMatchObject({
      code: "VALIDATION_FAILED",
    });
    await bases.setMarketFee(owner.id, baseId, 1_000);
    await bases.rename(owner.id, baseId, "Hafen");
    expect(await view(seller)).toMatchObject({ name: "Markt Hafen", feeBasisPoints: 1_000 });

    const offerId = await offer(seller, stationId);
    const before = [await balance("player", owner.id), await balance("player", seller.id)];
    await buy(buyer, offerId, 4);
    expect(await balance("player", owner.id)).toBe(before[0]! + 400);
    expect(await balance("player", seller.id)).toBe(before[1]! + 3_600);

    // Without the module nobody can buy, but the seller gets the rest back.
    await bases.demolish(owner.id, baseId, stationId);
    expect(await view(seller)).toBeUndefined();
    await expect(buy(buyer, offerId, 1)).rejects.toMatchObject({
      code: "STATION_UNAVAILABLE",
    });
    await trade.cancelOffer({
      playerId: seller.id,
      offerId,
      containerId: seller.holdId,
      idempotencyKey: randomUUID(),
    });
    expect(await amount(seller, "resource.iron-ore")).toBe(6);
  });

  it("pay a crew and appear in its books", async () => {
    const leader = await player();
    const seller = await player();
    const buyer = await player();
    const location = await place(leader.shipId);
    await move(seller, location);
    await move(buyer, location);
    await crews.found(leader.id, { name: "Markt " + randomUUID().slice(0, 8), emblem: "star" });
    const { id: crewId } = (await crews.overview(leader.id)).crew!;
    await sql`UPDATE currency_accounts SET balance_minor_units = 5000000
      WHERE owner_type = 'crew' AND owner_id = ${crewId}`;
    const stationId = await market(leader, await base({ type: "crew", id: crewId }, leader.shipId));
    const before = await balance("crew", crewId);
    await buy(buyer, await offer(seller, stationId), 10);
    expect(await balance("crew", crewId)).toBe(before + 300);
    const [entry] = await sql`SELECT amount_minor_units::text AS amount, kind, player_id
      FROM crew_transactions WHERE crew_id = ${crewId}::uuid ORDER BY created_at DESC LIMIT 1`;
    expect(entry).toEqual({ amount: "300", kind: "trade", player_id: null });
  });

  it("keep lost cargo for the owner first and pay whoever finds it", async () => {
    const owner = await player();
    const finder = await player();
    const location = await place(owner.shipId);
    await move(finder, location);
    clock = new Date();
    const lose = async () => {
      await sql`DELETE FROM lost_cargo`;
      await sql`DELETE FROM inventory_stacks WHERE container_id = ${owner.holdId}::uuid`;
      await give(owner, "resource.iron-ore", 8);
      await sql.begin((tx) =>
        setAdrift(tx, {
          owner: { type: "player", id: owner.id },
          holdId: owner.holdId,
          location,
          danger: "guarded",
          vault: false,
          now: clock,
        }),
      );
      await sql`DELETE FROM inventory_stacks WHERE container_id = ${owner.holdId}::uuid`;
      return (await salvage.overview(owner.id)).cargo[0]!;
    };
    const first = await lose();
    expect(first).toMatchObject({ own: true, action: "recover", ships: [] });
    expect((await salvage.overview(finder.id)).cargo).toEqual([]);
    const act = (who: Player, id: string, action: string) =>
      salvage.act(who.id, { id, shipId: who.shipId, action });
    await expect(act(owner, first.id, "recover")).rejects.toMatchObject({
      code: "MODULE_REQUIRED",
    });
    await install(owner, salvageConfig.moduleId);
    await install(finder, salvageConfig.moduleId);
    await expect(act(finder, first.id, "secure")).rejects.toMatchObject({
      code: "CARGO_PROTECTED",
    });
    const results = await Promise.allSettled([
      act(owner, first.id, "recover"),
      act(owner, first.id, "recover"),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(await amount(owner, "resource.iron-ore")).toBe(4);

    const later = (hours: number) => (clock = new Date(clock.getTime() + hours * 3_600_000));
    const second = await lose();
    later(25);
    await act(finder, second.id, "secure");
    await act(finder, second.id, "secure");
    expect(
      await sql`SELECT 1 FROM world_events WHERE event_type = 'cargo.secured'
        AND aggregate_id = ${owner.id}`,
    ).toHaveLength(1);
    await expect(act(finder, second.id, "collect")).rejects.toMatchObject({
      code: "CARGO_PROTECTED",
    });
    const view = (await salvage.overview(owner.id)).cargo[0]!;
    expect(view).toMatchObject({ action: "buyback", salvager: false });
    const before = [await balance("player", owner.id), await balance("player", finder.id)];
    await act(owner, second.id, "buyback");
    const price = Number(view.buybackMinorUnits);
    expect(await balance("player", owner.id)).toBe(before[0]! - price);
    expect(await balance("player", finder.id)).toBe(before[1]! + price);
    expect(await amount(owner, "resource.iron-ore")).toBe(4);

    const third = await lose();
    later(25);
    await act(finder, third.id, "secure");
    later(salvageConfig.buybackHours + 1);
    await expect(act(owner, third.id, "buyback")).rejects.toMatchObject({
      code: "CARGO_PROTECTED",
    });
    await act(finder, third.id, "collect");
    expect(await amount(finder, "resource.iron-ore")).toBe(4);

    const last = await lose();
    later(25);
    await act(finder, last.id, "secure");
    later(24 * 30);
    await salvage.settle();
    expect(await sql`SELECT 1 FROM lost_cargo`).toHaveLength(0);
  });
});
