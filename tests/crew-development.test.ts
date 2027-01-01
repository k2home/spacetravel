import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import postgres, { type Sql } from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { plainPlanetId } from "./plain-planet.js";
import { hashPassword } from "../src/server/accounts/crypto.js";
import { createApplication } from "../src/server/app.js";
import { moduleCosts, produce } from "../src/server/bases/rules.js";
import { BaseService } from "../src/server/bases/service.js";
import { recipes } from "../src/server/crafting/recipes.js";
import { CrewDevelopmentService, hourlyWages } from "../src/server/crews/development.js";
import { salvagePrice } from "../src/server/crews/salvage.js";
import { CrewService } from "../src/server/crews/service.js";
import { CrewShipService } from "../src/server/crews/ships.js";
import {
  developmentConfig,
  projectCosts,
  quicker,
  staffFactor,
  technologies,
  technologyIds,
  technologyLevels,
  type TechnologyId,
} from "../src/server/crews/technology.js";
import { refund } from "../src/server/crews/windup.js";
import type { MoneyService } from "../src/server/economy/service.js";
import type { InventoryService } from "../src/server/inventory/service.js";
import type { PlayerStorageService } from "../src/server/inventory/storage.js";
import type { TradeService } from "../src/server/market/trade.js";
import type { TravelService } from "../src/server/navigation/travel.js";
import { runMigrations } from "../src/server/persistence/migrate.js";
import type { PersonalShipService } from "../src/server/ships/service.js";
import type { ShipyardService } from "../src/server/ships/shipyard.js";
import type { GalaxyWorldService } from "../src/server/world/service.js";

const hour = 3_600_000;
const plate = "component.metal-plate";
const none = Object.fromEntries(technologyIds.map((id) => [id, 0])) as Record<TechnologyId, number>;

describe("crew development rules", () => {
  it("offer a network in which every technology can be reached", () => {
    const reached = new Set<string>();
    for (let round = 0; round < technologyIds.length; round += 1) {
      for (const id of technologyIds) {
        if (Object.keys(technologies[id].requires).every((entry) => reached.has(entry))) {
          reached.add(id);
        }
      }
    }
    expect(reached.size).toBe(technologyIds.length);
  });

  it("only need materials that players can make", () => {
    const costs = [
      ...technologyIds.map((id) => technologies[id].cost),
      ...Object.values(projectCosts),
    ];
    for (const itemId of costs.flatMap((cost) => Object.keys(cost.materials))) {
      expect(recipes.some((recipe) => recipe.itemId === itemId)).toBe(true);
    }
  });

  it("improve without an end, but never without limits", () => {
    expect(quicker(100, 0)).toBe(100);
    expect(quicker(100, 1)).toBe(96);
    expect(quicker(100, 1_000)).toBe(2);
    expect(staffFactor(50)).toBe(staffFactor(developmentConfig.maxStaffPerPlace));
    expect(hourlyWages(["engineer", "scientist"], none)).toBe(1_800n);
    expect(hourlyWages(["engineer"], { ...none, administration: 20 })).toBe(400n);
  });

  it("add up fractions of the yield, however often it is booked", () => {
    const input = {
      extractorsReadyMs: [0],
      unitsPerHour: 3.15,
      hourlyCost: 0n,
      balance: 0n,
    };
    let single = 0;
    for (let index = 0; index < 100; index += 1) {
      single += produce({ ...input, fromMs: index * hour, toMs: (index + 1) * hour }).units;
    }
    expect(single).toBe(315);
    expect(produce({ ...input, fromMs: 0, toMs: 100 * hour }).units).toBe(315);
  });

  it("refund the part that has not been worked off", () => {
    const start = new Date(0);
    const end = new Date(10 * hour);
    const materials = [[plate, 10]] as const;
    const goods = salvagePrice(plate) * 10n;
    expect(refund("1000", materials, null, null, start)).toBe(1_000n + goods);
    expect(refund("1000", [], start, end, new Date(4 * hour))).toBe(600n);
    expect(refund("1000", materials, start, end, new Date(11 * hour))).toBe(0n);
  });
});

const databaseUrl = process.env.DATABASE_URL;

describe.skipIf(!databaseUrl)("crew development", () => {
  const admin = databaseUrl ? postgres(databaseUrl, { max: 1 }) : null;
  const databaseName = "development_" + randomUUID().replaceAll("-", "");
  const password = "Crew-Development-Test-1!";
  let passwordHash: string;
  let app: ReturnType<typeof createApplication>;
  let baseUrl: string;
  let sql: Sql;
  let galaxy: GalaxyWorldService;
  let shipyard: ShipyardService;
  let ships: PersonalShipService;
  let storage: PlayerStorageService;
  let crews: CrewService;
  let bases: BaseService;
  let fleet: CrewShipService;
  let development: CrewDevelopmentService;
  let clock: Date;

  const cents = (credits: number) => BigInt(credits) * 100n;
  const wait = (ms: number) => (clock = new Date(clock.getTime() + ms));
  async function player() {
    const id = randomUUID();
    await sql`INSERT INTO accounts (id, email, player_name, password_hash, status, email_verified_at)
      VALUES (${id}::uuid, ${id + "@example.invalid"}, ${"P" + id.slice(0, 12)}, ${passwordHash},
        'active', now())`;
    await sql`INSERT INTO account_roles (account_id, role) VALUES (${id}::uuid, 'player')`;
    await shipyard.overview(id);
    return id;
  }
  async function crewWith(size: number, credits = 100_000) {
    const leader = await player();
    await crews.found(leader, { name: "Lab " + randomUUID().slice(0, 8), emblem: "star" });
    const { id, name } = (await crews.overview(leader)).crew!;
    await fund(id, credits);
    const members: string[] = [];
    for (let index = 0; index < size; index += 1) {
      const member = await player();
      await crews.apply(member, id);
      await crews.invite(leader, member);
      members.push(member);
    }
    return { id, name, leader, members };
  }
  const fund = (crewId: string, credits: number) =>
    sql`UPDATE currency_accounts SET balance_minor_units = ${cents(credits).toString()}
      WHERE owner_type = 'crew' AND owner_id = ${crewId}`;
  const allow = (crewId: string, rights: string[], researchCredits = 0) =>
    sql`UPDATE crew_positions SET rights = ${rights}::text[],
        research_limit_minor_units = ${cents(researchCredits).toString()}
      WHERE crew_id = ${crewId}::uuid AND kind = 'rank'`;
  const balance = async (type: "crew" | "player", id: string) => {
    const [row] = await sql<Array<{ balance: string }>>`SELECT balance_minor_units::text AS balance
      FROM currency_accounts WHERE owner_type = ${type} AND owner_id = ${id}`;
    return BigInt(row!.balance);
  };
  async function stock(ownerType: "crew" | "ship", ownerId: string, quantity = 500) {
    // Larger than usual, so a test does not have to deliver in many steps.
    await sql`UPDATE inventory_containers SET capacity_weight_grams = 1000000000000,
        capacity_volume_cm3 = 1000000000000
      WHERE owner_type = ${ownerType} AND owner_id = ${ownerId}`;
    await sql`INSERT INTO inventory_stacks
      (id, container_id, item_id, definition_version, quantity, attributes)
      SELECT gen_random_uuid(), container.id, item.item_id, item.version, ${quantity}, '{}'
      FROM inventory_containers container, item_definitions item
      WHERE container.owner_type = ${ownerType} AND container.owner_id = ${ownerId}
        AND item.item_id = ANY(${[plate, "component.titanium-alloy", "component.circuit"]}::text[])
        AND item.active`;
  }
  /** A finished base with the given modules, without building it step by step. */
  async function base(owner: { type: "crew" | "player"; id: string }, modules: string[]) {
    const id = randomUUID();
    const planet = plainPlanetId("rocky");
    const now = clock.toISOString();
    const sector = { x: 0, y: 0, z: 0 };
    const system = galaxy.previewSector(sector).systems[0]!;
    const location = { name: "Test", systemId: system.id, sector };
    await sql`INSERT INTO planet_claims (planet_id, system_id, location, orbital_index, planet_type,
        owner_type, owner_id, attempt_id, ship_id, pilot_id, status, fee_minor_units, started_at, completes_at)
      VALUES (${planet}, ${system.id}, ${JSON.stringify(location)}::text::jsonb, 1, 'rocky',
        ${owner.type}, ${owner.id}, ${randomUUID()}::uuid, 'ship', 'pilot', 'owned', 1000, ${now}, ${now})`;
    await sql`INSERT INTO bases (id, planet_id, site, site_kind, name, settled_at, created_at)
      VALUES (${id}::uuid, ${planet}, 'orbit-1', 'orbital', 'Testbasis', ${now}, ${now})`;
    await sql`INSERT INTO inventory_containers
      (id, owner_type, owner_id, capacity_weight_grams, capacity_volume_cm3)
      VALUES (${randomUUID()}::uuid, 'base', ${id}, 1000000000, 1000000000)`;
    const ids = [];
    for (const kind of ["core", ...modules]) {
      const moduleId = randomUUID();
      ids.push(moduleId);
      await sql`INSERT INTO base_modules (id, base_id, kind, started_at, finishes_at, completed)
        VALUES (${moduleId}::uuid, ${id}::uuid, ${kind}, ${now}, ${now}, true)`;
    }
    return { id, modules: ids.slice(1) };
  }
  const setLevel = (crewId: string, technology: string, level: number) =>
    sql`INSERT INTO crew_research (id, crew_id, technology, level, cost_minor_units, started_at,
        finishes_at, completed)
      VALUES (${randomUUID()}::uuid, ${crewId}::uuid, ${technology}, ${level}, 0,
        ${clock.toISOString()}, ${clock.toISOString()}, true)`;
  const notices = async (playerId: string, type: string) =>
    (
      await sql`SELECT 1 FROM world_events WHERE aggregate_type = 'player'
        AND aggregate_id = ${playerId} AND event_type = ${type}`
    ).length;
  const holdOf = async (playerId: string) => {
    const fleetOf = (await ships.overview(playerId)).ships;
    const hold = (await storage.list(playerId, fleetOf)).find(
      (entry) => entry.ownerType === "ship",
    );
    return hold!;
  };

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
    baseUrl = "http://127.0.0.1:" + (app.server.address() as AddressInfo).port;
    sql = app.modules.resolve<Sql>("persistence.client");
    galaxy = app.modules.resolve<GalaxyWorldService>("world.galaxy");
    ships = app.modules.resolve<PersonalShipService>("ships.personal");
    shipyard = app.modules.resolve<ShipyardService>("ships.shipyard");
    storage = app.modules.resolve<PlayerStorageService>("inventory.storage");
    const trade = app.modules.resolve<TradeService>("market.trade");
    const inventory = app.modules.resolve<InventoryService>("inventory.service");
    const money = app.modules.resolve<MoneyService>("money.service");
    const now = () => clock;
    crews = new CrewService(sql, money, trade, inventory, now);
    fleet = new CrewShipService(sql, crews, ships, shipyard, now);
    bases = new BaseService(
      sql,
      galaxy,
      ships,
      app.modules.resolve<TravelService>("navigation.travel"),
      storage,
      inventory,
      trade,
      money,
      crews,
      app.modules.resolve("factions.service"),
      now,
    );
    development = new CrewDevelopmentService(sql, crews, inventory, trade, now);
  });
  beforeEach(() => {
    // Ahead of the server's clock, so its background jobs find nothing due.
    clock = new Date(Date.now() + 60 * 24 * hour);
  });
  afterAll(async () => {
    if (app) await app.close();
    if (admin) {
      await admin.unsafe("DROP DATABASE IF EXISTS " + databaseName + " WITH (FORCE)");
      await admin.end();
    }
  });

  it("researches with money and materials of the crew", async () => {
    const { id, leader, members } = await crewWith(1);
    await stock("crew", id);
    const lab = await base({ type: "crew", id }, ["lab"]);
    const order = { id: randomUUID(), technology: "materials", baseId: lab.id };
    await Promise.all([
      development.startResearch(leader, order),
      development.startResearch(leader, order),
    ]);
    expect(await balance("crew", id)).toBe(cents(100_000 - 800));
    await expect(
      development.startResearch(leader, { ...order, id: randomUUID(), technology: "geology" }),
    ).rejects.toMatchObject({ code: "BASE_BUSY" });
    await expect(bases.demolish(leader, lab.id, lab.modules[0]!)).rejects.toMatchObject({
      code: "BASE_BUSY",
    });
    await expect(
      development.startResearch(leader, { ...order, id: randomUUID(), technology: "automation" }),
    ).rejects.toMatchObject({ code: "RESEARCH_REQUIRED" });

    // The one who started it may leave, the research goes on.
    await crews.appointLeader(leader, members[0]!);
    await crews.leave(leader);
    wait(2 * hour);
    await development.settle();
    const view = await development.overview(members[0]!);
    const materials = view.technologies.find((entry) => entry.id === "materials")!;
    expect(materials).toMatchObject({ level: 1, running: null });
    expect(materials.next.creditsMinorUnits).toBe("160000");
    expect(view.labs[0]!.free).toBe(1);
    expect(await notices(members[0]!, "crew.research")).toBe(1);
    // Results are for members only.
    expect((await technologyLevels(sql, { type: "player", id: members[0]! })).materials).toBe(1);
    expect((await technologyLevels(sql, { type: "player", id: leader })).materials).toBe(0);
  });

  it("lets members research within the right and the daily budget", async () => {
    const { id, members } = await crewWith(1);
    const [anna] = members as [string];
    await stock("crew", id);
    const lab = await base({ type: "crew", id }, ["lab", "lab"]);
    const start = (technology: string) =>
      development.startResearch(anna, { id: randomUUID(), technology, baseId: lab.id });
    await expect(start("materials")).rejects.toMatchObject({ code: "CREW_FORBIDDEN" });
    await allow(id, ["research"], 1_000);
    await start("materials");
    expect((await development.overview(anna)).researchBudgetMinorUnits).toBe("20000");
    await expect(start("geology")).rejects.toMatchObject({ code: "RESEARCH_LIMIT" });
    wait(25 * hour);
    await start("geology");

    // Nobody passes on a larger budget than the own one.
    const { members: all, positions } = (await crews.overview(anna)).crew!;
    const ranks = positions.filter((entry) => entry.kind === "rank");
    await sql`UPDATE crew_members SET rank_id = ${ranks[1]!.id}::uuid
      WHERE player_id = ${anna}::uuid`;
    await allow(id, ["assign", "research"], 1_000);
    const role = randomUUID();
    await sql`INSERT INTO crew_positions
      (id, crew_id, kind, name, sort_order, rights, research_limit_minor_units)
      VALUES (${role}::uuid, ${id}::uuid, 'role', 'Forschung', 9, ARRAY['research'], 100001)`;
    const ben = await player();
    await crews.apply(ben, id);
    await crews.invite(all.find((member) => member.leader)!.id, ben);
    const promote = () => crews.assign(anna, ben, ranks[2]!.id, [role]);
    await expect(promote()).rejects.toMatchObject({ code: "CREW_FORBIDDEN" });
    await sql`UPDATE crew_positions SET research_limit_minor_units = 100000
      WHERE id = ${role}::uuid`;
    await promote();
  });

  it("needs a laboratory and enough materials", async () => {
    const { id, leader } = await crewWith(0);
    const plain = await base({ type: "crew", id }, ["factory"]);
    const lab = await base({ type: "crew", id }, ["lab"]);
    const start = (baseId: string) =>
      development.startResearch(leader, { id: randomUUID(), technology: "materials", baseId });
    await expect(start(plain.id)).rejects.toMatchObject({ code: "MODULE_REQUIRED" });
    await expect(start(lab.id)).rejects.toMatchObject({ code: "INSUFFICIENT_ITEMS" });
    expect(await balance("crew", id)).toBe(cents(100_000));
    const own = await base({ type: "player", id: leader }, []);
    const shipId = (await ships.overview(leader)).ships[0]!.id;
    await expect(
      bases.extend(leader, { id: randomUUID(), shipId, baseId: own.id, kind: "lab" }),
    ).rejects.toMatchObject({ code: "CREW_REQUIRED" });
    expect(moduleCosts.lab.credits).toBeGreaterThan(0);
  });

  it("makes research and staff count in bases", async () => {
    const { id, leader } = await crewWith(0);
    const site = await base({ type: "crew", id }, ["factory", "extractor"]);
    const view = async () =>
      (await bases.overview(leader)).planets.flatMap((planet) => planet.bases)[0]!;
    expect(await view()).toMatchObject({ jobDurationFactor: 1, production: { unitsPerHour: 12 } });
    await setLevel(id, "geology", 5);
    await setLevel(id, "automation", 2);
    const engineer = randomUUID();
    await development.hire(leader, { id: engineer, role: "engineer" });
    await development.assign(leader, engineer, { type: "base", id: site.id });
    const improved = await view();
    expect(improved.production!.unitsPerHour).toBe(15);
    expect(improved.jobDurationFactor).toBeCloseTo(1 / 1.1 / 1.1);
    await sql`UPDATE crews SET staff_resting = true WHERE id = ${id}::uuid`;
    expect((await view()).jobDurationFactor).toBeCloseTo(1 / 1.1);
  });

  it("hires, assigns and dismisses staff by separate rights", async () => {
    const { id, leader, members } = await crewWith(1);
    const [anna] = members as [string];
    const site = await base({ type: "crew", id }, []);
    const person = { id: randomUUID(), role: "scientist" };
    await expect(development.hire(anna, person)).rejects.toMatchObject({ code: "CREW_FORBIDDEN" });
    await allow(id, ["staff_hire"]);
    await Promise.all([development.hire(anna, person), development.hire(anna, person)]);
    expect(await balance("crew", id)).toBe(cents(100_000 - 700));
    const place = { type: "base", id: site.id };
    await expect(development.assign(anna, person.id, place)).rejects.toMatchObject({
      code: "CREW_FORBIDDEN",
    });
    await expect(development.dismiss(anna, person.id)).rejects.toMatchObject({
      code: "CREW_FORBIDDEN",
    });
    await expect(
      development.assign(leader, person.id, { type: "ship", id: "unknown" }),
    ).rejects.toMatchObject({ code: "WORKPLACE_NOT_FOUND" });
    await development.assign(leader, person.id, place);
    await crews.exclude(leader, anna, "Test");
    const { staff } = await development.overview(leader);
    expect(staff.people).toMatchObject([{ role: "scientist", placeName: "Testbasis" }]);
    await development.dismiss(leader, person.id);
    // A late repetition of the order does not hire the same person again.
    await development.hire(leader, person);
    expect((await development.overview(leader)).staff.people).toHaveLength(0);
  });

  it("limits staff in total and at each place", async () => {
    const { id, leader } = await crewWith(0);
    const site = await base({ type: "crew", id }, []);
    const place = { type: "base", id: site.id };
    const people = Array.from({ length: developmentConfig.maxStaff }, () => randomUUID());
    for (const person of people) await development.hire(leader, { id: person, role: "engineer" });
    await expect(
      development.hire(leader, { id: randomUUID(), role: "engineer" }),
    ).rejects.toMatchObject({ code: "STAFF_LIMIT" });
    for (const person of people.slice(0, 3)) await development.assign(leader, person, place);
    await expect(development.assign(leader, people[3]!, place)).rejects.toMatchObject({
      code: "WORKPLACE_FULL",
    });
  });

  it("pays salaries every hour and lets unpaid staff rest", async () => {
    const { id, leader, members } = await crewWith(1);
    await development.hire(leader, { id: randomUUID(), role: "engineer" });
    await fund(id, 20);
    wait(2 * hour);
    await Promise.all([development.settle(), development.settle()]);
    expect(await balance("crew", id)).toBe(cents(4));
    expect(await notices(members[0]!, "crew.finance")).toBe(1);
    wait(5 * hour);
    await development.settle();
    let view = await development.overview(members[0]!);
    expect(view.staff.resting).toBe(true);
    expect(view.finances).toMatchObject({ hourlyMinorUnits: "800", hoursLeft: 0, details: null });
    expect(await notices(members[0]!, "crew.staff.resting")).toBe(1);
    expect(await balance("crew", id)).toBe(cents(4));
    // No debts have piled up.
    await fund(id, 1_000);
    wait(hour);
    await development.settle();
    view = await development.overview(leader);
    expect(view.staff.resting).toBe(false);
    expect(await balance("crew", id)).toBe(cents(992));
    expect(view.finances.details!.wagesMinorUnits).toBe("800");
    expect(view.finances.details!.report.kinds).toContainEqual({
      kind: "staff",
      incomeMinorUnits: "0",
      expensesMinorUnits: String(cents(500 + 16 + 8)),
    });
    const booked = (await crews.overview(leader)).crew!.transactions;
    expect(booked.some((entry) => entry.kind === "staff" && entry.playerName === null)).toBe(true);
  });

  it("completes a project with deliveries that the treasury pays", async () => {
    const { id, leader, members } = await crewWith(2);
    const [anna, ben] = members as [string, string];
    await allow(id, ["projects_start", "projects_tasks"]);
    const project = { id: randomUUID(), kind: "academy" };
    await Promise.all([
      development.startProject(anna, project),
      development.startProject(anna, project),
    ]);
    expect(await balance("crew", id)).toBe(cents(96_000));
    await development.assignTask(anna, {
      projectId: project.id,
      itemId: plate,
      assigneeId: ben,
    });
    expect(await notices(ben, "crew.project.task")).toBe(1);

    for (const member of [anna, ben]) {
      const hold = await holdOf(member);
      await stock("ship", hold.ownerId);
    }
    const [annaHold, benHold] = [await holdOf(anna), await holdOf(ben)];
    const delivery = {
      id: randomUUID(),
      projectId: project.id,
      itemId: plate,
      quantity: 40,
      containerId: benHold.id,
    };
    await expect(
      development.deliver(anna, { ...delivery, containerId: annaHold.id }),
    ).rejects.toMatchObject({ code: "TASK_ASSIGNED" });
    await expect(
      development.deliver(ben, { ...delivery, containerId: annaHold.id }),
    ).rejects.toMatchObject({ statusCode: 403 });
    await expect(development.deliver(ben, { ...delivery, quantity: 41 })).rejects.toMatchObject({
      code: "DELIVERY_TOO_LARGE",
    });
    const before = [await balance("crew", id), await balance("player", ben)] as const;
    await Promise.all([development.deliver(ben, delivery), development.deliver(ben, delivery)]);
    const paid = (await balance("player", ben)) - before[1];
    expect(paid).toBeGreaterThan(0n);
    expect(before[0] - (await balance("crew", id))).toBe(paid);

    // The responsible member leaves, the project belongs to the crew and goes on.
    await crews.leave(anna);
    let view = await development.overview(leader);
    expect(view.projects[0]).toMatchObject({ manager: null, startedAt: null });
    await stock("crew", id);
    const treasury = await balance("crew", id);
    await development.deliver(leader, {
      ...delivery,
      id: randomUUID(),
      itemId: "component.circuit",
      quantity: 30,
      containerId: null,
    });
    expect(await balance("crew", id)).toBe(treasury);
    expect((await development.overview(ben)).projects[0]!.finishesAt).not.toBeNull();
    wait(8 * hour);
    view = await development.overview(ben);
    expect(view.projects).toHaveLength(0);
    expect(view.facilities.find((entry) => entry.kind === "academy")!.level).toBe(1);
    expect(view.staff.limit).toBe(developmentConfig.maxStaff + developmentConfig.academyStaff);
    expect(await notices(ben, "crew.project")).toBe(1);
  });

  it("enlarges storage and fleet with projects", async () => {
    const { id, leader } = await crewWith(0, 500_000);
    const before = (await crews.overview(leader)).crew!.storage;
    for (const kind of ["depot", "hangar"] as const) {
      const projectId = randomUUID();
      await development.startProject(leader, { id: projectId, kind });
      await sql`UPDATE crew_project_tasks SET delivered = required
        WHERE project_id = ${projectId}::uuid`;
      await sql`UPDATE crew_projects SET started_at = ${clock.toISOString()},
        finishes_at = ${clock.toISOString()} WHERE id = ${projectId}::uuid`;
    }
    await development.settle();
    const { storage: larger } = (await crews.overview(leader)).crew!;
    expect(larger.capacityUnits).toBe(before.capacityUnits + developmentConfig.depotUnits);
    // The price of the next extension stays the same.
    expect(larger.extension!.costMinorUnits).toBe(before.extension!.costMinorUnits);
    await crews.extendStorage(leader, larger.capacityUnits);
    expect((await crews.overview(leader)).crew!.storage.capacityUnits).toBe(
      before.extension!.units + developmentConfig.depotUnits,
    );
    expect((await fleet.overview(leader)).maxShips).toBe(20 + developmentConfig.hangarShips);
    expect(id).toBeTruthy();
  });

  it("returns the unused value of cancelled projects", async () => {
    const { id, leader } = await crewWith(0);
    const project = { id: randomUUID(), kind: "depot" };
    await development.startProject(leader, project);
    await Promise.all([
      development.cancelProject(leader, project.id),
      development.cancelProject(leader, project.id),
    ]);
    expect(await balance("crew", id)).toBe(cents(100_000));
    // A late repetition of the order does not start it again.
    await development.startProject(leader, project);
    expect((await development.overview(leader)).projects).toHaveLength(0);
  });

  it("refunds running research and projects when the crew is dissolved", async () => {
    const { id, name, leader } = await crewWith(0);
    await stock("crew", id, 100);
    const lab = await base({ type: "crew", id }, ["lab"]);
    await development.hire(leader, { id: randomUUID(), role: "scientist" });
    await development.startProject(leader, { id: randomUUID(), kind: "hangar" });
    const research = { id: randomUUID(), technology: "materials", baseId: lab.id };
    await development.startResearch(leader, research);
    wait(hour);
    await crews.dissolve(leader, name);
    const { settlements } = await crews.overview(leader);
    const settlement = settlements.find((entry) => entry.id === id)!;
    const materials = salvagePrice(plate) * 8n + salvagePrice("component.circuit") * 2n;
    expect(BigInt(settlement.projectsMinorUnits)).toBe(
      cents(6_000) + (cents(800) + materials) / 2n,
    );
    expect(await sql`SELECT 1 FROM crew_staff WHERE crew_id = ${id}::uuid`).toHaveLength(0);
  });

  it("warns all members about high expenses", async () => {
    const { id, leader, members } = await crewWith(1, 7_000);
    await development.startProject(leader, { id: randomUUID(), kind: "academy" });
    expect(await notices(members[0]!, "crew.expense")).toBe(1);
    await fund(id, 100_000);
    await development.startProject(leader, { id: randomUUID(), kind: "depot" });
    expect(await notices(members[0]!, "crew.expense")).toBe(1);
  });

  it("is served over HTTP", async () => {
    const { leader } = await crewWith(0);
    const login = await fetch(baseUrl + "/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: leader + "@example.invalid", password }),
    });
    const { csrfToken } = (await login.json()) as { csrfToken: string };
    const cookie = login.headers.get("set-cookie")!.split(";")[0]!;
    const post = (action: string, body: object, token = csrfToken) =>
      fetch(baseUrl + "/api/crew/development/" + action, {
        method: "POST",
        headers: { "content-type": "application/json", cookie, "x-csrf-token": token },
        body: JSON.stringify(body),
      });
    const person = { id: randomUUID(), role: "mechanic" };
    expect((await post("hire", person, "wrong")).status).toBe(403);
    expect((await post("hire", { ...person, role: "pilot" })).status).toBe(400);
    expect((await post("hire", person)).status).toBe(200);
    expect((await post("assign", { id: person.id, placeType: null })).status).toBe(200);
    const project = { id: randomUUID(), kind: "depot" };
    expect((await post("project", project)).status).toBe(200);
    const task = { projectId: project.id, itemId: plate };
    expect((await post("task", { ...task, assigneeId: leader })).status).toBe(200);
    const delivery = { ...task, id: randomUUID(), quantity: 1, containerId: null };
    expect((await post("deliver", delivery)).status).toBe(409);
    expect((await post("cancel-project", { id: project.id })).status).toBe(200);
    expect((await post("dismiss", { id: person.id })).status).toBe(200);
    const response = await fetch(baseUrl + "/api/crew/development", { headers: { cookie } });
    expect(await response.json()).toMatchObject({ projects: [], staff: { people: [] } });
  });
});
