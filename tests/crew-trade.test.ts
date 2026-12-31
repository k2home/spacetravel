import { randomUUID } from "node:crypto";
import postgres, { type Sql } from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hashPassword } from "../src/server/accounts/crypto.js";
import { createApplication } from "../src/server/app.js";
import { CrewService } from "../src/server/crews/service.js";
import { CrewShipService } from "../src/server/crews/ships.js";
import type { MoneyService } from "../src/server/economy/service.js";
import type { InventoryService } from "../src/server/inventory/service.js";
import type { TradeService } from "../src/server/market/trade.js";
import { runMigrations } from "../src/server/persistence/migrate.js";
import type { PersonalShipService } from "../src/server/ships/service.js";
import type { ShipyardService } from "../src/server/ships/shipyard.js";

const databaseUrl = process.env.DATABASE_URL;
const ore = "resource.iron-ore";

describe.skipIf(!databaseUrl)("crew trade", () => {
  const admin = databaseUrl ? postgres(databaseUrl, { max: 1 }) : null;
  const databaseName = "crewtrade_" + randomUUID().replaceAll("-", "");
  const password = "Crew-Ships-Password-Test-1!";
  let passwordHash: string;
  let app: ReturnType<typeof createApplication>;
  let sql: Sql;
  let ships: PersonalShipService;
  let shipyard: ShipyardService;
  let crews: CrewService;
  let fleet: CrewShipService;
  let trade: TradeService;
  let inventory: InventoryService;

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
  async function load(shipId: string, itemId: string, quantity: number) {
    await sql`INSERT INTO inventory_stacks
      (id, container_id, item_id, definition_version, quantity, attributes)
      SELECT gen_random_uuid(), container.id, item.item_id, item.version, ${quantity}, '{}'
      FROM inventory_containers container, item_definitions item
      WHERE container.owner_type = 'ship' AND container.owner_id = ${shipId}
        AND item.item_id = ${itemId} AND item.active`;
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
    ships = app.modules.resolve<PersonalShipService>("ships.personal");
    shipyard = app.modules.resolve<ShipyardService>("ships.shipyard");
    const now = () => new Date();
    crews = new CrewService(
      sql,
      app.modules.resolve<MoneyService>("money.service"),
      app.modules.resolve<TradeService>("market.trade"),
      app.modules.resolve<InventoryService>("inventory.service"),
      now,
    );
    fleet = new CrewShipService(sql, crews, ships, shipyard, now);
    trade = app.modules.resolve<TradeService>("market.trade");
    inventory = app.modules.resolve<InventoryService>("inventory.service");
  });
  afterAll(async () => {
    await app?.close();
    await admin?.unsafe("DROP DATABASE IF EXISTS " + databaseName + " WITH (FORCE)");
    await admin?.end({ timeout: 5 });
  });

  const market = async (playerId: string) => trade.overview(playerId);
  /** A crew ship with 20 units of ore under the control of its leader. */
  async function trader(size = 1) {
    const crew = await crewWith(size);
    const shipId = await buy(crew.leader);
    await fleet.takeControl(crew.leader, shipId);
    const { containers, stations } = await market(crew.leader);
    const hold = containers.find((entry) => entry.ownerId === shipId)!;
    await load(shipId, ore, 20);
    return { ...crew, shipId, holdId: hold.id, station: stations[0]!, hold };
  }
  const stackOf = async (playerId: string, holdId: string) =>
    (await market(playerId)).containers
      .find((entry) => entry.id === holdId)!
      .stacks.find((stack) => stack.itemId === ore)!;
  const wallet = async (playerId: string) => BigInt((await market(playerId)).balanceMinorUnits);
  const books = async (crewId: string) =>
    sql<Array<{ player_id: string | null; amount: string }>>`
      SELECT player_id, amount_minor_units::text AS amount FROM crew_transactions
      WHERE crew_id = ${crewId}::uuid AND kind = 'trade' ORDER BY created_at`;
  const logged = async (crewId: string) =>
    (
      await sql<Array<{ event_type: string }>>`SELECT event_type FROM crew_log
        WHERE crew_id = ${crewId}::uuid AND event_type LIKE 'market.%' ORDER BY id`
    ).map((row) => row.event_type);

  it("books trade from a crew ship in the treasury", async () => {
    const { id, leader, holdId, station, hold } = await trader();
    expect(hold.crew).toBe(true);
    const [before, own] = [await treasury(id), await wallet(leader)];
    const sale = {
      playerId: leader,
      stationId: station.id,
      containerId: holdId,
      stackId: (await stackOf(leader, holdId)).id,
      quantity: 5,
      idempotencyKey: randomUUID(),
    };
    await trade.sellToStation(sale);
    await trade.sellToStation(sale);
    const earned = (await treasury(id)) - before;
    expect(earned).toBeGreaterThan(0n);
    expect(await books(id)).toEqual([{ player_id: leader, amount: earned.toString() }]);

    await trade.buyFromStation({
      playerId: leader,
      stationId: station.id,
      containerId: holdId,
      itemId: ore,
      quantity: 2,
      idempotencyKey: randomUUID(),
    });
    expect(await treasury(id)).toBeLessThan(before + earned);
    expect(await wallet(leader)).toBe(own);
    expect((await stackOf(leader, holdId)).quantity).toBe(17);
    expect(await logged(id)).toEqual(["market.station.sell", "market.station.buy"]);
  });

  it("needs the right to trade and the right to manage offers", async () => {
    const { id, leader, members, shipId, holdId, station } = await trader();
    const member = members[0]!;
    await fleet.release(leader, shipId);
    await allow(id, ["ships_use"]);
    await fleet.takeControl(member, shipId);
    const goods = async () => ({
      playerId: member,
      stationId: station.id,
      containerId: holdId,
      stackId: (await stackOf(member, holdId)).id,
      quantity: 1,
      idempotencyKey: randomUUID(),
    });
    await expect(trade.sellToStation(await goods())).rejects.toMatchObject({
      code: "CREW_FORBIDDEN",
    });
    await allow(id, ["ships_use", "trade"]);
    expect((await market(member)).crew).toMatchObject({ mayTrade: true, mayManageOffers: false });
    await trade.sellToStation(await goods());
    const offer = async () => ({ ...(await goods()), unitPriceMinorUnits: "500" });
    await expect(trade.createOffer(await offer())).rejects.toMatchObject({
      code: "CREW_FORBIDDEN",
    });
    await allow(id, ["ships_use", "trade_offers"]);
    await trade.createOffer(await offer());
    expect((await market(member)).ownOffers).toHaveLength(1);
  });

  it("sells to and buys from other players for the crew", async () => {
    const { id, leader, members, holdId, station } = await trader();
    await trade.createOffer({
      playerId: leader,
      stationId: station.id,
      containerId: holdId,
      stackId: (await stackOf(leader, holdId)).id,
      quantity: 10,
      unitPriceMinorUnits: "1000",
      idempotencyKey: randomUUID(),
    });
    const { ownOffers, shops } = await market(leader);
    expect(shops).toMatchObject([{ crew: true }]);
    const offerId = ownOffers[0]!.id;
    const before = await treasury(id);
    // Any other member buys like a stranger, who manages neither the offer nor the shop.
    const stranger = members[0]!;
    await expect(
      trade.changePrice({ playerId: stranger, offerId, unitPriceMinorUnits: "1" }),
    ).rejects.toMatchObject({ code: "CREW_FORBIDDEN" });
    await sql`UPDATE ship_positions SET location =
      (SELECT location FROM ship_positions WHERE player_id = ${leader} LIMIT 1)
      WHERE player_id = ${stranger}`;
    const theirs = (await market(stranger)).stations[0]!;
    await trade.purchase({
      playerId: stranger,
      offerId,
      containerId: theirs.containerIds.at(-1)!,
      quantity: 4,
      idempotencyKey: randomUUID(),
    });
    // The station keeps three percent of 40 credits.
    expect((await treasury(id)) - before).toBe(3_880n);
    expect((await books(id)).at(-1)).toEqual({ player_id: null, amount: "3880" });

    await trade.createRequest({
      playerId: leader,
      stationId: station.id,
      itemId: ore,
      quantity: 4,
      unitPriceMinorUnits: "2000",
      forCrew: true,
      idempotencyKey: randomUUID(),
    });
    expect((await books(id)).at(-1)).toEqual({ player_id: leader, amount: "-8000" });
    const requestId = (await market(leader)).ownRequests[0]!.id;
    const bought = (await market(stranger)).containers
      .flatMap((entry) => entry.stacks.map((stack) => ({ containerId: entry.id, stack })))
      .find(({ stack }) => stack.itemId === ore)!;
    await trade.fulfilRequest({
      playerId: stranger,
      offerId: requestId,
      containerId: bought.containerId,
      stackId: bought.stack.id,
      quantity: 3,
      idempotencyKey: randomUUID(),
    });
    await trade.collectRequest({
      playerId: leader,
      offerId: requestId,
      containerId: holdId,
      quantity: 3,
      idempotencyKey: randomUUID(),
    });
    await trade.cancelRequest({
      playerId: leader,
      offerId: requestId,
      idempotencyKey: randomUUID(),
    });
    expect((await books(id)).at(-1)).toEqual({ player_id: leader, amount: "2000" });
    expect((await stackOf(leader, holdId)).quantity).toBe(13);
  });

  it("does not let members trade with their own crew alone", async () => {
    const { leader, shipId, holdId, station } = await trader();
    const own = (await market(leader)).containers.find(
      (entry) => entry.ownerType === "ship" && entry.ownerId !== shipId,
    )!;
    await load(own.ownerId, ore, 5);
    await trade.createOffer({
      playerId: leader,
      stationId: station.id,
      containerId: own.id,
      stackId: (await stackOf(leader, own.id)).id,
      quantity: 5,
      unitPriceMinorUnits: "100000",
      idempotencyKey: randomUUID(),
    });
    const [offer] = (await market(leader)).ownOffers;
    await expect(
      trade.purchase({
        playerId: leader,
        offerId: offer!.id,
        containerId: holdId,
        quantity: 5,
        idempotencyKey: randomUUID(),
      }),
    ).rejects.toMatchObject({ code: "OWN_OFFER" });
    await trade.createOffer({
      playerId: leader,
      stationId: station.id,
      containerId: holdId,
      stackId: (await stackOf(leader, holdId)).id,
      quantity: 5,
      unitPriceMinorUnits: "1",
      idempotencyKey: randomUUID(),
    });
    const { shops, ownOffers } = await market(leader);
    const shared = shops.find((shop) => shop.crew)!;
    await expect(
      trade.purchase({
        playerId: leader,
        offerId: ownOffers.find((entry) => entry.shopId === shared.id)!.id,
        containerId: own.id,
        quantity: 5,
        idempotencyKey: randomUUID(),
      }),
    ).rejects.toMatchObject({ code: "OWN_OFFER" });
  });

  it("protects the cargo of crew ships", async () => {
    const { id, leader, members, shipId, holdId } = await trader();
    const member = members[0]!;
    await fleet.release(leader, shipId);
    await allow(id, ["ships_use", "trade"]);
    await fleet.takeControl(member, shipId);
    const personal = (await market(member)).containers.find(
      (entry) => entry.ownerType === "player",
    )!;
    const move = async () =>
      inventory.transfer(
        holdId,
        personal.id,
        { type: "player", id: member },
        (await stackOf(member, holdId)).id,
        1,
        randomUUID(),
      );
    await expect(move()).rejects.toMatchObject({ code: "CREW_CARGO" });
    await expect(
      sql.begin((tx) =>
        inventory.take(tx, {
          containerId: holdId,
          actor: { type: "player", id: member },
          itemId: ore,
          quantity: 1,
          operationKey: randomUUID(),
          eventType: "trade.direct.out",
          personal: true,
          metadata: {},
        }),
      ),
    ).rejects.toMatchObject({ code: "CREW_CARGO" });
    await allow(id, ["ships_use", "storage_goods"]);
    await move();
    expect((await stackOf(member, holdId)).quantity).toBe(19);
  });

  it("closes the offers of a dissolved crew and returns reserved money", async () => {
    const { id, name, leader, holdId, station } = await trader(0);
    await trade.createOffer({
      playerId: leader,
      stationId: station.id,
      containerId: holdId,
      stackId: (await stackOf(leader, holdId)).id,
      quantity: 20,
      unitPriceMinorUnits: "1000",
      idempotencyKey: randomUUID(),
    });
    const full = (await treasury(id)) + (await wallet(leader));
    await trade.createRequest({
      playerId: leader,
      stationId: station.id,
      itemId: ore,
      quantity: 10,
      unitPriceMinorUnits: "10000",
      forCrew: true,
      idempotencyKey: randomUUID(),
    });
    await crews.dissolve(leader, name);
    expect(await wallet(leader)).toBeGreaterThan(full);
    const open = await sql`SELECT 1 FROM market_offers offer
      JOIN market_shops shop ON shop.id = offer.shop_id
      WHERE shop.owner_id = ${id} AND offer.status = 'open'`;
    expect(open).toHaveLength(0);
  });
});
