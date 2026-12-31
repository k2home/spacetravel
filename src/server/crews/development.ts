import { randomInt } from "node:crypto";
import type { Sql, TransactionSql } from "postgres";
import { baseConfig } from "../bases/rules.js";
import { AppError } from "../errors.js";
import type { InventoryService } from "../inventory/service.js";
import { storageConfig } from "../inventory/storage.js";
import { tradeConfig, type TradeService } from "../market/trade.js";
import { notifyCrew } from "./notices.js";
import { referencePrice } from "./salvage.js";
import type { CrewActor, CrewRight, CrewService } from "./service.js";
import {
  developmentConfig,
  facilityLevel,
  levelCost,
  projectCosts,
  projectKinds,
  quicker,
  staffAt,
  staffFactor,
  technologies,
  technologyIds,
  technologyLevels,
  type LevelCost,
  type ProjectKind,
  type StaffRole,
  type TechnologyId,
  type TechnologyLevels,
} from "./technology.js";
import { cancelDevelopment } from "./windup.js";
import { eachDue } from "../dueWork.js";

const hourMs = 3_600_000;
const weekMs = 7 * 24 * hourMs;
const names = [
  ["Ada", "Aris", "Bela", "Cleo", "Dara", "Emin", "Finn", "Ilka", "Juno", "Kai", "Lio", "Mika"],
  ["Adler", "Brandt", "Castor", "Demir", "Falk", "Hartung", "Ivers", "Kepler", "Lund", "Novak"],
  ["Orlov", "Petri", "Quint", "Reyes", "Sorel", "Tamm", "Ulm", "Voss", "Winter", "Zeman"],
] as const;

type PlaceType = "base" | "ship" | "project";
/** Where each profession is of use. */
const workplaces: Readonly<Record<StaffRole, readonly PlaceType[]>> = {
  engineer: ["base", "project"],
  scientist: ["base"],
  mechanic: ["ship"],
};

interface ResearchRow {
  id: string;
  technology: TechnologyId;
  level: number;
  base_id: string | null;
  started_at: Date | string;
  finishes_at: Date | string;
}
interface ProjectRow {
  id: string;
  kind: ProjectKind;
  level: number;
  manager_id: string | null;
  manager_name: string | null;
  created_at: Date | string;
  started_at: Date | string | null;
  finishes_at: Date | string | null;
  completed: boolean;
}
interface TaskRow {
  project_id: string;
  item_id: string;
  required: number;
  delivered: number;
  assignee_id: string | null;
  assignee_name: string | null;
}
interface StaffRow {
  id: string;
  role: StaffRole;
  name: string;
  base_id: string | null;
  ship_id: string | null;
  project_id: string | null;
}

export interface DeliveryInput {
  /** Chosen by the client. A repetition with the same id delivers nothing twice. */
  readonly id: string;
  readonly projectId: string;
  readonly itemId: string;
  readonly quantity: number;
  /** Own inventory or hold of an own ship. Empty takes the goods from the storage of the crew. */
  readonly containerId: string | null;
}

/** Research, staff and projects that a crew pays from its treasury. */
export class CrewDevelopmentService {
  constructor(
    private readonly sql: Sql,
    private readonly crews: CrewService,
    private readonly inventory: InventoryService,
    private readonly trade: TradeService,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async overview(playerId: string) {
    await this.settle();
    const market = await this.trade.overview(playerId);
    const itemNames = await this.itemNames();
    const item = (itemId: string) => itemNames.get(itemId) ?? itemId;
    return this.crews.act(playerId, async (tx, actor) => {
      const crewId = actor.crew.id;
      const levels = await technologyLevels(tx, { type: "crew", id: crewId });
      const institutes = await facilityLevel(tx, crewId, "institute");
      const research = await tx<ResearchRow[]>`SELECT * FROM crew_research
        WHERE crew_id = ${crewId}::uuid AND NOT completed ORDER BY finishes_at, id`;
      const bases = await this.bases(tx, crewId);
      const scientists = await staffAt(
        tx,
        "scientist",
        "base_id",
        bases.map((base) => base.id),
      );
      const projects = await this.projects(tx, crewId);
      const tasks = await tx<TaskRow[]>`SELECT task.*, account.player_name AS assignee_name
        FROM crew_project_tasks task LEFT JOIN accounts account ON account.id = task.assignee_id
        WHERE task.crew_id = ${crewId}::uuid ORDER BY task.item_id`;
      const staff = await this.staff(tx, crewId);
      const ships = await this.ships(tx, crewId);
      const members = await tx<Array<{ id: string; name: string }>>`
        SELECT member.player_id AS id, account.player_name AS name
        FROM crew_members member JOIN accounts account ON account.id = member.player_id
        WHERE member.crew_id = ${crewId}::uuid ORDER BY lower(account.player_name)`;
      const [crew] = await tx<Array<{ staff_resting: boolean; payroll_at: Date | string }>>`
        SELECT staff_resting, payroll_at FROM crews WHERE id = ${crewId}::uuid`;
      const storage = await tx<Array<{ item_id: string; quantity: number }>>`
        SELECT stack.item_id, sum(stack.quantity)::int AS quantity
        FROM inventory_stacks stack JOIN inventory_containers container
          ON container.id = stack.container_id
        WHERE container.owner_type = 'crew' AND container.owner_id = ${crewId}
          AND stack.attributes = '{}'::jsonb GROUP BY stack.item_id`;
      const stock = new Map(storage.map((entry) => [entry.item_id, entry.quantity]));
      const costView = (cost: LevelCost) => ({
        creditsMinorUnits: minorUnits(cost.credits),
        seconds: cost.seconds,
        materials: Object.entries(cost.materials).map(([itemId, quantity]) => ({
          itemId,
          name: item(itemId),
          quantity,
          inStorage: stock.get(itemId) ?? 0,
        })),
      });
      const placeName = (entry: StaffRow) =>
        entry.base_id
          ? bases.find((base) => base.id === entry.base_id)?.name
          : entry.ship_id
            ? ships.find((ship) => ship.id === entry.ship_id)?.name
            : undefined;
      return {
        serverTime: this.now().toISOString(),
        crewName: actor.crew.name,
        currency: tradeConfig.currency,
        rights: developmentRights.filter((right) => actor.rights.has(right)),
        treasuryMinorUnits: (await this.balance(tx, crewId)).toString(),
        researchBudgetMinorUnits: await this.researchBudget(tx, actor),
        members,
        technologies: technologyIds.map((id) => {
          const { branch, requires, cost } = technologies[id];
          const current = research.find((entry) => entry.technology === id);
          return {
            id,
            branch,
            level: levels[id],
            missing: missingFor(id, levels),
            requires: Object.entries(requires).map(([required, level]) => ({
              id: required as TechnologyId,
              level,
            })),
            next: costView(levelCost(cost, levels[id] + 1)),
            running: current
              ? { startedAt: iso(current.started_at), finishesAt: iso(current.finishes_at) }
              : null,
          };
        }),
        labs: bases
          .filter((base) => base.labs > 0)
          .map((base) => ({
            baseId: base.id,
            name: base.name,
            free: base.labs - research.filter((entry) => entry.base_id === base.id).length,
            durationFactor: researchFactor(scientists.get(base.id) ?? 0, institutes),
          })),
        staff: {
          resting: crew!.staff_resting,
          nextPaymentAt: iso(crew!.payroll_at),
          limit: await this.staffLimit(tx, crewId),
          roles: (Object.keys(developmentConfig.staff) as StaffRole[]).map((role) => ({
            role,
            workplaces: workplaces[role],
            hireMinorUnits: minorUnits(developmentConfig.staff[role].hireCredits),
            hourlyMinorUnits: hourlyWages([role], levels).toString(),
          })),
          people: staff.map((entry) => ({
            id: entry.id,
            role: entry.role,
            name: entry.name,
            place: placeOf(entry),
            placeName: placeName(entry) ?? null,
          })),
          places: [
            ...bases.map(({ id, name }) => ({ type: "base" as const, id, name })),
            ...ships.map(({ id, name }) => ({ type: "ship" as const, id, name })),
          ],
        },
        projects: projects
          .filter((project) => !project.completed)
          .map((project) => ({
            id: project.id,
            kind: project.kind,
            level: project.level,
            manager: project.manager_id
              ? { id: project.manager_id, name: project.manager_name! }
              : null,
            startedAt: project.started_at ? iso(project.started_at) : null,
            finishesAt: project.finishes_at ? iso(project.finishes_at) : null,
            tasks: tasks
              .filter((task) => task.project_id === project.id)
              .map((task) => ({
                itemId: task.item_id,
                name: item(task.item_id),
                required: task.required,
                delivered: task.delivered,
                priceMinorUnits: deliveryPrice(task.item_id).toString(),
                assignee: task.assignee_id
                  ? { id: task.assignee_id, name: task.assignee_name! }
                  : null,
                inStorage: stock.get(task.item_id) ?? 0,
              })),
          })),
        facilities: projectKinds.map((kind) => {
          const own = projects.filter((project) => project.kind === kind);
          const level = own.filter((project) => project.completed).length;
          return {
            kind,
            level,
            running: own.length > level,
            next: costView(levelCost(projectCosts[kind], level + 1)),
          };
        }),
        finances: await this.finances(tx, actor, staff, levels),
        /** Everything the crew owns together. */
        assets: {
          planets: await this.count(tx`SELECT count(*)::int AS count FROM planet_claims
            WHERE owner_type = 'crew' AND owner_id = ${crewId} AND status = 'owned'`),
          bases: bases.length,
          ships: ships.length,
          staff: staff.length,
          research: technologyIds.reduce((sum, id) => sum + levels[id], 0),
          runningResearch: research.length,
          projects: projects.filter((project) => !project.completed).length,
          storedItems: storage.reduce((sum, entry) => sum + entry.quantity, 0),
        },
        /** Own storages, for deliveries to projects. */
        containers: market.containers.map((container) => ({
          id: container.id,
          name: container.name,
          stacks: container.stacks.map(({ itemId, quantity }) => ({ itemId, quantity })),
        })),
      };
    });
  }

  /** Paid at once. A running research continues whatever happens to the member who started it. */
  async startResearch(
    playerId: string,
    input: { readonly id: string; readonly technology: string; readonly baseId: string },
  ): Promise<void> {
    if (!Object.hasOwn(technologies, input.technology)) throw invalid("technology");
    const technology = input.technology as TechnologyId;
    await this.settle();
    await this.crews.act(playerId, async (tx, actor) => {
      assertRight(actor, "research");
      const crewId = actor.crew.id;
      const [known] = await tx<Array<{ crew_id: string; technology: string }>>`
        SELECT crew_id, technology FROM crew_research WHERE id = ${input.id}::uuid`;
      if (known?.crew_id === crewId && known.technology === technology) return;
      if (known) throw conflict();
      const running = await tx<ResearchRow[]>`SELECT * FROM crew_research
        WHERE crew_id = ${crewId}::uuid AND NOT completed`;
      if (running.some((entry) => entry.technology === technology)) {
        throw new AppError("This research is already running", 409, "RESEARCH_RUNNING");
      }
      const levels = await technologyLevels(tx, { type: "crew", id: crewId });
      if (missingFor(technology, levels).length) {
        throw new AppError("Other research comes first", 409, "RESEARCH_REQUIRED");
      }
      // Demolishing a laboratory locks the same row.
      await tx`SELECT 1 FROM bases WHERE id = ${input.baseId}::uuid FOR UPDATE`;
      const base = (await this.bases(tx, crewId)).find((entry) => entry.id === input.baseId);
      if (!base?.labs) throw new AppError("A laboratory is required", 409, "MODULE_REQUIRED");
      if (running.filter((entry) => entry.base_id === base.id).length >= base.labs) {
        throw new AppError("All laboratories are in use", 409, "BASE_BUSY");
      }
      const level = levels[technology] + 1;
      const cost = levelCost(technologies[technology].cost, level);
      const price = minorUnits(cost.credits);
      const budget = await this.researchBudget(tx, actor);
      if (budget !== null && BigInt(budget) < BigInt(price)) {
        throw new AppError("This exceeds your research budget", 403, "RESEARCH_LIMIT");
      }
      const storageId = await this.storageId(tx, crewId);
      for (const [itemId, quantity] of Object.entries(cost.materials)) {
        const taken = await this.inventory.take(tx, {
          containerId: storageId,
          actor: { type: "player", id: playerId },
          authorizedAs: { type: "crew", id: crewId },
          itemId,
          quantity,
          operationKey: `crew-research:${input.id}:${itemId}`,
          eventType: "items.consumed",
          metadata: { crewId, technology, level },
        });
        if (!taken) throw missingItems();
      }
      await this.crews.pay(tx, crewId, playerId, price, `crew-research:${input.id}`, "research");
      const scientists = await staffAt(tx, "scientist", "base_id", [base.id]);
      const factor = researchFactor(
        scientists.get(base.id) ?? 0,
        await facilityLevel(tx, crewId, "institute"),
      );
      const now = this.now();
      await tx`INSERT INTO crew_research
        (id, crew_id, technology, level, base_id, cost_minor_units, started_at, finishes_at)
        VALUES (${input.id}::uuid, ${crewId}::uuid, ${technology}, ${level}, ${base.id}::uuid,
          ${price}, ${now.toISOString()}, ${after(now, Math.ceil(cost.seconds * factor))})`;
      const subject = `${technology}:${level}`;
      await this.crews.log(tx, crewId, "decision", "research.started", actor.name, subject);
    });
  }

  async hire(playerId: string, input: { readonly id: string; readonly role: string }) {
    if (!Object.hasOwn(developmentConfig.staff, input.role)) throw invalid("role");
    const role = input.role as StaffRole;
    await this.crews.act(playerId, async (tx, actor) => {
      assertRight(actor, "staff_hire");
      const crewId = actor.crew.id;
      const key = `crew-staff:${input.id}`;
      // Also recognises somebody who has been dismissed in the meantime.
      const [known] = await tx`SELECT 1 FROM money_operations WHERE idempotency_key = ${key}`;
      if (known) return;
      const staff = await this.staff(tx, crewId);
      if (staff.length >= (await this.staffLimit(tx, crewId))) {
        throw new AppError("The crew has too many employees", 409, "STAFF_LIMIT");
      }
      const now = this.now();
      if (staff.length === 0) {
        await tx`UPDATE crews SET staff_resting = false, payroll_at = ${after(now, 3_600)}
          WHERE id = ${crewId}::uuid`;
      }
      const price = minorUnits(developmentConfig.staff[role].hireCredits);
      await this.crews.pay(tx, crewId, playerId, price, key, "staff");
      const lastNames = [...names[1], ...names[2]];
      const name = `${names[0][randomInt(names[0].length)]} ${lastNames[randomInt(lastNames.length)]}`;
      await tx`INSERT INTO crew_staff (id, crew_id, role, name, hired_at)
        VALUES (${input.id}::uuid, ${crewId}::uuid, ${role}, ${name}, ${now.toISOString()})`;
      await this.crews.log(tx, crewId, "action", "staff.hired", actor.name, name);
    });
  }

  async dismiss(playerId: string, staffId: string): Promise<void> {
    await this.crews.act(playerId, async (tx, actor) => {
      assertRight(actor, "staff_dismiss");
      const [person] = await tx<Array<{ name: string }>>`DELETE FROM crew_staff
        WHERE id = ${staffId}::uuid AND crew_id = ${actor.crew.id}::uuid RETURNING name`;
      if (!person) return;
      await this.crews.log(tx, actor.crew.id, "action", "staff.dismissed", actor.name, person.name);
    });
  }

  /** Without a place the employee waits for work and still gets a salary. */
  async assign(
    playerId: string,
    staffId: string,
    place: { readonly type: string; readonly id: string } | null,
  ): Promise<void> {
    await this.crews.act(playerId, async (tx, actor) => {
      assertRight(actor, "staff_assign");
      const crewId = actor.crew.id;
      const staff = await this.staff(tx, crewId);
      const person = staff.find((entry) => entry.id === staffId);
      if (!person) throw new AppError("Employee not found", 404, "STAFF_NOT_FOUND");
      if (place) {
        const available =
          place.type === "base"
            ? await this.bases(tx, crewId)
            : place.type === "ship"
              ? await this.ships(tx, crewId)
              : place.type === "project"
                ? (await this.projects(tx, crewId)).filter((entry) => entry.finishes_at === null)
                : [];
        if (!available.some((entry) => entry.id === place.id)) {
          throw new AppError("Workplace not found", 404, "WORKPLACE_NOT_FOUND");
        }
        if (!workplaces[person.role].includes(place.type as PlaceType)) {
          throw new AppError("This job does not fit the profession", 409, "WRONG_PROFESSION");
        }
        const colleagues = staff.filter(
          (entry) =>
            entry.id !== staffId &&
            entry.role === person.role &&
            placeOf(entry)?.id === place.id &&
            placeOf(entry)?.type === place.type,
        );
        if (colleagues.length >= developmentConfig.maxStaffPerPlace) {
          throw new AppError("There is no more work at this place", 409, "WORKPLACE_FULL");
        }
      }
      const at = (type: PlaceType) => (place?.type === type ? place.id : null);
      await tx`UPDATE crew_staff SET base_id = ${at("base")}::uuid, ship_id = ${at("ship")},
        project_id = ${at("project")}::uuid WHERE id = ${staffId}::uuid`;
      await this.crews.log(tx, crewId, "action", "staff.assigned", actor.name, person.name);
    });
  }

  /** Pays the fixed costs. Construction starts as soon as all materials are delivered. */
  async startProject(playerId: string, input: { readonly id: string; readonly kind: string }) {
    if (!Object.hasOwn(projectCosts, input.kind)) throw invalid("kind");
    const kind = input.kind as ProjectKind;
    await this.settle();
    await this.crews.act(playerId, async (tx, actor) => {
      assertRight(actor, "projects_start");
      const crewId = actor.crew.id;
      const key = `crew-project:${input.id}`;
      // Also recognises a project that has been cancelled in the meantime.
      const [known] = await tx`SELECT 1 FROM money_operations WHERE idempotency_key = ${key}`;
      if (known) return;
      const own = (await this.projects(tx, crewId)).filter((entry) => entry.kind === kind);
      if (own.some((entry) => !entry.completed)) {
        throw new AppError("This project is already running", 409, "PROJECT_RUNNING");
      }
      const level = own.length + 1;
      const cost = levelCost(projectCosts[kind], level);
      const price = minorUnits(cost.credits);
      await this.crews.pay(tx, crewId, playerId, price, key, "project");
      await tx`INSERT INTO crew_projects
        (id, crew_id, kind, level, manager_id, cost_minor_units, created_at)
        VALUES (${input.id}::uuid, ${crewId}::uuid, ${kind}, ${level}, ${playerId}::uuid, ${price},
          ${this.now().toISOString()})`;
      for (const [itemId, required] of Object.entries(cost.materials)) {
        await tx`INSERT INTO crew_project_tasks (project_id, crew_id, item_id, required)
          VALUES (${input.id}::uuid, ${crewId}::uuid, ${itemId}, ${required})`;
      }
      const subject = `${kind}:${level}`;
      await this.crews.log(tx, crewId, "decision", "project.started", actor.name, subject);
    });
  }

  /** The value that is not used up yet goes back to the treasury. */
  async cancelProject(playerId: string, projectId: string): Promise<void> {
    await this.settle();
    await this.crews.act(playerId, async (tx, actor) => {
      assertRight(actor, "projects_start");
      const crewId = actor.crew.id;
      const project = (await this.projects(tx, crewId)).find((entry) => entry.id === projectId);
      if (!project || project.completed) return;
      const value = await cancelDevelopment(tx, crewId, this.now(), projectId);
      if (value > 0n) {
        const key = `crew-project:${projectId}:refund`;
        await this.crews.pay(tx, crewId, playerId, `-${value}`, key, "project");
      }
      const subject = `${project.kind}:${project.level}`;
      await this.crews.log(tx, crewId, "decision", "project.cancelled", actor.name, subject);
    });
  }

  /** Gives a delivery to one member, or opens it for everybody again. */
  async assignTask(
    playerId: string,
    input: {
      readonly projectId: string;
      readonly itemId: string;
      readonly assigneeId: string | null;
    },
  ): Promise<void> {
    await this.crews.act(playerId, async (tx, actor) => {
      assertRight(actor, "projects_tasks");
      const crewId = actor.crew.id;
      const { task, project } = await this.task(tx, crewId, input.projectId, input.itemId);
      if (task.assignee_id === input.assigneeId) return;
      if (input.assigneeId !== null) {
        const [member] = await tx`SELECT 1 FROM crew_members
          WHERE player_id = ${input.assigneeId}::uuid AND crew_id = ${crewId}::uuid`;
        if (!member) throw new AppError("Crew member not found", 404, "MEMBER_NOT_FOUND");
      }
      await tx`UPDATE crew_project_tasks SET assignee_id = ${input.assigneeId}::uuid
        WHERE project_id = ${project.id}::uuid AND item_id = ${input.itemId}`;
      const subject = `${project.kind}:${project.level}`;
      await this.crews.log(tx, crewId, "action", "project.task", actor.name, subject);
      if (input.assigneeId !== null && input.assigneeId !== playerId) {
        await notifyCrew(tx, crewId, "crew.project.task", subject, this.now(), input.assigneeId);
      }
    });
  }

  /** Own goods are paid for by the treasury, goods from the storage already belong to the crew. */
  async deliver(playerId: string, input: DeliveryInput): Promise<void> {
    const { id, itemId, quantity, containerId } = input;
    if (!Number.isInteger(quantity) || quantity < 1) throw invalid("quantity");
    // Opens the wallet on first use.
    await this.trade.openWallet(playerId);
    await this.crews.act(playerId, async (tx, actor) => {
      const crewId = actor.crew.id;
      const key = `crew-delivery:${playerId}:${id}`;
      const [known] = await tx`SELECT 1 FROM inventory_operations WHERE idempotency_key = ${key}`;
      if (known) return;
      const { task, project } = await this.task(tx, crewId, input.projectId, itemId);
      if (quantity > task.required - task.delivered) {
        throw new AppError("The project needs less", 409, "DELIVERY_TOO_LARGE");
      }
      if (containerId === null) assertRight(actor, "storage_goods");
      else {
        if (task.assignee_id !== null && task.assignee_id !== playerId) {
          throw new AppError("Another member takes care of this", 409, "TASK_ASSIGNED");
        }
        await this.assertOwn(tx, containerId);
      }
      const taken = await this.inventory.take(tx, {
        containerId: containerId ?? (await this.storageId(tx, crewId)),
        actor: { type: "player", id: playerId },
        ...(containerId === null ? { authorizedAs: { type: "crew" as const, id: crewId } } : {}),
        itemId,
        quantity,
        operationKey: key,
        eventType: "items.consumed",
        metadata: { crewId, projectId: project.id },
      });
      if (!taken) throw missingItems();
      if (containerId !== null) {
        const price = (deliveryPrice(itemId) * BigInt(quantity)).toString();
        await this.lockAccounts(tx, crewId, playerId);
        await this.crews.pay(tx, crewId, playerId, price, key + ":cost", "project");
        await this.trade.payReward(tx, playerId, price, key + ":paid");
      }
      await tx`UPDATE crew_project_tasks SET delivered = delivered + ${quantity}
        WHERE project_id = ${project.id}::uuid AND item_id = ${itemId}`;
      const [open] = await tx`SELECT 1 FROM crew_project_tasks
        WHERE project_id = ${project.id}::uuid AND delivered < required LIMIT 1`;
      if (open) return;
      const engineers = await staffAt(tx, "engineer", "project_id", [project.id]);
      const factor = staffFactor(engineers.get(project.id) ?? 0);
      const seconds = levelCost(projectCosts[project.kind], project.level).seconds * factor;
      const now = this.now();
      await tx`UPDATE crew_projects SET started_at = ${now.toISOString()},
        finishes_at = ${after(now, Math.ceil(seconds))} WHERE id = ${project.id}::uuid`;
    });
  }

  /** Finishes research and projects, pays salaries and warns before the money runs out. */
  async settle(): Promise<void> {
    const now = this.now().toISOString();
    const due = await this.sql<Array<{ id: string }>>`SELECT id FROM crews
      WHERE payroll_at <= ${now}
        OR id IN (SELECT crew_id FROM crew_research WHERE NOT completed AND finishes_at <= ${now})
        OR id IN (SELECT crew_id FROM crew_projects WHERE NOT completed AND finishes_at <= ${now})
      ORDER BY id`;
    await eachDue(
      this.sql,
      "crew-development",
      due,
      ({ id }) => id,
      async ({ id }) => {
        await this.sql.begin(async (tx) => {
          // The crew may have been dissolved since.
          const [crew] = await tx<Array<{ payroll_at: Date | string }>>`SELECT payroll_at FROM crews
          WHERE id = ${id}::uuid FOR UPDATE`;
          if (!crew) return;
          await this.finishResearch(tx, id);
          await this.finishProjects(tx, id);
          await this.payroll(tx, id, new Date(crew.payroll_at));
        });
      },
    );
  }

  private async finishResearch(tx: TransactionSql, crewId: string): Promise<void> {
    const done = await tx<Array<{ technology: string; level: number; finishes_at: Date }>>`
      UPDATE crew_research SET completed = true WHERE crew_id = ${crewId}::uuid
        AND NOT completed AND finishes_at <= ${this.now().toISOString()}
      RETURNING technology, level, finishes_at`;
    for (const { technology, level, finishes_at: at } of done) {
      const subject = `${technology}:${level}`;
      await this.crews.log(tx, crewId, "decision", "research.finished", "", subject);
      await notifyCrew(tx, crewId, "crew.research", subject, new Date(at));
    }
  }

  private async finishProjects(tx: TransactionSql, crewId: string): Promise<void> {
    const done = await tx<
      Array<{ id: string; kind: ProjectKind; level: number; finishes_at: Date }>
    >`UPDATE crew_projects SET completed = true WHERE crew_id = ${crewId}::uuid
        AND NOT completed AND finishes_at <= ${this.now().toISOString()}
      RETURNING id, kind, level, finishes_at`;
    for (const { id, kind, level, finishes_at: at } of done) {
      await tx`UPDATE crew_staff SET project_id = NULL WHERE project_id = ${id}::uuid`;
      if (kind === "depot") {
        const units = developmentConfig.depotUnits;
        await tx`UPDATE inventory_containers SET revision = revision + 1, updated_at = now(),
            capacity_weight_grams = capacity_weight_grams
              + ${String(units * storageConfig.cargoUnitWeightGrams)}::bigint,
            capacity_volume_cm3 = capacity_volume_cm3
              + ${String(units * storageConfig.cargoUnitVolumeCm3)}::bigint
          WHERE owner_type = 'crew' AND owner_id = ${crewId}`;
      }
      const subject = `${kind}:${level}`;
      await this.crews.log(tx, crewId, "decision", "project.finished", "", subject);
      await notifyCrew(tx, crewId, "crew.project", subject, new Date(at));
    }
  }

  /** Without enough money the staff rests. It neither works nor runs up debts until it is paid. */
  private async payroll(tx: TransactionSql, crewId: string, dueAt: Date): Promise<void> {
    const now = this.now();
    if (dueAt > now) return;
    const hours = Math.floor((now.getTime() - dueAt.getTime()) / hourMs) + 1;
    const levels = await technologyLevels(tx, { type: "crew", id: crewId });
    const staff = await this.staff(tx, crewId);
    const wages = hourlyWages(
      staff.map((person) => person.role),
      levels,
    );
    await this.lockAccounts(tx, crewId);
    const balance = await this.balance(tx, crewId);
    const affordable = wages > 0n ? balance / wages : BigInt(hours);
    const paid = affordable < BigInt(hours) ? affordable : BigInt(hours);
    if (wages > 0n && paid > 0n) {
      const key = `crew:${crewId}:wages:${dueAt.getTime()}`;
      await this.crews.pay(tx, crewId, null, (wages * paid).toString(), key, "staff");
    }
    const resting = paid < BigInt(hours);
    const [before] = await tx<Array<{ staff_resting: boolean; finance_warned: boolean }>>`
      SELECT staff_resting, finance_warned FROM crews WHERE id = ${crewId}::uuid`;
    const running = wages + (await this.extractorCosts(tx, crewId));
    const short =
      running > 0n && balance - wages * paid < running * BigInt(developmentConfig.warningHours);
    await tx`UPDATE crews SET staff_resting = ${resting}, finance_warned = ${short},
      payroll_at = ${new Date(dueAt.getTime() + hours * hourMs).toISOString()}
      WHERE id = ${crewId}::uuid`;
    if (resting && !before!.staff_resting) {
      await notifyCrew(tx, crewId, "crew.staff.resting", "", now);
    } else if (short && !before!.finance_warned) {
      await notifyCrew(tx, crewId, "crew.finance", "", now);
    }
  }

  /** Totals are visible to all members, details only with the right to see the accounts. */
  private async finances(
    tx: TransactionSql,
    actor: CrewActor,
    staff: readonly StaffRow[],
    levels: TechnologyLevels,
  ) {
    const crewId = actor.crew.id;
    const wages = hourlyWages(
      staff.map((person) => person.role),
      levels,
    );
    const extractors = await this.extractorCosts(tx, crewId);
    const hourly = wages + extractors;
    const balance = await this.balance(tx, crewId);
    const detailed = actor.rights.has("treasury_view");
    return {
      hourlyMinorUnits: hourly.toString(),
      hoursLeft: hourly > 0n ? Number(balance / hourly) : null,
      warningHours: developmentConfig.warningHours,
      details: detailed
        ? {
            wagesMinorUnits: wages.toString(),
            extractorsMinorUnits: extractors.toString(),
            report: await this.report(tx, crewId),
          }
        : null,
    };
  }

  /** Income and expenses of the last seven days, compared with the seven days before. */
  private async report(tx: TransactionSql, crewId: string) {
    const now = this.now().getTime();
    const [week, start] = [new Date(now - weekMs), new Date(now - 2 * weekMs)];
    const rows = await tx<
      Array<{ kind: string; current: boolean; income: string; expenses: string }>
    >`SELECT kind, at > ${week.toISOString()} AS current,
        coalesce(sum(amount) FILTER (WHERE amount > 0), 0)::text AS income,
        coalesce(-sum(amount) FILTER (WHERE amount < 0), 0)::text AS expenses
      FROM (SELECT kind, amount_minor_units AS amount, created_at AS at FROM crew_transactions
          WHERE crew_id = ${crewId}::uuid
        -- Extractors pay directly, without an entry in the accounts of the crew.
        UNION ALL SELECT 'production', -abs(entry.amount_minor_units), entry.occurred_at
          FROM money_ledger_entries entry JOIN currency_accounts account
            ON account.id = entry.account_id
          WHERE account.owner_type = 'crew' AND account.owner_id = ${crewId}
            AND entry.operation_key LIKE 'base:%:cost') booking
      WHERE at > ${start.toISOString()} GROUP BY 1, 2 ORDER BY 1`;
    const sum = (current: boolean, side: "income" | "expenses") =>
      rows
        .filter((row) => row.current === current)
        .reduce((total, row) => total + BigInt(row[side]), 0n)
        .toString();
    const period = (current: boolean) => ({
      incomeMinorUnits: sum(current, "income"),
      expensesMinorUnits: sum(current, "expenses"),
    });
    return {
      current: period(true),
      previous: period(false),
      kinds: rows
        .filter((row) => row.current)
        .map((row) => ({
          kind: row.kind,
          incomeMinorUnits: row.income,
          expensesMinorUnits: row.expenses,
        })),
    };
  }

  /** What the member may still spend on research today. Null stands for no limit. */
  private async researchBudget(tx: TransactionSql, actor: CrewActor): Promise<string | null> {
    if (actor.leader) return null;
    if (!actor.rights.has("research")) return "0";
    const since = new Date(this.now().getTime() - 24 * hourMs).toISOString();
    const [used] = await tx<Array<{ amount: string }>>`
      SELECT coalesce(-sum(amount_minor_units), 0)::text AS amount FROM crew_transactions
      WHERE crew_id = ${actor.crew.id}::uuid AND player_id = ${actor.id}::uuid
        AND kind = 'research' AND created_at > ${since}`;
    const rest = actor.researchLimit - BigInt(used!.amount);
    return (rest > 0n ? rest : 0n).toString();
  }

  private async extractorCosts(tx: TransactionSql, crewId: string): Promise<bigint> {
    const extractors = await this.count(tx`SELECT count(*)::int AS count FROM base_modules module
      JOIN bases base ON base.id = module.base_id AND base.operating
      JOIN planet_claims claim ON claim.planet_id = base.planet_id
      WHERE claim.owner_type = 'crew' AND claim.owner_id = ${crewId}
        AND module.kind = 'extractor' AND module.completed`);
    return BigInt(minorUnits(extractors * baseConfig.extractorHourlyCredits));
  }

  private async count(query: PromiseLike<readonly unknown[]>): Promise<number> {
    const [row] = (await query) as Array<{ count: number }>;
    return row!.count;
  }

  private async staffLimit(tx: TransactionSql, crewId: string): Promise<number> {
    const { maxStaff, academyStaff } = developmentConfig;
    return maxStaff + academyStaff * (await facilityLevel(tx, crewId, "academy"));
  }

  private bases(tx: TransactionSql, crewId: string) {
    return tx<Array<{ id: string; name: string; labs: number }>>`SELECT base.id, base.name,
        (SELECT count(*)::int FROM base_modules module WHERE module.base_id = base.id
          AND module.kind = 'lab' AND module.completed) AS labs
      FROM bases base JOIN planet_claims claim ON claim.planet_id = base.planet_id
      WHERE claim.owner_type = 'crew' AND claim.owner_id = ${crewId}
      ORDER BY base.created_at, base.id`;
  }

  private ships(tx: TransactionSql, crewId: string) {
    return tx<Array<{ id: string; name: string }>>`SELECT crew_ship.ship_id AS id,
        COALESCE(crew_ship.state->>'name', (SELECT ship->>'name' FROM player_states player,
          jsonb_array_elements(player.state->'ships') ship
          WHERE player.player_id = COALESCE(crew_ship.pilot_id, crew_ship.crew_id)
            AND ship->>'id' = crew_ship.ship_id)) AS name
      FROM crew_ships crew_ship WHERE crew_ship.crew_id = ${crewId}::uuid ORDER BY name, id`;
  }

  private staff(tx: TransactionSql, crewId: string) {
    return tx<StaffRow[]>`SELECT * FROM crew_staff WHERE crew_id = ${crewId}::uuid
      ORDER BY hired_at, id`;
  }

  private projects(tx: TransactionSql, crewId: string) {
    return tx<ProjectRow[]>`SELECT project.*, account.player_name AS manager_name
      FROM crew_projects project LEFT JOIN accounts account ON account.id = project.manager_id
      WHERE project.crew_id = ${crewId}::uuid ORDER BY project.created_at, project.id`;
  }

  /** An open delivery of a project that is not under construction yet. */
  private async task(tx: TransactionSql, crewId: string, projectId: string, itemId: string) {
    const project = (await this.projects(tx, crewId)).find((entry) => entry.id === projectId);
    const [task] = await tx<Array<Omit<TaskRow, "assignee_name">>>`SELECT * FROM crew_project_tasks
      WHERE project_id = ${projectId}::uuid AND crew_id = ${crewId}::uuid
        AND item_id = ${itemId}`;
    if (!project || !task) throw new AppError("Project not found", 404, "PROJECT_NOT_FOUND");
    if (task.delivered >= task.required) {
      throw new AppError("This delivery is complete", 409, "DELIVERY_COMPLETE");
    }
    return { project, task };
  }

  private async assertOwn(tx: TransactionSql, containerId: string): Promise<void> {
    const [own] = await tx<Array<{ paused: boolean }>>`SELECT EXISTS (SELECT 1 FROM ship_trips trip
        WHERE container.owner_type = 'ship' AND trip.ship_id = container.owner_id
          AND trip.status = 'paused') AS paused
      FROM inventory_containers container
      WHERE container.id = ${containerId}::uuid AND owner_type IN ('player', 'ship')`;
    if (!own) throw new AppError("Inventory not found", 404, "INVENTORY_NOT_FOUND");
    if (own.paused) throw new AppError("This ship is in a fight", 409, "SHIP_BUSY");
  }

  /** All at once and in order, so parallel payments cannot block each other. */
  private async lockAccounts(tx: TransactionSql, crewId: string, playerId = ""): Promise<void> {
    await tx`SELECT 1 FROM currency_accounts WHERE currency_code = ${tradeConfig.currency.code}
        AND ((owner_type = 'crew' AND owner_id = ${crewId})
          OR (owner_type = 'treasury' AND owner_id = ${tradeConfig.treasuryId})
          OR (owner_type = 'player' AND owner_id = ${playerId}))
      ORDER BY id FOR UPDATE`;
  }

  private async balance(tx: TransactionSql, crewId: string): Promise<bigint> {
    const [account] = await tx<Array<{ balance: string }>>`
      SELECT balance_minor_units::text AS balance FROM currency_accounts
      WHERE owner_type = 'crew' AND owner_id = ${crewId}`;
    return BigInt(account!.balance);
  }

  private async storageId(tx: TransactionSql, crewId: string): Promise<string> {
    const [container] = await tx<Array<{ id: string }>>`SELECT id FROM inventory_containers
      WHERE owner_type = 'crew' AND owner_id = ${crewId}`;
    if (!container) throw new Error("The crew has no storage");
    return container.id;
  }

  private async itemNames(): Promise<ReadonlyMap<string, string>> {
    const rows = await this.sql<Array<{ item_id: string; display_name: string }>>`
      SELECT DISTINCT ON (item_id) item_id, display_name FROM item_definitions
      ORDER BY item_id, version DESC`;
    return new Map(rows.map((row) => [row.item_id, row.display_name]));
  }
}

const developmentRights = [
  "research",
  "staff_hire",
  "staff_dismiss",
  "staff_assign",
  "projects_start",
  "projects_tasks",
  "storage_goods",
] as const satisfies readonly CrewRight[];

function missingFor(technology: TechnologyId, levels: TechnologyLevels) {
  return Object.entries(technologies[technology].requires)
    .filter(([id, level]) => levels[id as TechnologyId] < level)
    .map(([id]) => id as TechnologyId);
}

function placeOf(person: StaffRow): { type: PlaceType; id: string } | null {
  if (person.base_id) return { type: "base", id: person.base_id };
  if (person.ship_id) return { type: "ship", id: person.ship_id };
  return person.project_id ? { type: "project", id: person.project_id } : null;
}

const researchFactor = (scientists: number, institutes: number) =>
  staffFactor(scientists) / (1 + institutes * developmentConfig.instituteBonus);

/** For one hour, in the smallest unit of the currency. */
export function hourlyWages(roles: readonly StaffRole[], levels: TechnologyLevels): bigint {
  return roles.reduce((sum, role) => {
    const full = Number(minorUnits(developmentConfig.staff[role].hourlyCredits));
    return sum + BigInt(quicker(full, levels.administration));
  }, 0n);
}

/** Members get the usual price for what they bring. */
const deliveryPrice = (itemId: string) => BigInt(Math.max(1, Math.round(referencePrice(itemId))));
const minorUnits = (credits: number) =>
  (BigInt(Math.round(credits)) * 10n ** BigInt(tradeConfig.currency.fractionDigits)).toString();
const iso = (value: Date | string) => new Date(value).toISOString();
const after = (from: Date, seconds: number) =>
  new Date(from.getTime() + seconds * 1_000).toISOString();

function assertRight(actor: CrewActor, right: CrewRight): void {
  if (!actor.rights.has(right)) {
    throw new AppError("Your crew rights do not allow this", 403, "CREW_FORBIDDEN");
  }
}
const invalid = (name: string) => new AppError(`Invalid ${name}`, 400, "VALIDATION_FAILED");
const conflict = () => new AppError("This id is already in use", 409, "IDEMPOTENCY_CONFLICT");
const missingItems = () =>
  new AppError("There are not enough materials", 409, "INSUFFICIENT_ITEMS");
