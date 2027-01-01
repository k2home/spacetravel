import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import postgres, { type Sql } from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { hashPassword } from "../src/server/accounts/crypto.js";
import { createApplication } from "../src/server/app.js";
import { baseConfig, baseCosts, moduleCosts, produce } from "../src/server/bases/rules.js";
import { buildValue } from "../src/server/bases/sale.js";
import { BaseService, sitesOf } from "../src/server/bases/service.js";
import { recipes } from "../src/server/crafting/recipes.js";
import { salvagePrice } from "../src/server/crews/salvage.js";
import { CrewService } from "../src/server/crews/service.js";
import type { MoneyService } from "../src/server/economy/service.js";
import type { InventoryService } from "../src/server/inventory/service.js";
import type { PlayerStorageService } from "../src/server/inventory/storage.js";
import { tradeConfig, type TradeService } from "../src/server/market/trade.js";
import { toLocation, type TravelService } from "../src/server/navigation/travel.js";
import { runMigrations } from "../src/server/persistence/migrate.js";
import { mineableResources } from "../src/server/resources/deposits.js";
import type { PersonalShipService } from "../src/server/ships/service.js";
import type { NamingService } from "../src/server/world/naming.js";
import type { StarSystem } from "../src/server/world/generator.js";
import type { GalaxyWorldService } from "../src/server/world/service.js";
import { milestonesOf, researchConfig } from "../src/server/research/network.js";
import { planetTrait, traitConfig, type PlanetTrait } from "../src/server/world/traits.js";
import {
  costOfRuns,
  firstBaseSteps,
  missingFor,
  type Bases,
} from "../src/client/views/basesModel.js";

const hour = 3_600_000;

describe("base rules", () => {
  const input = {
    fromMs: 0,
    toMs: 10.5 * hour,
    extractorsReadyMs: [0],
    unitsPerHour: 12,
    hourlyCost: 600n,
    balance: 1_000_000n,
  };

  it("produce for full hours that are paid for", () => {
    expect(produce(input)).toEqual({ units: 120, cost: 6_000n, settledMs: 10 * hour });
    expect(produce({ ...input, balance: 1_799n })).toEqual({
      units: 24,
      cost: 1_200n,
      settledMs: 10 * hour,
    });
    expect(produce({ ...input, toMs: hour - 1 })).toEqual({ units: 0, cost: 0n, settledMs: 0 });
  });

  it("count an extractor from the first full hour after its completion", () => {
    expect(produce({ ...input, extractorsReadyMs: [0, 8.5 * hour] }).units).toBe(120 + 12);
  });

  it("earn less than mining by hand and more than the running costs", () => {
    for (const { resource, unitsPerHour } of Object.values(baseConfig.planets)) {
      const mined = mineableResources.find((entry) => entry.itemId === resource)!;
      expect(unitsPerHour, resource).toBeLessThan(mined.unitsPerHour);
      const lowest =
        (tradeConfig.stationPrices as Record<string, number>)[resource]! *
        (1 - tradeConfig.stationPriceSpread);
      expect(lowest * unitsPerHour, resource).toBeGreaterThan(
        baseConfig.extractorHourlyCredits * 100,
      );
    }
  });

  it("only need materials that players can make", () => {
    const costs = [...Object.values(baseCosts), ...Object.values(moduleCosts)];
    for (const id of [
      baseConfig.beaconItemId,
      ...costs.flatMap((cost) => Object.keys(cost.materials)),
    ]) {
      expect(recipes.some((recipe) => recipe.itemId === id)).toBe(true);
    }
  });

  it("are never worth more than they have cost", () => {
    for (const cost of [...Object.values(baseCosts), ...Object.values(moduleCosts)]) {
      const materials = Object.entries(cost.materials).reduce(
        (sum, [itemId, quantity]) =>
          sum +
          buildValue({ credits: 0, seconds: 0, materials: { [itemId]: 1 } }) * BigInt(quantity),
        0n,
      );
      const value = buildValue(cost);
      expect(value).toBeGreaterThan(0n);
      expect(value - materials).toBeLessThan(BigInt(cost.credits * 100));
    }
  });

  it("lead to the first own base step by step", () => {
    const cost = (quantity: number) => ({
      creditsMinorUnits: "500",
      seconds: 1,
      materials: [{ itemId: "plate", name: "P", quantity }],
    });
    const stack = (itemId: string) => ({ id: itemId, itemId, name: itemId, quantity: 5 });
    const data = {
      planets: [],
      nearby: [],
      containers: [],
      costs: { surface: cost(5), orbital: cost(9) },
      beaconItemId: "beacon",
      balanceMinorUnits: "600",
      lowestFeeMinorUnits: "700",
    } as unknown as Bases;
    const done = (changes: Partial<Record<keyof Bases, unknown>>) =>
      firstBaseSteps({ ...data, ...changes } as Bases)
        ?.filter((step) => step.done)
        .map((step) => step.id);
    const hold = (...items: string[]) => [{ shipId: "s", stacks: items.map(stack) }];
    expect(done({})).toEqual([]);
    expect(done({ balanceMinorUnits: "700", containers: hold("beacon") })).toEqual([
      "credits",
      "beacon",
    ]);
    const planet = (modules: string[], freeSites = [{ id: "1", kind: "surface" }]) => ({
      owner: { type: "player" },
      status: "owned",
      freeSites,
      bases: modules.length
        ? [{ modules: modules.map((kind) => ({ kind, completed: true })) }]
        : [],
    });
    const claimed = ["credits", "beacon", "planet", "claim"];
    expect(done({ planets: [planet([])] })).toEqual(claimed);
    expect(done({ planets: [planet([])], containers: hold("plate") })).toEqual([
      ...claimed,
      "materials",
    ]);
    // A station in orbit needs more.
    const gas = planet([], [{ id: "orbit-1", kind: "orbital" }]);
    expect(done({ planets: [gas], containers: hold("plate") })).toEqual(claimed);
    expect(done({ planets: [planet(["core"])] })).toEqual([...claimed, "materials", "build"]);
    expect(done({ planets: [planet(["core", "extractor"])] })).toBeUndefined();
    const crew = { ...planet(["core", "extractor"]), owner: { type: "crew" } };
    expect(done({ planets: [crew] })).toEqual([]);
  });

  it("name what is missing", () => {
    const cost = {
      creditsMinorUnits: "500",
      seconds: 1,
      materials: [{ itemId: "a", name: "A", quantity: 5 }],
    };
    const hold = [2, 1].map((quantity) => ({ id: "s", itemId: "a", name: "A", quantity }));
    expect(missingFor(cost, hold, "499")).toEqual({
      materials: [{ name: "A", quantity: 2 }],
      money: true,
    });
    expect(costOfRuns(cost, 3)).toEqual({
      creditsMinorUnits: "1500",
      seconds: 3,
      materials: [{ itemId: "a", name: "A", quantity: 15 }],
    });
  });
});

const databaseUrl = process.env.DATABASE_URL;

describe.skipIf(!databaseUrl)("bases", () => {
  const admin = databaseUrl ? postgres(databaseUrl, { max: 1 }) : null;
  const databaseName = "bases_" + randomUUID().replaceAll("-", "");
  let app: ReturnType<typeof createApplication>;
  let baseUrl: string;
  let sql: Sql;
  let galaxy: GalaxyWorldService;
  let ships: PersonalShipService;
  let storage: PlayerStorageService;
  let inventory: InventoryService;
  let trade: TradeService;
  let travel: TravelService;
  let bases: BaseService;
  let crews: CrewService;
  let clock: Date;
  const sector = { x: 0, y: 0, z: 0 };
  const used = new Set<string>();

  /** Every test takes its own system, since planets are shared by all players. */
  function nextSystem(condition: (system: StarSystem) => boolean = () => true) {
    const system = galaxy
      .previewSector(sector)
      .systems.find(
        (entry) =>
          !used.has(entry.id) && entry.npcPresence && entry.planets.length > 1 && condition(entry),
      );
    if (!system) throw new Error("No matching system found");
    used.add(system.id);
    return system;
  }
  /** Special planets would change the numbers, so only tests about them use one. */
  const plain = (planet: StarSystem["planets"][number]) =>
    planet.type === "rocky" && !planetTrait(planet);
  const rocky = (system: StarSystem) => system.planets.some(plain);
  const research = (playerId: string, technology: string, level: number) =>
    sql`INSERT INTO player_research
      (player_id, technology, level, idempotency_key, started_at, finishes_at, completed)
      VALUES (${playerId}::uuid, ${technology}, ${level}, ${randomUUID()}, now(), now(), true)`;
  const holdOf = async (playerId: string) =>
    (await storage.list(playerId, (await ships.overview(playerId)).ships)).find(
      (entry) => entry.ownerType === "ship",
    )!;
  const count = async (playerId: string, itemId: string) =>
    (await holdOf(playerId)).stacks
      .filter((stack) => stack.itemId === itemId)
      .reduce((sum, stack) => sum + stack.quantity, 0);
  const balance = async (playerId: string) =>
    BigInt((await trade.overview(playerId)).balanceMinorUnits);
  const pass = (seconds: number) => {
    clock = new Date(clock.getTime() + seconds * 1_000);
  };
  async function give(playerId: string, items: Readonly<Record<string, number>>) {
    const hold = await holdOf(playerId);
    for (const [itemId, quantity] of Object.entries(items)) {
      await inventory.add(
        hold.id,
        { type: "player", id: playerId },
        itemId,
        quantity,
        "test:" + randomUUID(),
      );
    }
  }
  const setBalance = (playerId: string, amount: number) => sql`UPDATE currency_accounts
    SET balance_minor_units = ${amount} WHERE owner_type = 'player' AND owner_id = ${playerId}`;
  const moveTo = (playerId: string, system: StarSystem) => sql`UPDATE ship_positions
    SET location = ${JSON.stringify(toLocation(sector, system))}::text::jsonb
    WHERE player_id = ${playerId}`;

  /** A wealthy player whose only ship is in the given system. */
  async function pilotAt(system: StarSystem, items: Record<string, number> = {}) {
    const playerId = randomUUID();
    await trade.overview(playerId);
    await travel.overview(playerId);
    await moveTo(playerId, system);
    await setBalance(playerId, 10_000_000);
    await give(playerId, { [baseConfig.beaconItemId]: 1, ...items });
    return { playerId, shipId: (await ships.overview(playerId)).ships[0]!.id };
  }
  async function settled(system: StarSystem, accept = plain) {
    const planet = system.planets.find(accept)!;
    const pilot = await pilotAt(system, baseCosts.surface.materials);
    await bases.claim(pilot.playerId, pilot.shipId, planet.id);
    pass(baseConfig.claimSeconds);
    const site = sitesOf({ ...planet, moonIndex: null })[0]!;
    const build = (target = site.id) =>
      bases.build(pilot.playerId, {
        shipId: pilot.shipId,
        planetId: planet.id,
        site: target,
        name: " Neu  Hafen ",
      });
    return { ...pilot, planet, site, build };
  }
  const only = async (playerId: string) =>
    (await bases.overview(playerId)).planets.flatMap((planet) => planet.bases)[0]!;
  async function withBase(system: StarSystem, accept = plain) {
    const owner = await settled(system, accept);
    await owner.build();
    pass(baseCosts.surface.seconds);
    return { ...owner, baseId: (await only(owner.playerId)).id };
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
    });
    await app.listen();
    baseUrl = "http://127.0.0.1:" + (app.server.address() as AddressInfo).port;
    sql = app.modules.resolve<Sql>("persistence.client");
    galaxy = app.modules.resolve<GalaxyWorldService>("world.galaxy");
    ships = app.modules.resolve<PersonalShipService>("ships.personal");
    storage = app.modules.resolve<PlayerStorageService>("inventory.storage");
    inventory = app.modules.resolve<InventoryService>("inventory.service");
    trade = app.modules.resolve<TradeService>("market.trade");
    travel = app.modules.resolve<TravelService>("navigation.travel");
    // This clock runs ahead of the server's, so its background job finds nothing due.
    const money = app.modules.resolve<MoneyService>("money.service");
    crews = new CrewService(sql, money, trade, inventory, () => clock);
    bases = new BaseService(
      sql,
      galaxy,
      ships,
      travel,
      storage,
      inventory,
      trade,
      money,
      crews,
      app.modules.resolve("factions.service"),
      () => clock,
    );
  });
  beforeEach(() => {
    clock = new Date(Date.now() + 60 * 24 * hour);
  });

  afterAll(async () => {
    await app?.close();
    await admin?.unsafe("DROP DATABASE IF EXISTS " + databaseName + " WITH (FORCE)");
    await admin?.end({ timeout: 5 });
  });

  it("belong to exactly one of several simultaneous claimants", async () => {
    const system = nextSystem();
    const planet = system.planets[0]!;
    const pilots = await Promise.all([pilotAt(system), pilotAt(system), pilotAt(system)]);
    const results = await Promise.allSettled(
      pilots.flatMap(({ playerId, shipId }) => [
        bases.claim(playerId, shipId, planet.id),
        bases.claim(playerId, shipId, planet.id),
      ]),
    );
    const winner = results.findIndex((result) => result.status === "fulfilled");
    const { playerId, shipId } = pilots[Math.floor(winner / 2)]!;
    const fee = BigInt(baseConfig.planets[planet.type].claimCredits * 100);
    for (const pilot of pilots) {
      const won = pilot.playerId === playerId;
      expect(await balance(pilot.playerId)).toBe(10_000_000n - (won ? fee : 0n));
      expect(await count(pilot.playerId, baseConfig.beaconItemId)).toBe(won ? 0 : 1);
    }
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(2);
    // Reserved is not owned yet, and only one reservation at a time is possible.
    expect((await bases.overview(playerId)).planets).toMatchObject([{ status: "reserved" }]);
    await give(playerId, { [baseConfig.beaconItemId]: 1 });
    await expect(bases.claim(playerId, shipId, system.planets[1]!.id)).rejects.toMatchObject({
      code: "CLAIM_LIMIT",
    });
    pass(baseConfig.claimSeconds);
    expect((await bases.overview(playerId)).planets).toMatchObject([
      { status: "owned", planetId: planet.id },
    ]);
    const feed = await galaxy.getNotificationFeed(playerId, 5);
    expect(feed.notifications).toMatchObject([
      { type: "claim.completed", systemName: system.name, orbit: planet.orbitalIndex + 1 },
    ]);
    const other = pilots.find((pilot) => pilot.playerId !== playerId)!;
    const { nearby } = await bases.overview(other.playerId);
    expect(nearby[0]!.planets.find((entry) => entry.planetId === planet.id)!.claim).toMatchObject({
      status: "owned",
    });
  });

  it("need a beacon, money and a ship on site", async () => {
    const [system, elsewhere] = [nextSystem(), nextSystem()];
    const planet = system.planets[0]!;
    const { playerId, shipId } = await pilotAt(system);
    await expect(bases.claim(playerId, shipId, elsewhere.planets[0]!.id)).rejects.toMatchObject({
      code: "SHIP_NOT_PRESENT",
    });
    await setBalance(playerId, 5);
    await expect(bases.claim(playerId, shipId, planet.id)).rejects.toMatchObject({
      code: "INSUFFICIENT_FUNDS",
    });
    expect(await count(playerId, baseConfig.beaconItemId)).toBe(1);
    await setBalance(playerId, 10_000_000);
    await moveTo(playerId, elsewhere);
    await expect(bases.claim(playerId, shipId, planet.id)).rejects.toMatchObject({
      code: "SHIP_NOT_PRESENT",
    });
    await bases.claim(playerId, shipId, elsewhere.planets[0]!.id);
    pass(baseConfig.claimSeconds);
    await expect(bases.claim(playerId, shipId, elsewhere.planets[1]!.id)).rejects.toMatchObject({
      code: "INSUFFICIENT_ITEMS",
    });
    expect((await bases.overview(playerId)).planets).toHaveLength(1);
  });

  it("are not won by a ship that leaves, but the fee comes back once", async () => {
    const system = nextSystem();
    const { playerId, shipId } = await pilotAt(system);
    await bases.claim(playerId, shipId, system.planets[0]!.id);
    const departure = new Date(clock.getTime() + 60_000).toISOString();
    await sql`INSERT INTO ship_trips (id, idempotency_key, request_fingerprint, ship_id, player_id,
        origin, destination, route, graph_revision, fuel_reserved, status, started_at, arrives_at,
        finished_at)
      VALUES (${randomUUID()}::uuid, ${randomUUID()}, 'test', ${shipId}, ${playerId}, '{}'::jsonb,
        '{}'::jsonb, '{}'::jsonb, 'test', 0, 'completed', ${departure}, ${departure}, ${departure})`;
    pass(baseConfig.claimSeconds);
    await Promise.all([bases.settle(playerId), bases.settle(playerId), bases.settle(playerId)]);
    expect((await bases.overview(playerId)).planets).toEqual([]);
    expect(await balance(playerId)).toBe(10_000_000n);
    expect(await count(playerId, baseConfig.beaconItemId)).toBe(0);
    const { notifications } = await galaxy.getNotificationFeed(playerId, 5);
    expect(notifications.map((entry) => entry.type)).toEqual(["claim.failed"]);
  });

  it("are built once for each site from materials on board", async () => {
    const { playerId, shipId, planet, site, build } = await settled(nextSystem(rocky));
    const before = await balance(playerId);
    await expect(build("orbit-9")).rejects.toMatchObject({ code: "SITE_NOT_FOUND" });
    await Promise.all([build(), build()]);
    expect(await balance(playerId)).toBe(before - BigInt(baseCosts.surface.credits * 100));
    for (const itemId of Object.keys(baseCosts.surface.materials)) {
      expect(await count(playerId, itemId)).toBe(0);
    }
    const [own] = (await bases.overview(playerId)).planets;
    expect(own!.freeSites.map((entry) => entry.id)).not.toContain(site.id);
    expect(own!.bases).toMatchObject([
      { name: "Neu Hafen", capacityUnits: 0, modules: [{ kind: "core", completed: false }] },
    ]);
    await expect(build("orbit-1")).rejects.toMatchObject({ code: "INSUFFICIENT_ITEMS" });
    const baseId = own!.bases[0]!.id;
    const extension = { id: randomUUID(), shipId, baseId, kind: "storage" };
    await expect(bases.extend(playerId, extension)).rejects.toMatchObject({ code: "BASE_BUSY" });
    pass(baseCosts.surface.seconds);
    expect((await only(playerId)).capacityUnits).toBe(baseConfig.coreStorageUnits);

    // Nobody else can build here or touch the base.
    const stranger = await pilotAt(nextSystem(), baseCosts.surface.materials);
    await expect(
      bases.build(stranger.playerId, {
        shipId: stranger.shipId,
        planetId: planet.id,
        site: "orbit-1",
        name: "Fremd",
      }),
    ).rejects.toMatchObject({ code: "PLANET_NOT_FOUND" });
    await expect(bases.rename(stranger.playerId, baseId, "Fremd")).rejects.toMatchObject({
      code: "BASE_NOT_FOUND",
    });
    await expect(bases.setOperating(stranger.playerId, baseId, false)).rejects.toMatchObject({
      code: "BASE_NOT_FOUND",
    });

    await give(playerId, moduleCosts.storage.materials);
    await Promise.all([bases.extend(playerId, extension), bases.extend(playerId, extension)]);
    pass(moduleCosts.storage.seconds);
    expect((await only(playerId)).capacityUnits).toBe(
      baseConfig.coreStorageUnits + baseConfig.storageModuleUnits,
    );
    expect((await only(playerId)).modules).toHaveLength(2);
  });

  it("hold goods that only a ship on site can move", async () => {
    const system = nextSystem(rocky);
    const { playerId, baseId } = await withBase(system);
    await give(playerId, { "resource.crystal": 9 });
    const hold = await holdOf(playerId);
    const stack = hold.stacks.find((entry) => entry.itemId === "resource.crystal")!;
    const goods = (stackId: string, quantity: number) => ({
      id: randomUUID(),
      baseId,
      containerId: hold.id,
      stackId,
      quantity,
    });
    const input = goods(stack.id, 7);
    await Promise.all([bases.store(playerId, input), bases.store(playerId, input)]);
    const [stored] = (await only(playerId)).stacks;
    expect(stored).toMatchObject({ quantity: 7 });
    expect(await count(playerId, "resource.crystal")).toBe(2);
    // The general inventory must not lead around the rule about the location.
    await expect(
      inventory.transfer(
        (await only(playerId)).containerId,
        hold.id,
        { type: "player", id: playerId },
        stored!.id,
        1,
        randomUUID(),
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await moveTo(playerId, nextSystem());
    await expect(bases.take(playerId, goods(stored!.id, 1))).rejects.toMatchObject({
      code: "SHIP_NOT_PRESENT",
    });
    await moveTo(playerId, system);
    await bases.take(playerId, goods(stored!.id, 7));
    expect(await count(playerId, "resource.crystal")).toBe(9);
  });

  it("produce while nobody is online, for money and until the storage is full", async () => {
    const { playerId, shipId, baseId } = await withBase(nextSystem(rocky));
    await give(playerId, moduleCosts.extractor.materials);
    await bases.extend(playerId, { id: randomUUID(), shipId, baseId, kind: "extractor" });
    pass(moduleCosts.extractor.seconds);
    const { resource, unitsPerHour } = baseConfig.planets.rocky;
    const costs = BigInt(baseConfig.extractorHourlyCredits * 100);
    const before = await balance(playerId);
    const stock = async () => (await only(playerId)).stacks[0]?.quantity ?? 0;
    expect(await stock()).toBe(0);
    // The hours start with the base, so the first one of the extractor may still be running.
    pass(4 * 3_600);
    await Promise.all([bases.settle(), bases.settle(playerId), bases.settle(playerId)]);
    const produced = await stock();
    expect(produced % unitsPerHour).toBe(0);
    expect([3, 4]).toContain(produced / unitsPerHour);
    expect(before - (await balance(playerId))).toBe(costs * BigInt(produced / unitsPerHour));
    expect((await only(playerId)).stacks[0]!.itemId).toBe(resource);

    await bases.setOperating(playerId, baseId, false);
    const resting = await balance(playerId);
    pass(48 * 3_600);
    expect(await stock()).toBe(produced);
    await bases.setOperating(playerId, baseId, true);
    pass(2 * 3_600);
    expect(await stock()).toBe(produced + 2 * unitsPerHour);
    expect(resting - (await balance(playerId))).toBe(2n * costs);

    // Without money the base rests. That time is not made up for later.
    await setBalance(playerId, 100);
    pass(10 * 3_600);
    expect(await stock()).toBe(produced + 2 * unitsPerHour);
    expect(await balance(playerId)).toBe(100n);
    await setBalance(playerId, 10_000_000);
    expect(await stock()).toBe(produced + 2 * unitsPerHour);

    pass(400 * 24 * 3_600);
    const full = await only(playerId);
    expect(full.usedUnits).toBe(full.capacityUnits);
    const rest = await balance(playerId);
    pass(24 * 3_600);
    await bases.settle(playerId);
    expect(await balance(playerId)).toBe(rest);
  });

  /** Puts goods straight into the storage of a base. */
  async function stock(baseId: string, itemId: string, quantity: number) {
    await sql`INSERT INTO inventory_stacks
      (id, container_id, item_id, definition_version, quantity, attributes)
      SELECT gen_random_uuid(), id, ${itemId}, 1, ${quantity}, '{}'::jsonb
      FROM inventory_containers WHERE owner_type = 'base' AND owner_id = ${baseId}`;
  }
  async function extendWith(
    owner: { playerId: string; shipId: string; baseId: string },
    kind: "storage" | "factory",
  ) {
    const { playerId, shipId, baseId } = owner;
    await give(playerId, moduleCosts[kind].materials);
    await bases.extend(playerId, { id: randomUUID(), shipId, baseId, kind });
    pass(moduleCosts[kind].seconds);
    await bases.settle(playerId);
  }

  it("give the first founder the right to name an uninhabited system", async () => {
    const wild = Array.from({ length: 9 }, (_, x) => ({ x, y: 0, z: 0 }))
      .flatMap((place) => galaxy.previewSector(place).systems.map((system) => ({ place, system })))
      .find(({ system }) => !system.npcPresence && rocky(system))!;
    const naming = app.modules.resolve<NamingService>("world.naming");
    bases.founded = (tx, playerId, location) => naming.founded(tx, playerId, location);
    const materials = baseCosts.surface.materials;
    const pilot = await pilotAt(wild.system, materials);
    await sql`UPDATE ship_positions SET location = ${JSON.stringify(
      toLocation(wild.place, wild.system),
    )}::text::jsonb WHERE player_id = ${pilot.playerId}`;
    await galaxy.discoverSystem(wild.place, wild.system.id, pilot.playerId);
    const planet = wild.system.planets.find((entry) => entry.type === "rocky")!;
    await bases.claim(pilot.playerId, pilot.shipId, planet.id);
    pass(baseConfig.claimSeconds);
    expect((await naming.pending(pilot.playerId)).systems).toEqual([]);
    await bases.build(pilot.playerId, {
      shipId: pilot.shipId,
      planetId: planet.id,
      site: sitesOf({ ...planet, moonIndex: null })[0]!.id,
      name: "Vorposten",
    });
    const [offer] = (await naming.pending(pilot.playerId)).systems;
    expect(offer).toMatchObject({ systemId: wild.system.id });
    await naming.choose(pilot.playerId, wild.system.id, offer!.suggestions[0]!);
    expect((await bases.overview(pilot.playerId)).planets[0]!.systemName).toBe(
      offer!.suggestions[0],
    );
  });

  it("profit from special planets", async () => {
    const on = async (trait: PlanetTrait) => {
      // The system itself does not matter, so one of the few special planets is enough.
      const special = (planet: StarSystem["planets"][number]) =>
        planet.type === "rocky" && planetTrait(planet) === trait;
      const owner = await withBase(
        nextSystem((system) => system.planets.some(special)),
        special,
      );
      expect((await bases.overview(owner.playerId)).planets[0]).toMatchObject({ trait });
      return owner;
    };
    const { playerId, shipId, baseId } = await on("volcanic");
    await give(playerId, moduleCosts.extractor.materials);
    await bases.extend(playerId, { id: randomUUID(), shipId, baseId, kind: "extractor" });
    pass(moduleCosts.extractor.seconds);
    const { unitsPerHour } = baseConfig.planets.rocky;
    const yielded = unitsPerHour * traitConfig.volcanic.baseYieldFactor;
    expect((await only(playerId)).production).toMatchObject({ unitsPerHour: yielded });
    pass(5 * 3_600);
    expect((await only(playerId)).stacks[0]!.quantity % yielded).toBe(0);
  });

  it("grow with the research of their owner", async () => {
    const { playerId, baseId, planet } = await withBase(nextSystem(rocky));
    const { every, baseModules, orbitalSites } = researchConfig.milestones;
    const view = async () => (await bases.overview(playerId)).planets[0]!;
    const before = await view();
    expect(before.maxModules).toBe(baseConfig.maxModules);
    await research(playerId, "construction", every);
    await research(playerId, "geology", every - 1);
    expect(await view()).toMatchObject({ maxModules: baseConfig.maxModules + baseModules });
    expect((await view()).freeSites).toEqual(before.freeSites);
    await research(playerId, "geology", 2 * every);
    const { freeSites } = await view();
    expect(milestonesOf(2 * every)).toBe(2);
    expect(freeSites).toHaveLength(before.freeSites.length + 2 * orbitalSites);

    // Everybody sees what stands on a planet, but only the owner manages it.
    const other = randomUUID();
    const seen = (viewer: string) => bases.onPlanet(viewer, planet.id);
    expect((await seen(playerId)).bases).toMatchObject([
      { id: baseId, own: true, kind: "surface", modules: [{ kind: "core", completed: true }] },
    ]);
    expect((await seen(other)).bases).toMatchObject([{ id: baseId, own: false }]);
  });

  it("make goods from their own storage without a ship on site", async () => {
    const owner = await withBase(nextSystem(rocky));
    const { playerId, baseId } = owner;
    const recipe = recipes.find((entry) => entry.id === "metal-plate")!;
    const job = () => ({ id: randomUUID(), baseId, recipeId: recipe.id, runs: 3 });
    await stock(baseId, "resource.iron-ore", 40);
    await expect(bases.produce(playerId, job())).rejects.toMatchObject({
      code: "MODULE_REQUIRED",
    });
    await extendWith(owner, "factory");
    await moveTo(playerId, nextSystem());
    const before = await balance(playerId);
    const first = job();
    await Promise.all([bases.produce(playerId, first), bases.produce(playerId, first)]);
    await expect(bases.produce(playerId, job())).rejects.toMatchObject({ code: "BASE_BUSY" });
    const base = await only(playerId);
    expect(base.jobs).toMatchObject([{ quantity: 3, delivered: 0 }]);
    expect(base.stacks).toMatchObject([{ itemId: "resource.iron-ore", quantity: 25 }]);
    const fee = BigInt(
      Math.ceil((baseConfig.factoryHourlyCredits * 100 * recipe.seconds * 3) / 3_600),
    );
    expect(before - (await balance(playerId))).toBe(fee);
    const factory = base.modules.find((module) => module.kind === "factory")!;
    await expect(bases.demolish(playerId, baseId, factory.id)).rejects.toMatchObject({
      code: "BASE_BUSY",
    });

    pass(recipe.seconds * 3);
    await Promise.all([bases.settle(), bases.settle(playerId)]);
    const done = await only(playerId);
    expect(done.jobs).toEqual([]);
    expect(done.stacks.find((entry) => entry.itemId === recipe.itemId)!.quantity).toBe(3);
    const { notifications } = await galaxy.getNotificationFeed(playerId, 3);
    expect(notifications[0]).toMatchObject({
      type: "production.finished",
      baseName: "Neu Hafen",
      quantity: 3,
    });
    await bases.produce(playerId, first);
    expect((await only(playerId)).jobs).toEqual([]);

    await expect(
      bases.produce(playerId, { ...job(), recipeId: "titanium-alloy" }),
    ).rejects.toMatchObject({ code: "INSUFFICIENT_ITEMS" });
    await setBalance(playerId, 0);
    await expect(bases.produce(playerId, job())).rejects.toMatchObject({
      code: "INSUFFICIENT_FUNDS",
    });
    expect(
      (await only(playerId)).stacks.find((entry) => entry.itemId === "resource.iron-ore")!.quantity,
    ).toBe(25);
    const stranger = await pilotAt(nextSystem());
    await expect(bases.produce(stranger.playerId, job())).rejects.toMatchObject({
      code: "BASE_NOT_FOUND",
    });
    await expect(bases.demolish(stranger.playerId, baseId, factory.id)).rejects.toMatchObject({
      code: "BASE_NOT_FOUND",
    });
  });

  it("keep finished goods until the storage has room", async () => {
    const owner = await withBase(nextSystem(rocky));
    const { playerId, baseId } = owner;
    await extendWith(owner, "factory");
    await stock(baseId, "resource.iron-ore", 15);
    // A single factory takes one of several simultaneous jobs.
    const results = await Promise.allSettled(
      [1, 2, 3].map(() =>
        bases.produce(playerId, { id: randomUUID(), baseId, recipeId: "metal-plate", runs: 1 }),
      ),
    );
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    await sql`DELETE FROM inventory_stacks WHERE item_id = 'resource.iron-ore' AND container_id =
      (SELECT id FROM inventory_containers WHERE owner_type = 'base' AND owner_id = ${baseId})`;
    const { capacityUnits } = await only(playerId);
    // Beacons weigh exactly one cargo unit each.
    await stock(baseId, baseConfig.beaconItemId, capacityUnits);
    pass(3_600);
    expect((await only(playerId)).jobs).toMatchObject([{ delivered: 0 }]);
    await sql`UPDATE inventory_stacks SET quantity = quantity - 1
      WHERE item_id = ${baseConfig.beaconItemId} AND container_id =
        (SELECT id FROM inventory_containers WHERE owner_type = 'base' AND owner_id = ${baseId})`;
    const base = await only(playerId);
    expect(base.jobs).toEqual([]);
    expect(base.stacks.some((entry) => entry.itemId === "component.metal-plate")).toBe(true);
  });

  it("lose a module only if the storage still holds everything", async () => {
    const owner = await withBase(nextSystem(rocky));
    const { playerId, baseId } = owner;
    await extendWith(owner, "storage");
    const { modules } = await only(playerId);
    const [core, storageModule] = ["core", "storage"].map(
      (kind) => modules.find((module) => module.kind === kind)!.id,
    ) as [string, string];
    await expect(bases.demolish(playerId, baseId, core)).rejects.toMatchObject({
      code: "MODULE_REQUIRED",
    });
    await stock(baseId, baseConfig.beaconItemId, baseConfig.coreStorageUnits + 1);
    await expect(bases.demolish(playerId, baseId, storageModule)).rejects.toMatchObject({
      code: "CAPACITY_EXCEEDED",
    });
    await sql`UPDATE inventory_stacks SET quantity = ${baseConfig.coreStorageUnits}
      WHERE item_id = ${baseConfig.beaconItemId} AND container_id =
        (SELECT id FROM inventory_containers WHERE owner_type = 'base' AND owner_id = ${baseId})`;
    await Promise.all([
      bases.demolish(playerId, baseId, storageModule),
      bases.demolish(playerId, baseId, storageModule),
    ]);
    const base = await only(playerId);
    expect(base.capacityUnits).toBe(baseConfig.coreStorageUnits);
    expect(base.modules).toHaveLength(1);
  });

  it("have a limited number of modules", async () => {
    const { playerId, shipId, baseId } = await withBase(nextSystem(rocky));
    for (let index = 0; index < baseConfig.maxModules; index += 1) {
      await give(playerId, moduleCosts.storage.materials);
      await bases.extend(playerId, { id: randomUUID(), shipId, baseId, kind: "storage" });
      pass(moduleCosts.storage.seconds);
    }
    await expect(
      bases.extend(playerId, { id: randomUUID(), shipId, baseId, kind: "storage" }),
    ).rejects.toMatchObject({ code: "MODULE_LIMIT" });
    await expect(
      bases.extend(playerId, { id: randomUUID(), shipId, baseId, kind: "core" }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  /** A pilot with an account, since crews need one. */
  async function accountAt(system: StarSystem, items: Record<string, number> = {}) {
    const pilot = await pilotAt(system, items);
    await sql`INSERT INTO accounts (id, email, player_name, password_hash, status)
      VALUES (${pilot.playerId}::uuid, ${pilot.playerId + "@example.invalid"},
        ${"P" + pilot.playerId.slice(0, 12)}, 'unused', 'active')`;
    return pilot;
  }
  async function crewAt(system: StarSystem) {
    const leader = await accountAt(system, baseCosts.surface.materials);
    const member = await accountAt(system);
    await crews.found(leader.playerId, { name: "C " + randomUUID().slice(0, 8), emblem: "star" });
    const { id } = (await crews.overview(leader.playerId)).crew!;
    await crews.apply(member.playerId, id);
    await crews.invite(leader.playerId, member.playerId);
    await crews.deposit(leader.playerId, randomUUID(), "2000000");
    const grant = async (rights: string[]) => {
      const name = "R" + randomUUID().slice(0, 8);
      const role = { name, rights, dailyLimitMinorUnits: "0", share: 1 };
      await crews.savePosition(leader.playerId, "role", null, role);
      const crew = (await crews.overview(leader.playerId)).crew!;
      const { rankId } = crew.members.find((entry) => entry.id === member.playerId)!;
      const roleId = crew.positions.find((entry) => entry.name === name)!.id;
      await crews.assign(leader.playerId, member.playerId, rankId, [roleId]);
    };
    const treasury = async () =>
      BigInt((await crews.overview(leader.playerId)).crew!.treasuryMinorUnits);
    return { id, leader, member, grant, treasury };
  }

  it("belong to a crew and follow the rights of its members", async () => {
    const system = nextSystem(rocky);
    const planet = system.planets.find((entry) => entry.type === "rocky")!;
    const { leader, member, grant, treasury } = await crewAt(system);
    const claim = () => bases.claim(member.playerId, member.shipId, planet.id, true);
    await expect(claim()).rejects.toMatchObject({ code: "CREW_FORBIDDEN" });
    await grant(["bases_build"]);
    const [wallet, before] = [await balance(member.playerId), await treasury()];
    await Promise.all([claim(), claim()]);
    const fee = BigInt(baseConfig.planets.rocky.claimCredits * 100);
    expect(await treasury()).toBe(before - fee);
    expect(await balance(member.playerId)).toBe(wallet);
    pass(baseConfig.claimSeconds);
    expect((await bases.overview(leader.playerId)).planets).toMatchObject([
      { owner: { type: "crew" }, status: "owned", rights: { build: true, operate: true } },
    ]);
    for (const { playerId } of [leader, member]) {
      const { notifications } = await galaxy.getNotificationFeed(playerId, 5);
      expect(notifications.some((entry) => entry.type === "claim.completed")).toBe(true);
    }

    // Materials come from the ship of whoever builds, the money from the treasury.
    await bases.build(leader.playerId, {
      shipId: leader.shipId,
      planetId: planet.id,
      site: sitesOf({ ...planet, moonIndex: null })[0]!.id,
      name: "Gemeinsam",
    });
    expect(await treasury()).toBe(before - fee - BigInt(baseCosts.surface.credits * 100));
    pass(baseCosts.surface.seconds);
    const base = await only(member.playerId);
    await give(member.playerId, { ...moduleCosts.extractor.materials, "resource.crystal": 4 });
    await expect(bases.setOperating(member.playerId, base.id, false)).rejects.toMatchObject({
      code: "CREW_FORBIDDEN",
    });
    const hold = await holdOf(member.playerId);
    const stack = hold.stacks.find((entry) => entry.itemId === "resource.crystal")!;
    const goods = {
      id: randomUUID(),
      baseId: base.id,
      containerId: hold.id,
      stackId: stack.id,
      quantity: 4,
    };
    await expect(bases.store(member.playerId, goods)).rejects.toMatchObject({
      code: "CREW_FORBIDDEN",
    });
    await bases.extend(member.playerId, {
      id: randomUUID(),
      shipId: member.shipId,
      baseId: base.id,
      kind: "extractor",
    });
    await grant(["storage_goods", "storage_log"]);
    await bases.store(member.playerId, goods);
    expect((await crews.overview(member.playerId)).crew!.storage.movements).toMatchObject([
      { quantity: 4, stored: true },
    ]);
    expect((await bases.overview(member.playerId)).planets[0]!.rights).toEqual({
      build: false,
      defense: false,
      operate: false,
      goods: true,
    });

    // The treasury pays for the operation, nobody else.
    pass(moduleCosts.extractor.seconds + 3 * 3_600);
    const [paid, leaderBalance] = [await treasury(), await balance(leader.playerId)];
    await bases.settle();
    const produced = (await only(leader.playerId)).stacks.find(
      (entry) => entry.itemId === baseConfig.planets.rocky.resource,
    )!.quantity;
    const hours = BigInt(produced / baseConfig.planets.rocky.unitsPerHour);
    expect(hours).toBeGreaterThan(1n);
    expect(paid - (await treasury())).toBe(hours * BigInt(baseConfig.extractorHourlyCredits * 100));
    expect(await balance(leader.playerId)).toBe(leaderBalance);

    // Leaving ends all access, the base stays with the crew.
    await crews.leave(member.playerId);
    expect((await bases.overview(member.playerId)).planets).toEqual([]);
    await expect(bases.take(member.playerId, goods)).rejects.toMatchObject({
      code: "NOT_IN_CREW",
    });
    expect((await bases.overview(leader.playerId)).planets).toHaveLength(1);
  });

  it("return the fee to the treasury and are sold with the crew", async () => {
    const [system, elsewhere] = [nextSystem(rocky), nextSystem()];
    const planet = system.planets.find((entry) => entry.type === "rocky")!;
    const { id, leader, member, treasury } = await crewAt(system);
    const before = await treasury();
    const claim = () => bases.claim(leader.playerId, leader.shipId, planet.id, true);
    await claim();
    await moveTo(leader.playerId, elsewhere);
    const departure = new Date(clock.getTime() + 60_000).toISOString();
    await sql`INSERT INTO ship_trips (id, idempotency_key, request_fingerprint, ship_id, player_id,
        origin, destination, route, graph_revision, fuel_reserved, status, started_at, arrives_at,
        finished_at)
      VALUES (${randomUUID()}::uuid, ${randomUUID()}, 'test', ${leader.shipId}, ${leader.playerId},
        '{}'::jsonb, '{}'::jsonb, '{}'::jsonb, 'test', 0, 'completed', ${departure}, ${departure},
        ${departure})`;
    pass(baseConfig.claimSeconds);
    await Promise.all([bases.settle(leader.playerId), bases.settle(), treasury()]);
    expect(await treasury()).toBe(before);
    // Returned money is no contribution of the pilot.
    expect(
      (await crews.overview(leader.playerId)).crew!.members.find(
        (entry) => entry.id === leader.playerId,
      )!.contributedMinorUnits,
    ).toBe("2000000");

    await moveTo(leader.playerId, system);
    await give(leader.playerId, { [baseConfig.beaconItemId]: 1 });
    await claim();
    pass(baseConfig.claimSeconds);
    await bases.build(leader.playerId, {
      shipId: leader.shipId,
      planetId: planet.id,
      site: sitesOf({ ...planet, moonIndex: null })[0]!.id,
      name: "Gemeinsam",
    });
    pass(baseCosts.surface.seconds);
    const base = await only(leader.playerId);
    await extendWith({ ...leader, baseId: base.id }, "factory");
    await stock(base.id, "resource.iron-ore", 10);
    await bases.produce(leader.playerId, {
      id: randomUUID(),
      baseId: base.id,
      recipeId: "metal-plate",
      runs: 2,
    });
    const rest = await treasury();
    const [leaderBefore, memberBefore] = [
      await balance(leader.playerId),
      await balance(member.playerId),
    ];
    const { name } = (await crews.overview(leader.playerId)).crew!;
    await Promise.allSettled([crews.dissolve(leader.playerId, name), bases.settle()]);
    const [settlement] = (await crews.overview(member.playerId)).settlements;
    const value = BigInt(settlement!.basesMinorUnits);
    const fee = BigInt(baseConfig.planets.rocky.claimCredits * 100);
    expect(value).toBe(fee / 2n + buildValue(baseCosts.surface) + buildValue(moduleCosts.factory));
    // The cancelled job returns what its materials are worth.
    const goods = BigInt(settlement!.goodsMinorUnits);
    expect(goods).toBe(10n * salvagePrice("resource.iron-ore"));
    expect((await balance(leader.playerId)) + (await balance(member.playerId))).toBe(
      leaderBefore + memberBefore + rest + value + goods,
    );
    const [left] = await sql<Array<{ count: number }>>`SELECT count(*)::int AS count
      FROM planet_claims WHERE owner_id = ${id}`;
    expect(left!.count).toBe(0);
    // The planet is free again.
    await give(leader.playerId, { [baseConfig.beaconItemId]: 1 });
    await bases.claim(leader.playerId, leader.shipId, planet.id);
  });

  it("are served over HTTP", async () => {
    const password = "Bases-Password-For-Tests-1!";
    const id = randomUUID();
    await sql`INSERT INTO accounts (id, email, player_name, password_hash, status, email_verified_at)
      VALUES (${id}::uuid, ${id + "@example.invalid"}, 'BasePilot', ${await hashPassword(password)},
        'active', now())`;
    await sql`INSERT INTO account_roles (account_id, role) VALUES (${id}::uuid, 'player')`;
    const login = await fetch(baseUrl + "/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: id + "@example.invalid", password }),
    });
    const { csrfToken } = (await login.json()) as { csrfToken: string };
    const cookie = login.headers.get("set-cookie")!.split(";")[0]!;
    const post = (path: string, body: object, token = csrfToken) =>
      fetch(baseUrl + "/api/bases/" + path, {
        method: "POST",
        headers: { "content-type": "application/json", cookie, "x-csrf-token": token },
        body: JSON.stringify(body),
      });
    expect((await fetch(baseUrl + "/api/bases")).status).toBe(401);
    const overview = await fetch(baseUrl + "/api/bases", { headers: { cookie } });
    expect(overview.status).toBe(200);
    const { nearby, planets } = (await overview.json()) as {
      planets: unknown[];
      nearby: Array<{ ships: Array<{ id: string }>; planets: Array<{ planetId: string }> }>;
    };
    expect(planets).toEqual([]);
    const claim = {
      shipId: nearby[0]!.ships[0]!.id,
      planetId: nearby[0]!.planets[0]?.planetId ?? "none",
    };
    expect((await post("claim", claim, "wrong")).status).toBe(403);
    expect((await post("claim", claim)).status).toBe(409);
    expect((await post("extend", { ...claim, baseId: "x" })).status).toBe(400);
    expect((await post("rename", { baseId: randomUUID(), name: "Neu" })).status).toBe(404);
  });
});
