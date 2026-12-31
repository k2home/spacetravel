import { npcShipConfig, npcShipsAt } from "../src/server/factions/npcShips.js";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import postgres, { type Sql } from "postgres";
import { marketPrice } from "../src/shared/pricing.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApplication } from "../src/server/app.js";
import {
  adjustedPay,
  controllingFaction,
  factionById,
  factions,
  missionEffects,
  reputationConfig,
  standing,
} from "../src/server/factions/factions.js";
import type { FactionService } from "../src/server/factions/service.js";
import type { InventoryService } from "../src/server/inventory/service.js";
import type { PlayerStorageService } from "../src/server/inventory/storage.js";
import type { TradeService } from "../src/server/market/trade.js";
import type { MissionService } from "../src/server/missions/service.js";
import type { SystemLocation, TravelService } from "../src/server/navigation/travel.js";
import { runMigrations } from "../src/server/persistence/migrate.js";
import type { PersonalShipService } from "../src/server/ships/service.js";

describe("factions", () => {
  it("send ships that come and go, the same for everybody", () => {
    const at = (hours: number, faction = factions[0]!) =>
      npcShipsAt("sys_a", faction, new Date(hours * 3_600_000));
    expect(at(500_000)).toEqual(at(500_000.9));
    const days = Array.from({ length: 200 }, (_, index) => at(500_000 + index));
    const average = days.reduce((sum, ships) => sum + ships.length, 0) / days.length;
    expect(average / npcShipConfig.berths).toBeGreaterThan(npcShipConfig.busy - 0.25);
    expect(average / npcShipConfig.berths).toBeLessThan(npcShipConfig.busy + 0.25);
    for (const [index, ships] of days.entries()) {
      for (const ship of ships) {
        const rest = Date.parse(ship.leavesAt) / 3_600_000 - (500_000 + index);
        expect(rest).toBeGreaterThan(0);
        expect(rest).toBeLessThanOrEqual(npcShipConfig.longestStayHours);
        const later = days[index + 1]?.some((entry) => entry.id === ship.id);
        if (later !== undefined) expect(later).toBe(rest > 1);
      }
    }
  });

  it("have mutual allies and rivals", () => {
    for (const faction of factions) {
      expect(factionById(faction.allyId).allyId).toBe(faction.id);
      expect(factionById(faction.rivalId).rivalId).toBe(faction.id);
    }
  });

  it("share each sector in a stable way", () => {
    const owners = new Set<string>();
    for (let index = 0; index < 400; index += 1) {
      const location = {
        sector: { x: index % 5, y: 0, z: 0 },
        localX: ((index * 7919) % 240_000) - 120_000,
        localY: ((index * 104_729) % 240_000) - 120_000,
        localZ: ((index * 1_299_709) % 240_000) - 120_000,
      };
      const faction = controllingFaction(location);
      expect(controllingFaction({ ...location })).toBe(faction);
      if (location.sector.x === 0) owners.add(faction.id);
    }
    expect(owners.size).toBeGreaterThan(1);
  });

  it("change pay with the reputation level", () => {
    expect(
      [-1000, -499, -99, 0, 99, 100, 499, 500].map((points) => standing(points).level),
    ).toEqual([
      "hostile",
      "unfriendly",
      "neutral",
      "neutral",
      "neutral",
      "friendly",
      "friendly",
      "allied",
    ]);
    expect(adjustedPay("1000", 0)).toBe("1000");
    expect(adjustedPay("1000", 500)).toBe("1100");
    expect(adjustedPay("1000", -1000)).toBe("800");
  });
});

const databaseUrl = process.env.DATABASE_URL;
const integration = databaseUrl ? describe : describe.skip;

integration("reputation", () => {
  const databaseName = "factions_" + randomUUID().replaceAll("-", "");
  const admin = databaseUrl ? postgres(databaseUrl, { max: 1, onnotice: () => undefined }) : null;
  let app: ReturnType<typeof createApplication>;
  let sql: Sql;
  let ships: PersonalShipService;
  let storage: PlayerStorageService;
  let inventory: InventoryService;
  let trade: TradeService;
  let missions: MissionService;
  let service: FactionService;

  async function createPlayer() {
    const playerId = randomUUID();
    const shipId = (await ships.get(playerId)).id;
    const travel = app.modules.resolve<TravelService>("navigation.travel");
    const home: SystemLocation = (await travel.overview(playerId)).ships[0]!.location;
    return { playerId, shipId, faction: controllingFaction(home) };
  }
  const points = async (playerId: string) =>
    Object.fromEntries(await service.reputations(playerId));
  const setPoints = (playerId: string, factionId: string, value: number) =>
    sql`INSERT INTO player_reputations (player_id, faction_id, points)
      VALUES (${playerId}, ${factionId}, ${value})
      ON CONFLICT (player_id, faction_id) DO UPDATE SET points = excluded.points`;
  const offers = async (playerId: string) =>
    (await missions.overview(playerId)).stations[0]!.offers;
  const hold = async (playerId: string) =>
    (await storage.list(playerId, (await ships.overview(playerId)).ships))[1]!;
  const add = async (playerId: string, itemId: string, quantity: number) =>
    inventory.add(
      (await hold(playerId)).id,
      { type: "player", id: playerId },
      itemId,
      quantity,
      randomUUID(),
    );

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
    ships = app.modules.resolve<PersonalShipService>("ships.personal");
    storage = app.modules.resolve<PlayerStorageService>("inventory.storage");
    inventory = app.modules.resolve<InventoryService>("inventory.service");
    trade = app.modules.resolve<TradeService>("market.trade");
    missions = app.modules.resolve<MissionService>("missions.service");
    service = app.modules.resolve<FactionService>("factions.service");
  });

  afterAll(async () => {
    await app?.close();
    await admin?.unsafe("DROP DATABASE IF EXISTS " + databaseName + " WITH (FORCE)");
    await admin?.end({ timeout: 5 });
  });

  it("requires a session", async () => {
    const { port } = app.server.address() as AddressInfo;
    expect((await fetch(`http://127.0.0.1:${port}/api/factions`)).status).toBe(401);
  });

  it("starts neutral and assigns every inhabited system to one faction", async () => {
    const { playerId } = await createPlayer();
    const overview = await service.overview(playerId);
    expect(overview.factions).toHaveLength(factions.length);
    expect(overview.factions.every((entry) => entry.level === "neutral")).toBe(true);
    const ids = overview.factions.flatMap((entry) => entry.systems.map((system) => system.id));
    expect(ids.length).toBeGreaterThan(0);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("counts a completed mission once and also affects ally and rival", async () => {
    const { playerId, shipId, faction } = await createPlayer();
    const offer = (await offers(playerId)).find((entry) => entry.type === "collect")!;
    await missions.accept(playerId, offer.key, shipId);
    const [row] = await sql<Array<{ id: string; item_id: string }>>`SELECT id, item_id
      FROM missions WHERE player_id = ${playerId}`;
    await add(playerId, row!.item_id, offer.quantity);
    await Promise.all([missions.complete(playerId, row!.id), missions.complete(playerId, row!.id)]);
    expect(await points(playerId)).toEqual(Object.fromEntries(missionEffects(faction.id)));
  });

  it("lowers the reputation once when a mission is cancelled", async () => {
    const { playerId, shipId, faction } = await createPlayer();
    await missions.accept(playerId, (await offers(playerId))[0]!.key, shipId);
    const { id } = (await missions.overview(playerId)).missions[0]!;
    await setPoints(playerId, faction.id, 5 - reputationConfig.limit);
    await Promise.all([missions.cancel(playerId, id), missions.cancel(playerId, id)]);
    // The lower limit holds.
    expect(await points(playerId)).toEqual({ [faction.id]: -reputationConfig.limit });
  });

  it("rewards sales once per key and pays by reputation", async () => {
    const { playerId, faction } = await createPlayer();
    const itemId = "resource.crystal";
    const price = async () =>
      Number((await trade.overview(playerId)).stations[0]!.purchasePrices[itemId]);
    const neutral = await price();
    await setPoints(playerId, faction.id, 500);
    const allied = await price();
    expect(Math.abs(allied - neutral * 1.1)).toBeLessThanOrEqual(1);
    // Ten units lower the price a little.
    const good = (await trade.overview(playerId)).stations[0]!.region!.goods.find(
      (entry) => entry.itemId === itemId,
    )!;
    const paid = Number(marketPrice(good.purchaseBase, good.stock + 10, good.target)) * 10;
    await add(playerId, itemId, 10);
    const container = await hold(playerId);
    const before = BigInt((await trade.overview(playerId)).balanceMinorUnits);
    const sale = {
      playerId,
      stationId: (await trade.overview(playerId)).stations[0]!.id,
      containerId: container.id,
      stackId: container.stacks[0]!.id,
      quantity: 10,
      idempotencyKey: randomUUID(),
    };
    await Promise.all([trade.sellToStation(sale), trade.sellToStation(sale)]);
    expect(BigInt((await trade.overview(playerId)).balanceMinorUnits) - before).toBe(BigInt(paid));
    expect(await points(playerId)).toEqual({
      [faction.id]: 500 + Math.floor(paid / reputationConfig.saleMinorUnitsPerPoint),
    });
  });

  it("gives the better paid mission only to trusted players", async () => {
    const { playerId, shipId, faction } = await createPlayer();
    await setPoints(playerId, faction.id, reputationConfig.trustedFrom);
    const special = (await offers(playerId)).find((entry) => entry.trustedOnly)!;
    expect(special).toBeDefined();
    await setPoints(playerId, faction.id, reputationConfig.trustedFrom - 1);
    expect((await offers(playerId)).some((entry) => entry.trustedOnly)).toBe(false);
    await expect(missions.accept(playerId, special.key, shipId)).rejects.toMatchObject({
      code: "MISSION_EXPIRED",
    });
  });
});
