import type { Sql, TransactionSql } from "postgres";

export type TechnologyId =
  "materials" | "geology" | "automation" | "construction" | "mining" | "administration";
export type StaffRole = "engineer" | "scientist" | "mechanic";
export type ProjectKind = "hangar" | "academy" | "depot" | "institute";

export interface LevelCost {
  readonly credits: number;
  readonly materials: Readonly<Record<string, number>>;
  readonly seconds: number;
}

const plate = "component.metal-plate";
const alloy = "component.titanium-alloy";
const circuit = "component.circuit";
const hour = 3_600;

/**
 * The research network of a crew. Costs and duration of level n are n times the first level, and
 * there is no last level.
 */
export const technologies: Readonly<
  Record<
    TechnologyId,
    {
      readonly branch: "production" | "resources" | "organization";
      readonly requires: Partial<Readonly<Record<TechnologyId, number>>>;
      readonly cost: LevelCost;
    }
  >
> = {
  /** Shorter crafting for every member, at stations, aboard ships and in factories. */
  materials: {
    branch: "production",
    requires: {},
    cost: { credits: 800, materials: { [plate]: 8, [circuit]: 2 }, seconds: 2 * hour },
  },
  /** Higher yield of extractors. */
  geology: {
    branch: "resources",
    requires: {},
    cost: { credits: 800, materials: { [plate]: 4, [circuit]: 4 }, seconds: 2 * hour },
  },
  /** Factories work faster. */
  automation: {
    branch: "production",
    requires: { materials: 2 },
    cost: { credits: 1_500, materials: { [alloy]: 4, [circuit]: 10 }, seconds: 4 * hour },
  },
  /** Shorter construction of bases and their modules. */
  construction: {
    branch: "production",
    requires: { materials: 1, geology: 1 },
    cost: { credits: 1_200, materials: { [plate]: 15, [alloy]: 5 }, seconds: 3 * hour },
  },
  /** Ships of all members mine faster. */
  mining: {
    branch: "resources",
    requires: { geology: 2 },
    cost: { credits: 1_500, materials: { [alloy]: 6, [circuit]: 6 }, seconds: 4 * hour },
  },
  /** Lower salaries. */
  administration: {
    branch: "organization",
    requires: { automation: 1 },
    cost: { credits: 2_000, materials: { [circuit]: 15 }, seconds: 5 * hour },
  },
};
export const technologyIds = Object.keys(technologies) as TechnologyId[];

/** Provisional values (roadmap section 23). All tuning of research, staff and projects is here. */
export const developmentConfig = {
  /** Each level adds this share. */
  technologyBonus: 0.05,
  staffBonus: 0.1,
  maxStaffPerPlace: 3,
  maxStaff: 10,
  staff: {
    engineer: { hireCredits: 500, hourlyCredits: 8 },
    scientist: { hireCredits: 700, hourlyCredits: 10 },
    mechanic: { hireCredits: 400, hourlyCredits: 6 },
  } satisfies Record<StaffRole, { hireCredits: number; hourlyCredits: number }>,
  /** What one completed project of each kind adds. */
  hangarShips: 5,
  academyStaff: 5,
  depotUnits: 40,
  instituteBonus: 0.1,
  /** All members are warned if the money lasts for less than this time. */
  warningHours: 24,
  /** An expense counts as high from this amount and share of the treasury. */
  highExpense: { credits: 1_000, share: 0.5 },
  sweepMs: 15_000,
} as const;

/** The price of level n is n times this one. Members deliver the materials and are paid for them. */
export const projectCosts: Readonly<Record<ProjectKind, LevelCost>> = {
  hangar: {
    credits: 6_000,
    materials: { [plate]: 60, [alloy]: 20, [circuit]: 10 },
    seconds: 12 * hour,
  },
  academy: { credits: 4_000, materials: { [plate]: 40, [circuit]: 30 }, seconds: 8 * hour },
  depot: { credits: 5_000, materials: { [plate]: 80, [alloy]: 10 }, seconds: 10 * hour },
  institute: {
    credits: 8_000,
    materials: { [plate]: 40, [alloy]: 20, [circuit]: 50 },
    seconds: 16 * hour,
  },
};
export const projectKinds = Object.keys(projectCosts) as ProjectKind[];

export type TechnologyLevels = Readonly<Record<TechnologyId, number>>;

/** Work gets faster with every level but never takes no time at all. */
export const quicker = (seconds: number, level: number): number =>
  Math.ceil(seconds / (1 + level * developmentConfig.technologyBonus));

export const richer = (amount: number, level: number): number =>
  amount * (1 + level * developmentConfig.technologyBonus);

/** Share of the usual time or price that remains with this many people. */
export const staffFactor = (count: number): number =>
  1 / (1 + Math.min(count, developmentConfig.maxStaffPerPlace) * developmentConfig.staffBonus);

export function levelCost(cost: LevelCost, level: number): LevelCost {
  return {
    credits: cost.credits * level,
    seconds: cost.seconds * level,
    materials: Object.fromEntries(
      Object.entries(cost.materials).map(([itemId, quantity]) => [itemId, quantity * level]),
    ),
  };
}

/** Results belong to the crew. Its members use them as long as they belong to it. */
export async function technologyLevels(
  sql: Sql | TransactionSql,
  owner: { readonly type: "player" | "crew"; readonly id: string },
): Promise<TechnologyLevels> {
  const rows = await sql<Array<{ technology: string; level: number }>>`
    SELECT technology, max(level)::int AS level FROM crew_research
    WHERE completed AND crew_id = ${
      owner.type === "crew"
        ? sql`${owner.id}::uuid`
        : sql`(SELECT crew_id FROM crew_members WHERE player_id = ${owner.id}::uuid)`
    } GROUP BY technology`;
  return Object.fromEntries(
    technologyIds.map((id) => [id, rows.find((row) => row.technology === id)?.level ?? 0]),
  ) as unknown as TechnologyLevels;
}

/** Completed projects of a kind. */
export async function facilityLevel(
  sql: Sql | TransactionSql,
  crewId: string,
  kind: ProjectKind,
): Promise<number> {
  const [row] = await sql<Array<{ count: number }>>`SELECT count(*)::int AS count
    FROM crew_projects WHERE crew_id = ${crewId}::uuid AND kind = ${kind} AND completed`;
  return row!.count;
}

/** Paid people of one role at each base, ship or project of a crew. */
export async function staffAt(
  sql: Sql | TransactionSql,
  role: StaffRole,
  place: "base_id" | "ship_id" | "project_id",
  ids: readonly string[],
): Promise<ReadonlyMap<string, number>> {
  const rows = await sql<Array<{ id: string; count: number }>>`
    SELECT staff.${sql(place)}::text AS id, count(*)::int AS count
    FROM crew_staff staff JOIN crews crew ON crew.id = staff.crew_id
    WHERE staff.role = ${role} AND NOT crew.staff_resting
      AND staff.${sql(place)}::text = ANY(${[...ids]}::text[])
    GROUP BY 1`;
  return new Map(rows.map((row) => [row.id, row.count]));
}
