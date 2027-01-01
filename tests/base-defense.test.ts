import { randomUUID } from "node:crypto";
import postgres, { type Sql } from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { plainPlanetId } from "./plain-planet.js";
import { createApplication } from "../src/server/app.js";
import { hashPassword } from "../src/server/accounts/crypto.js";
import { defenseConfig, raidStrength, withstands } from "../src/server/bases/defense.js";
import type { RaidService } from "../src/server/bases/raids.js";
import type { BaseService } from "../src/server/bases/service.js";
import { dangerOf } from "../src/server/combat/rules.js";
import type { CrewDefenseService } from "../src/server/crews/defense.js";
import type { CrewOperationService } from "../src/server/crews/operations.js";
import type { CrewService } from "../src/server/crews/service.js";
import type { CrewShipService } from "../src/server/crews/ships.js";
import { factions } from "../src/server/factions/factions.js";
import { toLocation, type SystemLocation } from "../src/server/navigation/travel.js";
import { runMigrations } from "../src/server/persistence/migrate.js";
import {
  fitModule,
  type ManagedShip,
  type PersonalShipService,
} from "../src/server/ships/service.js";
import type { ShipyardService } from "../src/server/ships/shipyard.js";
import type { GalaxyWorldService } from "../src/server/world/service.js";

const databaseUrl = process.env.DATABASE_URL;

describe.skipIf(!databaseUrl)("base defence", () => {
  const admin = databaseUrl ? postgres(databaseUrl, { max: 1 }) : null;
  const databaseName = "defence_" + randomUUID().replaceAll("-", "");
  let app: ReturnType<typeof createApplication>;
  let sql: Sql;
  let galaxy: GalaxyWorldService;
  let ships: PersonalShipService;
  let shipyard: ShipyardService;
  let crews: CrewService;
  let fleet: CrewShipService;
  let raids: RaidService;
  let bases: BaseService;
  let defense: CrewDefenseService;
  let operations: CrewOperationService;
  let luck = 0.9999;
  let passwordHash = "";

  async function player() {
    const id = randomUUID();
    await sql`INSERT INTO accounts (id, email, player_name, password_hash, status, email_verified_at)
      VALUES (${id}::uuid, ${id + "@example.invalid"}, ${"P" + id.slice(0, 12)}, ${passwordHash},
        'active', now())`;
    await sql`INSERT INTO account_roles (account_id, role) VALUES (${id}::uuid, 'player')`;
    await shipyard.overview(id);
    return id;
  }
  /** A crew with a free ship that can navigate alone. */
  async function crewWithShip() {
    const leader = await player();
    await crews.found(leader, { name: "Route " + randomUUID().slice(0, 8), emblem: "star" });
    const { id, name } = (await crews.overview(leader)).crew!;
    await sql`UPDATE currency_accounts SET balance_minor_units = 5000000
      WHERE owner_type = 'crew' AND owner_id = ${id}`;
    const [first] = (await ships.overview(leader)).ships;
    await fleet.buy(leader, {
      deliveryShipId: first!.id,
      shipClass: "scout",
      name: "Frachter",
      idempotencyKey: randomUUID(),
    });
    const [row] = await sql<Array<{ ship_id: string; state: ManagedShip }>>`
      SELECT ship_id, state FROM crew_ships WHERE crew_id = ${id}::uuid`;
    const ship = fitModule(row!.state, "computer", "navigation-computer");
    await sql`UPDATE crew_ships SET state = ${JSON.stringify(ship)}::text::jsonb
      WHERE ship_id = ${ship.id}`;
    return { id, name, leader, shipId: ship.id };
  }
  async function join(crewId: string, leader: string, rights: string[]) {
    const member = await player();
    await crews.apply(member, crewId);
    await crews.invite(leader, member);
    await sql`UPDATE crew_positions SET rights = ${rights}::text[]
      WHERE crew_id = ${crewId}::uuid AND kind = 'rank'`;
    return member;
  }
  const place = async (shipId: string) => {
    const [row] = await sql<Array<{ location: SystemLocation }>>`SELECT location
      FROM ship_positions WHERE ship_id = ${shipId}`;
    return row!.location;
  };
  const treasury = async (crewId: string) => {
    const [row] = await sql<Array<{ balance: string }>>`
      SELECT balance_minor_units::text AS balance FROM currency_accounts
      WHERE owner_type = 'crew' AND owner_id = ${crewId}`;
    return Number(row!.balance);
  };
  /** A finished base with goods, outside of protected space but near the first ships. */
  async function base(owner: { type: "player" | "crew"; id: string }, turrets = 0) {
    const home = (await ships.overview(await player())).ships[0]!;
    const { sector } = await place(home.id);
    const system = galaxy
      .previewSector(sector)
      .systems.find(
        (entry) => dangerOf(toLocation(sector, entry), entry.npcPresence) !== "secure",
      )!;
    const location = toLocation(sector, system);
    const id = randomUUID();
    const planet = plainPlanetId("gas-giant");
    await sql`INSERT INTO planet_claims (planet_id, system_id, location, orbital_index, planet_type,
        owner_type, owner_id, attempt_id, ship_id, pilot_id, status, fee_minor_units, started_at,
        completes_at)
      VALUES (${planet}, ${system.id}, ${JSON.stringify(location)}::text::jsonb, 1, 'gas-giant',
        ${owner.type}, ${owner.id}, ${randomUUID()}::uuid, 'ship', 'pilot', 'owned', 1000, now(),
        now())`;
    await sql`INSERT INTO bases (id, planet_id, site, site_kind, name, settled_at, created_at)
      VALUES (${id}::uuid, ${planet}, 'orbit-1', 'orbital', 'Vorposten', now(), now())`;
    const container = randomUUID();
    await sql`INSERT INTO inventory_containers
      (id, owner_type, owner_id, capacity_weight_grams, capacity_volume_cm3)
      VALUES (${container}::uuid, 'base', ${id}, 1000000000, 1000000000)`;
    for (const kind of ["core", ...Array<string>(turrets).fill("defense")]) {
      await sql`INSERT INTO base_modules (id, base_id, kind, started_at, finishes_at, completed)
        VALUES (${randomUUID()}::uuid, ${id}::uuid, ${kind}, now() - interval '1 hour', now(), true)`;
    }
    await sql`INSERT INTO inventory_stacks (id, container_id, item_id, definition_version, quantity)
      SELECT ${randomUUID()}::uuid, ${container}::uuid, item_id, version, 40 FROM item_definitions
      WHERE item_id = 'resource.iron-ore' ORDER BY version DESC LIMIT 1`;
    return id;
  }
  /** Pirates find the base at once. */
  async function announce(baseId: string, strength?: number) {
    await sql`UPDATE bases SET raid_check_at = now() - interval '1 second'
      WHERE id = ${baseId}::uuid`;
    luck = 0;
    await Promise.all([raids.settle(), raids.settle()]);
    luck = 0.9999;
    if (strength) {
      await sql`UPDATE base_raids SET strength = ${strength} WHERE base_id = ${baseId}::uuid`;
    }
    const rows = await sql<Array<{ id: string }>>`SELECT id FROM base_raids
      WHERE base_id = ${baseId}::uuid AND status = 'announced'`;
    expect(rows).toHaveLength(1);
    return rows[0]!.id;
  }
  /** Lets the time until after the attack and the return of all fleets pass. */
  async function strike(raidId: string) {
    await sql`UPDATE base_raids SET announced_at = announced_at - interval '9 days',
      strikes_at = strikes_at - interval '9 days' WHERE id = ${raidId}::uuid`;
    await sql`UPDATE crew_operations SET started_at = started_at - interval '9 days',
      finishes_at = finishes_at - interval '9 days' WHERE raid_id = ${raidId}::uuid`;
    // Fleets wait for the end of the fight, whatever job runs first.
    await operations.settle();
    expect(
      await sql`SELECT 1 FROM crew_operations
      WHERE raid_id = ${raidId}::uuid AND status = 'finished'`,
    ).toHaveLength(0);
    await Promise.all([raids.settle(), raids.settle()]);
    await operations.settle();
  }
  const ore = async (baseId: string) => {
    const [row] = await sql<Array<{ quantity: number }>>`
      SELECT coalesce(sum(stack.quantity), 0)::int AS quantity FROM inventory_stacks stack
      JOIN inventory_containers container ON container.id = stack.container_id
      WHERE container.owner_type = 'base' AND container.owner_id = ${baseId}`;
    return row!.quantity;
  };
  const viewOf = async (playerId: string, baseId: string) =>
    (await bases.overview(playerId)).planets
      .flatMap((planet) => planet.bases)
      .find((entry) => entry.id === baseId)!;
  beforeAll(async () => {
    if (!databaseUrl || !admin) throw new Error("DATABASE_URL is required");
    passwordHash = await hashPassword("Base-Defence-Password-1!");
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
      // Neither attacks nor events happen on the way.
      random: () => luck,
    });
    await app.listen();
    sql = app.modules.resolve<Sql>("persistence.client");
    galaxy = app.modules.resolve<GalaxyWorldService>("world.galaxy");
    ships = app.modules.resolve<PersonalShipService>("ships.personal");
    shipyard = app.modules.resolve<ShipyardService>("ships.shipyard");
    crews = app.modules.resolve<CrewService>("crews.service");
    fleet = app.modules.resolve<CrewShipService>("crews.ships");
    operations = app.modules.resolve<CrewOperationService>("crews.operations");
    raids = app.modules.resolve<RaidService>("bases.raids");
    bases = app.modules.resolve<BaseService>("bases.service");
    defense = app.modules.resolve<CrewDefenseService>("crews.defense");
  });
  afterAll(async () => {
    await app?.close();
    await admin?.unsafe("DROP DATABASE IF EXISTS " + databaseName + " WITH (FORCE)");
    await admin?.end({ timeout: 5 });
  });

  it("loses goods without defence and keeps them with turrets and guards", async () => {
    const owner = await player();
    const weak = await base({ type: "player", id: owner });
    const strong = await base({ type: "player", id: owner }, 2);
    const first = await announce(weak, 40);
    expect(await viewOf(owner, weak)).toMatchObject({
      raid: { status: "announced", strength: 40 },
      defense: { turrets: 0, guards: 0, total: 0 },
    });
    await strike(first);
    expect(await ore(weak)).toBe(30);
    expect((await viewOf(owner, weak)).raid).toMatchObject({
      status: "lost",
      stolen: [{ quantity: 10 }],
    });
    const second = await announce(strong, 40);
    const id = randomUUID();
    await Promise.all([1, 2].map(() => bases.guard(owner, { id, baseId: strong, guards: 5 })));
    const [wallet] = await sql<Array<{ balance: string }>>`
      SELECT balance_minor_units::text AS balance FROM currency_accounts
      WHERE owner_type = 'player' AND owner_id = ${owner}`;
    expect(wallet!.balance).toBe(String(100_000 - 5 * defenseConfig.guardCredits * 100));
    expect((await viewOf(owner, strong)).defense).toMatchObject({
      turrets: 2,
      guards: 5,
      total: 60,
    });
    await strike(second);
    expect(await ore(strong)).toBe(40);
    const notices = await sql<Array<{ event_type: string }>>`SELECT event_type FROM world_events
      WHERE aggregate_id = ${owner} AND event_type LIKE 'base.raid.%' ORDER BY event_type`;
    expect(notices.map((entry) => entry.event_type)).toEqual([
      "base.raid.announced",
      "base.raid.announced",
      "base.raid.lost",
      "base.raid.won",
    ]);
    // Other players cannot hire guards for it.
    await expect(
      bases.guard(await player(), { id: randomUUID(), baseId: weak, guards: 1 }),
    ).rejects.toMatchObject({ code: "BASE_NOT_FOUND" });
  });

  it("follows the rules of a crew even after their author has left", async () => {
    const { id: crewId, leader, shipId } = await crewWithShip();
    const planner = await join(crewId, leader, ["defense_rules", "fleets"]);
    const fleetId = randomUUID();
    const post = { id: fleetId, name: "Wache", shipIds: [shipId], positionIds: [] };
    await operations.saveFleet(planner, post);
    const rules = {
      respond: "needed",
      maxCostMinorUnits: "100000",
      guards: 2,
      fleetIds: [fleetId],
    };
    await defense.saveRules(planner, rules);
    await crews.leave(planner);
    const baseId = await base({ type: "crew", id: crewId });
    const raidId = await announce(baseId, 15);
    const money = await treasury(crewId);
    await Promise.all([defense.settle(), defense.settle()]);
    // Two guards are not enough, so the fleet leaves as well.
    const [sent] = await sql<Array<{ id: string; cost: string }>>`
      SELECT id, cost_minor_units::text AS cost FROM crew_operations WHERE raid_id = ${raidId}::uuid`;
    const guards = 2 * defenseConfig.guardCredits * 100;
    expect(await treasury(crewId)).toBe(money - guards - Number(sent!.cost));
    const [raid] = (await defense.overview(leader)).raids;
    expect(raid!.defense.fleets).toBeGreaterThan(0);
    expect(raid!.defense.total).toBeGreaterThan(15);
    await strike(raidId);
    expect(await ore(baseId)).toBe(40);
    const overview = await operations.overview(leader);
    expect(overview.operations[0]).toMatchObject({ kind: "defense", outcome: { success: true } });
    expect(overview.ships[0]).toMatchObject({ free: true, onOperation: false });
    expect((await defense.overview(leader)).history).toMatchObject([{ won: true }]);
  });

  it("leaves small threats alone and respects rights and limits", async () => {
    const { id: crewId, leader, shipId } = await crewWithShip();
    const member = await join(crewId, leader, []);
    const fleetId = randomUUID();
    await operations.saveFleet(leader, {
      id: fleetId,
      name: "Wache",
      shipIds: [shipId],
      positionIds: [],
    });
    const baseId = await base({ type: "crew", id: crewId }, 2);
    const rules = {
      respond: "needed",
      maxCostMinorUnits: "100000",
      guards: 5,
      fleetIds: [fleetId],
    };
    const forbidden = { code: "CREW_FORBIDDEN" };
    await expect(defense.saveRules(member, rules)).rejects.toMatchObject(forbidden);
    await defense.saveRules(leader, rules);
    const raidId = await announce(baseId, 10);
    const money = await treasury(crewId);
    await defense.settle();
    expect(await treasury(crewId)).toBe(money);
    // A dangerous raid exceeds the limit for a single measure.
    await sql`UPDATE base_raids SET strength = 90 WHERE id = ${raidId}::uuid`;
    await defense.saveRules(leader, { ...rules, maxCostMinorUnits: "100" });
    await defense.settle();
    expect(await treasury(crewId)).toBe(money);
    const send = { raidId, fleetId, maxCostMinorUnits: "999999" };
    await expect(defense.send(member, send)).rejects.toMatchObject(forbidden);
    await expect(
      bases.guard(member, { id: randomUUID(), baseId, guards: 1 }),
    ).rejects.toMatchObject(forbidden);
    await defense.send(leader, send);
    await expect(defense.send(leader, send)).rejects.toMatchObject({ code: "FLEET_BUSY" });
    await strike(raidId);
    expect(await ore(baseId)).toBe(30);
    expect((await operations.overview(leader)).operations[0]).toMatchObject({
      outcome: { success: false },
    });
  });

  it("is supported by a faction that trusts the owner", async () => {
    const owner = await player();
    const baseId = await base({ type: "player", id: owner });
    const contract = { id: randomUUID(), baseId };
    await expect(bases.protect(owner, contract)).rejects.toMatchObject({
      code: "REPUTATION_REQUIRED",
    });
    expect((await bases.overview(owner)).planets[0]!.protection).toMatchObject({ trusted: false });
    await sql`INSERT INTO player_reputations (player_id, faction_id, points)
      SELECT ${owner}, id, ${defenseConfig.protection.reputation}
      FROM unnest(${factions.map((entry) => entry.id)}::text[]) id
      ON CONFLICT (player_id, faction_id) DO UPDATE SET points = excluded.points`;
    await Promise.all([bases.protect(owner, contract), bases.protect(owner, contract)]);
    const [wallet] = await sql<Array<{ balance: string }>>`
      SELECT balance_minor_units::text AS balance FROM currency_accounts
      WHERE owner_type = 'player' AND owner_id = ${owner}`;
    expect(wallet!.balance).toBe(String(100_000 - defenseConfig.protection.credits * 100));
    const { strength } = defenseConfig.protection;
    expect((await viewOf(owner, baseId)).defense).toMatchObject({
      protection: strength,
      total: strength,
    });
    const raidId = await announce(baseId, 10);
    await sql`UPDATE bases SET protected_until = now() + interval '7 days'
      WHERE id = ${baseId}::uuid`;
    await strike(raidId);
    expect(await ore(baseId)).toBe(40);
    await sql`UPDATE bases SET protected_until = now() - interval '1 second'
      WHERE id = ${baseId}::uuid`;
    expect((await viewOf(owner, baseId)).defense).toMatchObject({ total: 0, protectedUntil: null });
  });

  it("calls ships back to a base in danger", async () => {
    const { id: crewId, leader } = await crewWithShip();
    const member = await join(crewId, leader, []);
    const baseId = await base({ type: "crew", id: crewId });
    await expect(bases.alarm(leader, baseId)).rejects.toMatchObject({ code: "NO_RAID" });
    await announce(baseId, 30);
    await expect(bases.alarm(member, baseId)).rejects.toMatchObject({ code: "CREW_FORBIDDEN" });
    await bases.alarm(leader, baseId);
    await bases.alarm(leader, baseId);
    const [claim] = await sql<Array<{ system_id: string }>>`SELECT claim.system_id
      FROM planet_claims claim JOIN bases base ON base.planet_id = claim.planet_id
      WHERE base.id = ${baseId}::uuid`;
    const trips = await sql<Array<{ destination: SystemLocation }>>`SELECT destination
      FROM ship_trips WHERE player_id = ${leader}`;
    expect(trips.map((trip) => trip.destination.systemId)).toEqual([claim!.system_id]);
    const calls = await sql`SELECT 1 FROM world_events
      WHERE event_type = 'base.alarm' AND aggregate_id = ${member}`;
    expect(calls).toHaveLength(1);
    const { notifications } = await galaxy.getNotificationFeed(member, 20, true);
    expect(notifications).toContainEqual(
      expect.objectContaining({ type: "base.alarm", baseName: "Vorposten" }),
    );
  });

  it("does not hinder dissolving the crew", async () => {
    const { id: crewId, name, leader } = await crewWithShip();
    const baseId = await base({ type: "crew", id: crewId });
    await announce(baseId);
    await crews.dissolve(leader, name);
    expect(await sql`SELECT 1 FROM base_raids WHERE base_id = ${baseId}::uuid`).toHaveLength(0);
  });

  it("has predictable limits", () => {
    expect(raidStrength("guarded", 0, () => 0)).toBeLessThan(raidStrength("dangerous", 0, () => 0));
    expect(raidStrength("guarded", 6, () => 0)).toBeGreaterThan(
      raidStrength("guarded", 0, () => 0),
    );
    expect(withstands(50, 40, () => 0)).toBe(true);
    let turn = 0;
    // The worst luck for the defenders and the best for the pirates.
    expect(withstands(50, 40, () => (turn++ === 0 ? 0 : 1))).toBe(true);
    expect(withstands(0, 1, () => 1)).toBe(false);
  });
});
