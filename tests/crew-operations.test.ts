import { randomUUID } from "node:crypto";
import postgres, { type Sql } from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApplication } from "../src/server/app.js";
import { hashPassword } from "../src/server/accounts/crypto.js";
import type { CrewOperationService } from "../src/server/crews/operations.js";
import { resolveOperation, successChance } from "../src/server/crews/operationRules.js";
import type { CrewRouteService } from "../src/server/crews/routes.js";
import type { CrewService } from "../src/server/crews/service.js";
import type { CrewShipService } from "../src/server/crews/ships.js";
import type { SystemLocation } from "../src/server/navigation/travel.js";
import { runMigrations } from "../src/server/persistence/migrate.js";
import {
  fitModule,
  type ManagedShip,
  type PersonalShipService,
} from "../src/server/ships/service.js";
import type { ShipyardService } from "../src/server/ships/shipyard.js";
import type { GalaxyWorldService } from "../src/server/world/service.js";

const databaseUrl = process.env.DATABASE_URL;

describe.skipIf(!databaseUrl)("crew operations", () => {
  const admin = databaseUrl ? postgres(databaseUrl, { max: 1 }) : null;
  const databaseName = "crewops_" + randomUUID().replaceAll("-", "");
  let app: ReturnType<typeof createApplication>;
  let sql: Sql;
  let galaxy: GalaxyWorldService;
  let ships: PersonalShipService;
  let shipyard: ShipyardService;
  let crews: CrewService;
  let fleet: CrewShipService;
  let routes: CrewRouteService;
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
  async function neighbour(shipId: string) {
    const { sector, systemId } = await place(shipId);
    const system = galaxy
      .previewSector(sector)
      .systems.find((entry) => entry.npcPresence && entry.id !== systemId)!;
    return { sector, systemId: system.id };
  }
  /** Lets the time of a running operation pass. */
  async function pass(id: string) {
    await sql`UPDATE crew_operations SET started_at = started_at - interval '90 days',
      finishes_at = finishes_at - interval '90 days' WHERE id = ${id}::uuid`;
    await Promise.all([operations.settle(), operations.settle()]);
  }
  /** Members with a session count as available. */
  const visit = (playerId: string) => sql`INSERT INTO account_sessions
    (id, account_id, token_hash, csrf_hash, created_at, last_seen_at, expires_at)
    VALUES (${randomUUID()}::uuid, ${playerId}::uuid, ${randomUUID()}, ${randomUUID()}, now(),
      now(), now() + interval '1 day')`;
  const operation = async (playerId: string, id: string) =>
    (await operations.overview(playerId)).operations.find((entry) => entry.id === id)!;
  const treasury = async (crewId: string) => {
    const [row] = await sql<Array<{ balance: string }>>`
      SELECT balance_minor_units::text AS balance FROM currency_accounts
      WHERE owner_type = 'crew' AND owner_id = ${crewId}`;
    return Number(row!.balance);
  };
  async function planned(leader: string, shipId: string, kind = "expedition") {
    const fleetId = randomUUID();
    await operations.saveFleet(leader, {
      id: fleetId,
      name: "Vorhut",
      shipIds: [shipId],
      positionIds: [],
    });
    const id = randomUUID();
    await operations.plan(leader, { id, fleetId, kind, ...(await neighbour(shipId)) });
    return { id, fleetId };
  }
  beforeAll(async () => {
    if (!databaseUrl || !admin) throw new Error("DATABASE_URL is required");
    passwordHash = await hashPassword("Crew-Operations-Password-1!");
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
    routes = app.modules.resolve<CrewRouteService>("crews.routes");
  });
  afterAll(async () => {
    await app?.close();
    await admin?.unsafe("DROP DATABASE IF EXISTS " + databaseName + " WITH (FORCE)");
    await admin?.end({ timeout: 5 });
  });

  it("are paid by the treasury and bring everything to the crew", async () => {
    const { id: crewId, leader, shipId } = await crewWithShip();
    const helper = await join(crewId, leader, ["operations"]);
    const absent = await join(crewId, leader, ["operations"]);
    const { id } = await planned(leader, shipId);
    await visit(leader);
    await visit(helper);
    // The leader is available but declines, the absent member joins without having been active.
    await operations.answer(leader, id, false);
    expect((await operation(leader, id)).participants).toHaveLength(1);
    await operations.answer(absent, id, true);
    const before = await operation(leader, id);
    expect(before).toMatchObject({ status: "planned", ownAnswer: false, quote: { problem: null } });
    expect(before.participants).toHaveLength(2);
    const { costMinorUnits } = before.quote!;
    const money = await treasury(crewId);
    await expect(operations.start(helper, id, "1")).rejects.toMatchObject({
      code: "PRICE_CHANGED",
    });
    luck = 0.1;
    await Promise.all([
      operations.start(helper, id, costMinorUnits),
      operations.start(helper, id, costMinorUnits),
    ]);
    expect(await treasury(crewId)).toBe(money - Number(costMinorUnits));
    // Nobody can use the ship until it is back.
    const away = { code: "FLEET_AWAY" };
    await expect(fleet.takeControl(leader, shipId)).rejects.toMatchObject(away);
    await expect(fleet.sell(leader, shipId, randomUUID())).rejects.toMatchObject(away);
    await expect(
      routes.save(leader, {
        shipId,
        steps: [
          {
            ...(await neighbour(shipId)),
            action: "none",
            itemId: null,
            quantity: null,
            limitMinorUnits: null,
          },
        ],
        repeating: false,
      }),
    ).rejects.toMatchObject(away);
    await crews.leave(helper);
    expect((await operation(leader, id)).participants).toHaveLength(1);
    await pass(id);
    luck = 0.9999;
    const done = await operation(leader, id);
    expect(done).toMatchObject({ status: "finished", outcome: { success: true } });
    const stored = await sql<Array<{ item_id: string; quantity: number }>>`
      SELECT stack.item_id, sum(stack.quantity)::int AS quantity FROM inventory_stacks stack
      JOIN inventory_containers container ON container.id = stack.container_id
      WHERE container.owner_type = 'crew' AND container.owner_id = ${crewId}
      GROUP BY stack.item_id ORDER BY stack.item_id`;
    const shown = done.outcome!.items.map(({ itemId, quantity }) => ({
      item_id: itemId,
      quantity,
    }));
    expect(shown.length).toBeGreaterThan(0);
    expect([...stored]).toEqual(shown.sort((a, b) => a.item_id.localeCompare(b.item_id)));
    expect(await treasury(crewId)).toBe(
      money - Number(costMinorUnits) + Number(done.outcome!.creditsMinorUnits),
    );
    const [ship] = (await fleet.overview(leader)).ships;
    expect(ship).toMatchObject({ onOperation: false, fleetName: "Vorhut" });
    await fleet.takeControl(leader, shipId);
  });

  it("depend on rights, ranks and the state of the fleet", async () => {
    const { id: crewId, leader, shipId } = await crewWithShip();
    const member = await join(crewId, leader, []);
    const forbidden = { code: "CREW_FORBIDDEN" };
    const input = { id: randomUUID(), name: "Eigene", shipIds: [shipId], positionIds: [] };
    await expect(operations.saveFleet(member, input)).rejects.toMatchObject(forbidden);
    const { id, fleetId } = await planned(leader, shipId);
    await expect(operations.start(member, id, "999999999")).rejects.toMatchObject(forbidden);
    await expect(operations.cancel(member, id)).rejects.toMatchObject(forbidden);
    // Only the chosen role flies along, unless somebody joins.
    await visit(member);
    expect((await operation(member, id)).participants).toHaveLength(1);
    const role = randomUUID();
    await sql`INSERT INTO crew_positions (id, crew_id, kind, name, sort_order)
      VALUES (${role}::uuid, ${crewId}::uuid, 'role', 'Pilot', 9)`;
    const fleetInput = { id: fleetId, name: "Vorhut", shipIds: [shipId], positionIds: [role] };
    await operations.saveFleet(leader, fleetInput);
    expect((await operation(member, id)).participants).toHaveLength(0);
    await operations.answer(member, id, true);
    expect((await operation(member, id)).participants).toHaveLength(1);
    // A ship that somebody controls cannot leave with the fleet.
    await fleet.takeControl(leader, shipId);
    expect((await operation(leader, id)).quote).toMatchObject({ problem: "busy" });
    await expect(operations.start(leader, id, "999999999")).rejects.toMatchObject({
      code: "FLEET_BUSY",
    });
    await fleet.release(leader, shipId);
    await sql`UPDATE currency_accounts SET balance_minor_units = 0
      WHERE owner_type = 'crew' AND owner_id = ${crewId}`;
    await expect(operations.start(leader, id, "999999999")).rejects.toMatchObject({
      code: "INSUFFICIENT_FUNDS",
    });
    expect(await operation(leader, id)).toMatchObject({ status: "planned" });
    await operations.removeFleet(leader, fleetId);
    expect((await operations.overview(leader)).operations).toHaveLength(0);
    // Other crews neither see nor change anything.
    const other = await crewWithShip();
    await expect(operations.answer(other.leader, id, true)).rejects.toMatchObject({
      code: "OPERATION_NOT_FOUND",
    });
    await expect(operations.saveFleet(other.leader, input)).rejects.toMatchObject({
      code: "SHIP_NOT_FOUND",
    });
  });

  it("do not stop a crew from dissolving", async () => {
    const { id: crewId, leader, shipId } = await crewWithShip();
    const { id } = await planned(leader, shipId);
    const { quote } = await operation(leader, id);
    await operations.start(leader, id, quote!.costMinorUnits);
    await crews.dissolve(leader, (await crews.overview(leader)).crew!.name);
    expect(await sql`SELECT 1 FROM crew_ships WHERE crew_id = ${crewId}::uuid`).toHaveLength(0);
    await operations.settle();
  });

  it("damage ships in dangerous places without destroying them", async () => {
    const { shipId } = await crewWithShip();
    const [row] = await sql<Array<{ state: ManagedShip }>>`SELECT state FROM crew_ships
      WHERE ship_id = ${shipId}`;
    const input = {
      kind: "strike" as const,
      danger: "dangerous" as const,
      distance: 100,
      members: 0,
    };
    const ships = [row!.state];
    const lost = resolveOperation({ ...input, ships, mechanics: new Map() }, () => 0.9999);
    expect(lost.success).toBe(false);
    expect(lost.ships[0]!.hull).toBeLessThan(ships[0]!.hull);
    expect(lost.ships[0]!.hull).toBeGreaterThan(0);
    const again = resolveOperation(
      { ...input, ships: lost.ships, mechanics: new Map() },
      () => 0.9999,
    );
    expect(again.ships[0]!.hull).toBeGreaterThan(0);
    const won = resolveOperation({ ...input, ships, mechanics: new Map() }, () => 0);
    expect(won.success).toBe(true);
    expect(won.bountyCredits).toBeGreaterThan(lost.bountyCredits);
    expect(successChance("dangerous", 10)).toBeLessThan(successChance("dangerous", 40));
    expect(successChance("dangerous", 1_000)).toBeLessThan(1);
  });
});
