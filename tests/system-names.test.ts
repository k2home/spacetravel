import { randomUUID } from "node:crypto";
import postgres, { type Sql } from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApplication } from "../src/server/app.js";
import { explorationConfig, findsAround } from "../src/server/exploration/rules.js";
import type { ExplorationService } from "../src/server/exploration/service.js";
import { toLocation, type SystemLocation } from "../src/server/navigation/space.js";
import type { TravelService } from "../src/server/navigation/travel.js";
import { runMigrations } from "../src/server/persistence/migrate.js";
import { systemDeposits } from "../src/server/resources/deposits.js";
import { BookmarkService } from "../src/server/world/bookmarks.js";
import { generateSector, type StarSystem } from "../src/server/world/generator.js";
import { givenName, nameLists, sectorName, systemName } from "../src/server/world/names.js";
import type { NamingService } from "../src/server/world/naming.js";
import type { GalaxyWorldService } from "../src/server/world/service.js";
import { planetTrait, starTrait, traitConfig } from "../src/server/world/traits.js";
import { bodyName } from "../src/shared/bodyNames.js";

const seed = "names-test-galaxy-seed";
const home = { x: 0, y: 0, z: 0 };

describe("names of systems", () => {
  it("are different in the whole galaxy", () => {
    // Each part has a fixed length, so different numbers always give different names.
    for (const list of [nameLists.opening, nameLists.middle, nameLists.closing]) {
      expect(new Set(list).size).toBe(64);
      expect(new Set(list.map((part) => part.length)).size).toBe(1);
    }
    expect(new Set(nameLists.firstNames).size).toBe(128);
    const sectors = new Set<string>();
    let count = 0;
    for (const x of [-2_047, -256, -255, -41, -40, -3, -2, -1, 0, 1, 2, 3, 40, 41, 256, 900_000]) {
      for (let y = -45; y <= 45; y += 1) {
        for (const z of [-32, -20, -19, -1, 0, 1, 19, 20, 500_000]) {
          sectors.add(sectorName({ x, y, z }));
          count += 1;
        }
      }
    }
    expect(sectors.size).toBe(count);
    for (const inhabited of [true, false]) {
      const names = Array.from({ length: 96 }, (_, index) => systemName(home, index, inhabited));
      expect(new Set(names).size).toBe(96);
    }
  });

  it("are speaking only where somebody lives", () => {
    expect(systemName(home, 3, true)).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+$/);
    expect(systemName(home, 3, false)).toMatch(/^[0-9A-V]{4}-04$/);
    // A given name is a single word, so it cannot be the name of an inhabited system.
    expect(givenName(Math.random)).toMatch(/^[A-ZÄÖÜ][a-zäöü]+$/);
    expect(bodyName("Vega Talvoran", { orbitalIndex: 8, moonIndex: 1 })).toBe("Vega Talvoran IX b");
    expect(bodyName("Vega Talvoran", { orbitalIndex: 3 })).toBe("Vega Talvoran IV");
  });
});

describe("special stars and planets", () => {
  const systems = [0, 1, 2, 3].flatMap((x) => generateSector(seed, { x, y: 0, z: 0 }).systems);

  it("are rare, stable and never moons", () => {
    const planets = systems.flatMap((system) => system.planets);
    const special = planets.filter((planet) => planetTrait(planet));
    expect(special.length).toBeGreaterThan(0);
    expect(special.length).toBeLessThan(planets.length / 4);
    expect(planetTrait({ ...special[0]!, moonIndex: 0 })).toBeNull();
    for (const { star, id } of systems) {
      const trait = starTrait({ star, id });
      if (star.type === "neutron") expect(trait).toBe("pulsar");
      if (star.type === "giant") expect(trait).toBe("giant");
      expect(starTrait({ star, id })).toBe(trait);
    }
  });

  it("change deposits and finds", () => {
    const base = systems[0]!;
    const usual = { ...base, star: { ...base.star, type: "yellow" as const } };
    const giant = { ...base, star: { ...base.star, type: "giant" as const } };
    const gas = (system: StarSystem) =>
      systemDeposits(system, "core").filter((entry) => entry.resource.moduleId === "gas-collector");
    const all = systems.find((system) => gas(system).length > 0)!;
    const star = (type: "giant" | "yellow") =>
      gas({ ...all, star: { ...all.star, type } }).map((entry) => entry.unitsPerHour);
    expect(star("giant")).toEqual(star("yellow").map((rate) => rate * traitConfig.giant.gasFactor));
    expect(systemDeposits(giant, "core")).toHaveLength(systemDeposits(usual, "core").length);
    const crystalline = systems
      .flatMap((system) => system.planets.map((planet) => ({ system, planet })))
      .filter(({ planet }) => planetTrait(planet) === "crystalline");
    for (const { system, planet } of crystalline) {
      expect(
        systemDeposits(system, "core").some(
          (entry) => entry.planetId === planet.id && entry.resource.id === "crystal",
        ),
      ).toBe(true);
    }
    const artifacts = (trait: "living" | null) =>
      Array.from({ length: 2_000 }, (_, index) =>
        findsAround({ id: "land_" + index, terrain: "sand" }, trait),
      ).filter(([find]) => find!.itemId === "discovery.artifact").length;
    expect(artifacts("living")).toBeGreaterThan(artifacts(null) * 2);
  });
});

const databaseUrl = process.env.DATABASE_URL;

describe.skipIf(!databaseUrl)("given names, hints and remembered systems", () => {
  const databaseName = "names_" + randomUUID().replaceAll("-", "");
  const admin = databaseUrl ? postgres(databaseUrl, { max: 1, onnotice: () => undefined }) : null;
  let app: ReturnType<typeof createApplication>;
  let sql: Sql;
  let galaxy: GalaxyWorldService;
  let naming: NamingService;
  let travel: TravelService;
  let remote: Array<StarSystem & { sector: typeof home }>;

  async function player(): Promise<string> {
    const id = randomUUID();
    await sql`INSERT INTO accounts (id, email, player_name, password_hash, status)
      VALUES (${id}::uuid, ${id + "@example.test"}, ${"P" + id.slice(0, 8)}, 'x', 'active')`;
    return id;
  }
  const found = (playerId: string, location: SystemLocation) =>
    sql.begin((tx) => naming.founded(tx, playerId, location));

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
    galaxy = app.modules.resolve<GalaxyWorldService>("world.galaxy");
    naming = app.modules.resolve<NamingService>("world.naming");
    travel = app.modules.resolve<TravelService>("navigation.travel");
    remote = [0, 1, 2, 3, 4, 5, 6, 7, 8].flatMap((x) => {
      const sector = { x, y: 0, z: 0 };
      return galaxy
        .previewSector(sector)
        .systems.filter((system) => !system.npcPresence)
        .map((system) => ({ ...system, sector }));
    });
  });
  afterAll(async () => {
    await app.close();
    await admin!.unsafe("DROP DATABASE IF EXISTS " + databaseName + " WITH (FORCE)");
    await admin!.end();
  });

  it("lets only the first founder choose one of the suggestions", async () => {
    const [first, second] = [await player(), await player()];
    const target = remote[0]!;
    const location = toLocation(target.sector, target);
    await travel.overview(first);
    await sql`UPDATE ship_positions SET location = ${JSON.stringify(location)}::text::jsonb
      WHERE player_id = ${first}`;
    await sql`UPDATE ship_positions
      SET place = '{"kind":"location","id":"loc_test","type":"wreck"}'::jsonb
      WHERE player_id = ${first}`;
    await found(first, location);
    await found(second, location);
    // Inhabited systems already have a name.
    const inhabited = galaxy.previewSector(home).systems.find((system) => system.npcPresence)!;
    await found(second, toLocation(home, inhabited));
    expect((await naming.pending(second)).systems).toEqual([]);

    const [offer] = (await naming.pending(first)).systems;
    expect(offer).toMatchObject({ systemId: target.id, systemName: target.name });
    expect(new Set(offer!.suggestions).size).toBe(5);
    expect((await naming.pending(first)).systems[0]!.suggestions).toEqual(offer!.suggestions);
    const suggestions = await naming.suggest(first, target.id);
    expect(suggestions).not.toEqual(offer!.suggestions);
    const name = suggestions[0]!;
    await expect(naming.choose(first, target.id, "Mein Stern")).rejects.toMatchObject({
      code: "VALIDATION_FAILED",
    });
    await expect(naming.choose(second, target.id, name)).rejects.toMatchObject({
      code: "SYSTEM_NAME_NOT_ALLOWED",
    });
    await naming.choose(first, target.id, name);
    await naming.choose(first, target.id, name);
    await expect(naming.choose(first, target.id, suggestions[1]!)).rejects.toMatchObject({
      code: "SYSTEM_NAME_NOT_ALLOWED",
    });
    expect((await naming.pending(first)).systems).toEqual([]);
    expect(galaxy.getSystem(target.sector, target.id).name).toBe(name);
    // The ship stays where it stands, only the name of the system changes.
    expect((await travel.overview(first)).ships[0]).toMatchObject({
      location: { name },
      place: { id: "loc_test" },
    });

    // Another system cannot get the same name.
    const other = remote[1]!;
    await found(second, toLocation(other.sector, other));
    await sql`UPDATE system_names SET suggestions = ${[name]}::text[]
      WHERE system_id = ${other.id}`;
    await expect(naming.choose(second, other.id, name)).rejects.toMatchObject({
      code: "NAME_TAKEN",
    });
  });

  it("replaces the old codes in stored places at the start", async () => {
    const playerId = await player();
    await travel.overview(playerId);
    const { location } = (await travel.overview(playerId)).ships[0]!;
    await sql`UPDATE ship_positions SET location = jsonb_set(location, '{name}', '"System-ABCD1234"')
      WHERE player_id = ${playerId}`;
    await sql`INSERT INTO system_surveys (player_id, system_id, location, level, scanned_at)
      VALUES (${playerId}, ${location.systemId},
        ${JSON.stringify({ ...location, name: "System-ABCD1234" })}::text::jsonb, 1, now())`;
    await naming.load();
    expect((await travel.overview(playerId)).ships[0]!.location.name).toBe(location.name);
    expect(
      await sql`SELECT location->>'name' AS name FROM system_surveys WHERE player_id = ${playerId}`,
    ).toEqual([{ name: location.name }]);
  });

  it("tells docked players about undiscovered systems nearby", async () => {
    const playerId = await player();
    const exploration = app.modules.resolve<ExplorationService>("exploration.service");
    const { stations } = await exploration.hints(playerId);
    expect(stations).toHaveLength(1);
    const [{ hints }] = stations as [(typeof stations)[number]];
    expect(hints).toHaveLength(explorationConfig.hints.count);
    expect(hints.map((hint) => hint.distance)).toEqual(
      hints.map((hint) => hint.distance).sort((left, right) => left - right),
    );
    await galaxy.discoverSystem(hints[0]!.sector, hints[0]!.systemId, playerId);
    const [after] = (await exploration.hints(playerId)).stations;
    expect(after!.hints.map((hint) => hint.systemId)).not.toContain(hints[0]!.systemId);
    expect(after!.hints[0]!.systemId).toBe(hints[1]!.systemId);
  });

  it("remembers systems with notes and shares them only with the crew", async () => {
    const [owner, mate, stranger] = [await player(), await player(), await player()];
    const bookmarks = new BookmarkService(sql, galaxy);
    const target = remote[2]!;
    const crewId = randomUUID();
    await sql`INSERT INTO crews (id, name, emblem, leader_id, created_at)
      VALUES (${crewId}::uuid, 'Notizen', 'star', ${owner}::uuid, now())`;
    const rankId = randomUUID();
    await sql`INSERT INTO crew_positions (id, crew_id, kind, sort_order, name, rights)
      VALUES (${rankId}::uuid, ${crewId}::uuid, 'rank', 1, 'Rang', '{}')`;
    for (const id of [owner, mate]) {
      await sql`INSERT INTO crew_members (crew_id, player_id, rank_id, joined_at)
        VALUES (${crewId}::uuid, ${id}::uuid, ${rankId}::uuid, now())`;
    }
    const save = (note: string, shared: boolean) =>
      bookmarks.save(owner, target.sector, target.id, { note, shared });
    await save(" Kristalle ", false);
    expect(await bookmarks.list(owner)).toMatchObject({
      hasCrew: true,
      bookmarks: [{ systemName: target.name, note: "Kristalle", shared: false, owner: null }],
    });
    expect((await bookmarks.list(mate)).bookmarks).toEqual([]);
    await save("Kristalle", true);
    expect((await bookmarks.list(mate)).bookmarks).toMatchObject([
      { systemId: target.id, note: "Kristalle", owner: "P" + owner.slice(0, 8) },
    ]);
    expect(await bookmarks.list(stranger)).toEqual({ hasCrew: false, bookmarks: [] });
    await expect(save("x".repeat(501), true)).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    await bookmarks.remove(mate, target.id);
    expect((await bookmarks.list(owner)).bookmarks).toHaveLength(1);
    await bookmarks.remove(owner, target.id);
    expect((await bookmarks.list(owner)).bookmarks).toEqual([]);
  });
});
