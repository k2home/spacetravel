import { randomUUID } from "node:crypto";
import postgres, { type Sql } from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApplication } from "../src/server/app.js";
import { baseConfig, termsOf } from "../src/server/bases/rules.js";
import { sitesOf, type BaseService } from "../src/server/bases/service.js";
import { findsAround } from "../src/server/exploration/rules.js";
import type { ExplorationService } from "../src/server/exploration/service.js";
import type { InventoryService } from "../src/server/inventory/service.js";
import type { PlayerStorageService } from "../src/server/inventory/storage.js";
import type { TradeService } from "../src/server/market/trade.js";
import { toLocation, type TravelService } from "../src/server/navigation/travel.js";
import { runMigrations } from "../src/server/persistence/migrate.js";
import { systemDeposits } from "../src/server/resources/deposits.js";
import type { PersonalShipService } from "../src/server/ships/service.js";
import { generateSector, type StarSystem } from "../src/server/world/generator.js";
import { bodiesOf, moonsOf, surfaceOf } from "../src/server/world/moons.js";
import { placeIn } from "../src/server/world/places.js";
import type { GalaxyWorldService } from "../src/server/world/service.js";

const sector = { x: 0, y: 0, z: 0 };

describe("moons and local places", () => {
  const generated = generateSector("moon-test-galaxy-seed", sector);
  const planets = generated.systems.flatMap((system) => system.planets);

  it("derives the same moons from the same planet", () => {
    // A published version must not change, since claims and bases refer to these identities.
    const planet = { id: "pln_" + "a".repeat(32), type: "gas-giant" as const, orbitalIndex: 2 };
    expect(moonsOf(planet).map(({ id, type }) => [id, type])).toMatchInlineSnapshot(`
      [
        [
          "pln_b252de7d0ca27f7f475430492912de30",
          "rocky",
        ],
        [
          "pln_bf09f7ff2b200550288add018ae7f15c",
          "ice",
        ],
      ]
    `);
    const moons = planets.flatMap((entry) => moonsOf(entry));
    expect(moons.length).toBeGreaterThan(planets.length / 3);
    expect(new Set(moons.map((moon) => moon.id)).size).toBe(moons.length);
    expect(moons.every((moon) => moon.type === "rocky" || moon.type === "ice")).toBe(true);
    expect(planets.every((entry) => entry.type !== "gas-giant" || moonsOf(entry).length > 0)).toBe(
      true,
    );
  });

  it("offers less on a moon than on a planet", () => {
    const moon = planets.flatMap((entry) => moonsOf(entry))[0]!;
    expect(surfaceOf(moon).landingZones.length).toBeLessThanOrEqual(2);
    expect(sitesOf(moon).at(-1)?.kind).toBe("orbital");
    expect(termsOf("ice", 0).claimCredits).toBe(baseConfig.planets.ice.claimCredits / 2);
    expect(termsOf("ice", null)).toEqual(baseConfig.planets.ice);
    const deposits = generated.systems.flatMap((system) =>
      systemDeposits(system, generated.galacticRegion),
    );
    expect(deposits.some((deposit) => deposit.moonIndex !== null)).toBe(true);
  });

  it("finds every kind of place by its identity", () => {
    const system = generated.systems.find(
      (entry) => entry.npcPresence && entry.locations.length > 0,
    )!;
    expect(placeIn(system, "station")?.kind).toBe("station");
    expect(placeIn({ ...system, npcPresence: false }, "station")).toBeNull();
    expect(placeIn(system, system.locations[0]!.id)?.kind).toBe("location");
    for (const body of bodiesOf(system)) {
      expect(placeIn(system, body.id)).toMatchObject({ kind: "orbit", moonIndex: body.moonIndex });
      surfaceOf(body).landingZones.forEach((zone, zoneIndex) =>
        expect(placeIn(system, zone.id)).toMatchObject({ bodyId: body.id, zoneIndex }),
      );
    }
    expect(placeIn(system, "land_unknown")).toBeNull();
  });

  it("gives every landing zone fixed finds", () => {
    const zone = { id: "land_1", terrain: "ice" as const };
    expect(findsAround(zone)).toEqual(findsAround(zone));
    expect(findsAround(zone)[0]!.quantity).toBeGreaterThan(0);
  });
});

const databaseUrl = process.env.DATABASE_URL;

describe.skipIf(!databaseUrl)("landing", () => {
  const admin = databaseUrl ? postgres(databaseUrl, { max: 1 }) : null;
  const databaseName = "places_" + randomUUID().replaceAll("-", "");
  let app: ReturnType<typeof createApplication>;
  let sql: Sql;
  let galaxy: GalaxyWorldService;
  let ships: PersonalShipService;
  let storage: PlayerStorageService;
  let inventory: InventoryService;
  let trade: TradeService;
  let travel: TravelService;
  let exploration: ExplorationService;
  let bases: BaseService;
  /** A system with a moon that has a landing zone, close to the first ships. */
  let system: StarSystem;
  let home: StarSystem;

  async function pilot(at?: StarSystem) {
    const playerId = randomUUID();
    await trade.overview(playerId);
    const [ship] = (await travel.overview(playerId)).ships;
    if (at) {
      await sql`UPDATE ship_positions
        SET location = ${JSON.stringify(toLocation(sector, at))}::text::jsonb
        WHERE player_id = ${playerId}`;
    }
    return { playerId, shipId: ship!.shipId };
  }
  const position = async (playerId: string) => (await travel.overview(playerId)).ships[0]!;
  const moonOf = (entry: StarSystem) =>
    bodiesOf(entry).find(
      (body) => body.moonIndex !== null && surfaceOf(body).landingZones.length > 0,
    );
  async function depart(playerId: string, shipId: string, target: StarSystem, placeId?: string) {
    const { graphRevision } = await travel.preview(playerId, shipId, sector, target.id);
    return {
      playerId,
      shipId,
      sector,
      systemId: target.id,
      speedFactor: 1,
      graphRevision,
      placeId,
      idempotencyKey: randomUUID(),
    };
  }
  /** Lets the running trip end now, without anything happening on the way. */
  async function arrive(playerId: string) {
    await sql`DELETE FROM ship_encounters WHERE player_id = ${playerId}`;
    await sql`DELETE FROM trip_events WHERE trip_id IN
      (SELECT id FROM ship_trips WHERE player_id = ${playerId})`;
    await sql`UPDATE ship_trips SET started_at = now() - interval '2 hours',
      arrives_at = now() - interval '1 second' WHERE player_id = ${playerId} AND status = 'running'`;
    await travel.settleArrivals(playerId);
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
      random: () => 0.9999,
    });
    await app.listen();
    sql = app.modules.resolve<Sql>("persistence.client");
    galaxy = app.modules.resolve<GalaxyWorldService>("world.galaxy");
    ships = app.modules.resolve<PersonalShipService>("ships.personal");
    storage = app.modules.resolve<PlayerStorageService>("inventory.storage");
    inventory = app.modules.resolve<InventoryService>("inventory.service");
    trade = app.modules.resolve<TradeService>("market.trade");
    travel = app.modules.resolve<TravelService>("navigation.travel");
    exploration = app.modules.resolve<ExplorationService>("exploration.service");
    bases = app.modules.resolve<BaseService>("bases.service");
    const { playerId } = await pilot();
    const { location } = await position(playerId);
    home = galaxy.getSystem(sector, location.systemId);
    const distance = (entry: StarSystem) =>
      Math.hypot(
        entry.localX - home.localX,
        entry.localY - home.localY,
        entry.localZ - home.localZ,
      );
    system = galaxy
      .previewSector(sector)
      .systems.filter((entry) => entry !== home && entry.id !== home.id && moonOf(entry))
      .sort((left, right) => distance(left) - distance(right))[0]!;
  });

  afterAll(async () => {
    await app?.close();
    await admin?.unsafe("DROP DATABASE IF EXISTS " + databaseName + " WITH (FORCE)");
    await admin?.end({ timeout: 5 });
  });

  it("lands on a moon, explores it once and builds a base there", async () => {
    const moon = moonOf(system)!;
    const zone = surfaceOf(moon).landingZones[0]!;
    const { playerId, shipId } = await pilot(system);
    if (!system.npcPresence) {
      await expect(travel.visit(playerId, { shipId, placeId: zone.id })).rejects.toMatchObject({
        code: "LOCATION_NOT_FOUND",
      });
    }
    await exploration.scan(playerId, sector, system.id, shipId);
    const explore = () => exploration.exploreZone(playerId, sector, system.id, zone.id, shipId);
    await expect(explore()).rejects.toMatchObject({ code: "NOT_LANDED" });
    await travel.visit(playerId, { shipId, placeId: zone.id });
    expect((await position(playerId)).place).toMatchObject({
      kind: "landing-zone",
      bodyId: moon.id,
      moonIndex: moon.moonIndex,
    });
    await Promise.all([explore(), explore()]);
    const ground = () => exploration.ground(playerId, sector, system.id, moon.id);
    const [find] = findsAround(zone);
    expect((await ground()).zones[0]).toMatchObject({
      visited: true,
      built: false,
      finds: [{ quantity: find!.quantity }],
    });
    const hold = (await storage.list(playerId, (await ships.overview(playerId)).ships)).find(
      (entry) => entry.ownerId === shipId,
    )!;
    expect(
      hold.stacks
        .filter((stack) => stack.itemId === find!.itemId)
        .reduce((sum, stack) => sum + stack.quantity, 0),
    ).toBe(find!.quantity);

    await sql.begin((tx) =>
      inventory.addFitting(tx, {
        containerId: hold.id,
        actor: { type: "player", id: playerId },
        itemId: baseConfig.beaconItemId,
        quantity: 1,
        operationKey: "test:" + randomUUID(),
        eventType: "test.items",
        metadata: {},
      }),
    );
    const before = Number((await trade.overview(playerId)).balanceMinorUnits);
    await bases.claim(playerId, shipId, moon.id);
    expect(before - Number((await trade.overview(playerId)).balanceMinorUnits)).toBe(
      termsOf(moon.type, moon.moonIndex).claimCredits * 100,
    );
    await sql`UPDATE planet_claims SET started_at = now() - interval '1 hour',
      completes_at = now() - interval '1 second' WHERE planet_id = ${moon.id}`;
    const [claimed] = (await bases.overview(playerId)).planets;
    expect(claimed).toMatchObject({ status: "owned", moonIndex: moon.moonIndex });
    expect(claimed!.freeSites.map((site) => site.id)).toContain(zone.id);
    expect((await ground()).owner).toMatchObject({ own: true });
  });

  it("travels to a place and forgets it with the next departure", async () => {
    const moon = moonOf(system)!;
    const zone = surfaceOf(moon).landingZones[0]!;
    const { playerId, shipId } = await pilot();
    await travel.visit(playerId, { shipId, placeId: "station" });
    const order = await depart(playerId, shipId, system, zone.id);
    await expect(travel.start({ ...order, placeId: "land_unknown" })).rejects.toMatchObject({
      code: "LOCATION_NOT_FOUND",
    });
    await travel.start(order);
    expect((await travel.start(order)).replayed).toBe(true);
    expect(await position(playerId)).toMatchObject({ place: null, heading: { id: zone.id } });
    await expect(travel.visit(playerId, { shipId, placeId: zone.id })).rejects.toMatchObject({
      code: "SHIP_NOT_PRESENT",
    });
    await arrive(playerId);
    expect(await position(playerId)).toMatchObject({
      location: { systemId: system.id },
      place: { id: zone.id },
      heading: null,
    });
    await sql`UPDATE player_states SET state = jsonb_set(state, '{ships,0,fuel}',
      state->'ships'->0->'maxFuel') WHERE player_id = ${playerId}::uuid`;
    await travel.start(await depart(playerId, shipId, home));
    await arrive(playerId);
    expect(await position(playerId)).toMatchObject({
      location: { systemId: home.id },
      place: null,
    });
  });

  it("keeps strangers off a landing zone with a base", async () => {
    const [moon, zone] = bodiesOf(system)
      .filter((body) => body.id !== moonOf(system)!.id)
      .flatMap((body) => surfaceOf(body).landingZones.map((entry) => [body, entry] as const))[0]!;
    const { playerId, shipId } = await pilot();
    const owner = await pilot(system);
    await travel.start(await depart(playerId, shipId, system, zone.id));
    await sql`INSERT INTO planet_claims (planet_id, owner_type, owner_id, location, system_id,
        planet_type, orbital_index, moon_index, status, attempt_id, pilot_id, ship_id,
        fee_minor_units, started_at, completes_at)
      VALUES (${moon.id}, 'player', ${owner.playerId},
        ${JSON.stringify(toLocation(sector, system))}::text::jsonb, ${system.id}, ${moon.type},
        ${moon.orbitalIndex}, ${moon.moonIndex}, 'owned', ${randomUUID()}, ${owner.playerId},
        ${owner.shipId}, 1, now(), now())`;
    await sql`INSERT INTO bases (id, planet_id, site, site_kind, name, settled_at, created_at)
      VALUES (${randomUUID()}, ${moon.id}, ${zone.id}, 'surface', 'Fremd', now(), now())`;
    await arrive(playerId);
    expect((await position(playerId)).place).toMatchObject({ id: moon.id, kind: "orbit" });
    const [notice] = await sql`SELECT payload FROM world_events
      WHERE aggregate_id = ${playerId} AND event_type = 'place.taken'`;
    expect(notice!.payload).toMatchObject({ systemId: system.id, shipName: expect.any(String) });
    await expect(travel.visit(playerId, { shipId, placeId: zone.id })).rejects.toMatchObject({
      code: "PLACE_TAKEN",
    });
    await travel.visit(owner.playerId, { shipId: owner.shipId, placeId: zone.id });
    expect((await position(owner.playerId)).place).toMatchObject({ id: zone.id });
  });
});
