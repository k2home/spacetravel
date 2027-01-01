import type { Sql, TransactionSql } from "postgres";
import {
  technologies,
  technologyLevels,
  type LevelCost,
  type TechnologyLevels,
} from "../crews/technology.js";

export type PersonalTechnologyId =
  "materials" | "precision" | "construction" | "geology" | "mining" | "cartography";
export type ResearchBranch = "production" | "resources" | "exploration";

/** Provisional values (roadmap section 23). All tuning of personal research is here. */
export const researchConfig = {
  /** Personal research costs this share of the same technology for a whole crew. */
  costShare: 0.5,
  /** Duration in the field a player specializes in, and in all others. */
  focusFactor: 0.75,
  otherFactor: 1.25,
  /** Every few levels of a technology unlock something new. The values apply to each milestone. */
  milestones: {
    every: 5,
    /** Materials science: more jobs that one ship lines up. */
    craftingJobs: 1,
    /** Precision manufacturing: larger series. */
    craftingRuns: 5,
    /** Construction: more modules in each base. */
    baseModules: 1,
    /** Geology: more sites in orbit around each planet. */
    orbitalSites: 1,
    /** Mining: speed without the matching module, at most the usual speed. */
    bareMining: 0.5,
  },
  sweepMs: 15_000,
} as const;

const share = (cost: LevelCost): LevelCost => ({
  credits: Math.round(cost.credits * researchConfig.costShare),
  seconds: Math.round(cost.seconds * researchConfig.costShare),
  materials: Object.fromEntries(
    Object.entries(cost.materials).map(([id, count]) => [
      id,
      Math.ceil(count * researchConfig.costShare),
    ]),
  ),
});

/** Costs and duration of level n are n times the first level. There is no last level. */
export const personalTechnologies: Readonly<
  Record<
    PersonalTechnologyId,
    {
      readonly branch: ResearchBranch;
      readonly requires: Partial<Readonly<Record<PersonalTechnologyId, number>>>;
      readonly cost: LevelCost;
    }
  >
> = {
  materials: { branch: "production", requires: {}, cost: share(technologies.materials.cost) },
  /** Better chances of high quality. */
  precision: {
    branch: "production",
    requires: { materials: 1 },
    cost: {
      credits: 600,
      materials: { "component.titanium-alloy": 2, "component.circuit": 6 },
      seconds: 5_400,
    },
  },
  construction: {
    branch: "production",
    requires: { materials: 2 },
    cost: share(technologies.construction.cost),
  },
  geology: { branch: "resources", requires: {}, cost: share(technologies.geology.cost) },
  mining: {
    branch: "resources",
    requires: { geology: 1 },
    cost: share(technologies.mining.cost),
  },
  /** Stations pay more for survey data. */
  cartography: {
    branch: "exploration",
    requires: {},
    cost: { credits: 400, materials: { "component.circuit": 4 }, seconds: 3_600 },
  },
};
/** Follows changes of the technologies of the crews and of the share. */
export function refreshPersonalTechnologies(): void {
  for (const id of ["materials", "construction", "geology", "mining"] as const) {
    Object.assign(personalTechnologies[id], { cost: share(technologies[id].cost) });
  }
}

export const personalTechnologyIds = Object.keys(personalTechnologies) as PersonalTechnologyId[];
export const researchBranches: readonly ResearchBranch[] = [
  "production",
  "resources",
  "exploration",
];

export async function personalLevels(
  sql: Sql | TransactionSql,
  playerId: string,
): Promise<Readonly<Record<PersonalTechnologyId, number>>> {
  const rows = await sql<Array<{ technology: string; level: number }>>`
    SELECT technology, max(level)::int AS level FROM player_research
    WHERE player_id = ${playerId}::uuid AND completed GROUP BY technology`;
  return Object.fromEntries(
    personalTechnologyIds.map((id) => [id, rows.find((row) => row.technology === id)?.level ?? 0]),
  ) as Record<PersonalTechnologyId, number>;
}

/** What a party profits from: a player also from the own research, on top of the crew's. */
export async function effectiveLevels(
  sql: Sql | TransactionSql,
  owner: { readonly type: "player" | "crew"; readonly id: string },
): Promise<TechnologyLevels> {
  const crew = await technologyLevels(sql, owner);
  if (owner.type === "crew") return crew;
  const own = await personalLevels(sql, owner.id);
  return {
    ...crew,
    materials: crew.materials + own.materials,
    construction: crew.construction + own.construction,
    geology: crew.geology + own.geology,
    mining: crew.mining + own.mining,
  };
}

export const milestonesOf = (level: number): number =>
  Math.floor(level / researchConfig.milestones.every);

/** Speed of mining without the matching module, compared to mining with it. 0 if impossible. */
export const bareMiningShare = (level: number): number =>
  Math.min(1, milestonesOf(level) * researchConfig.milestones.bareMining);

/** The first milestone of cartography replaces the deep scanner. */
export const scansDeeply = (level: number): boolean => milestonesOf(level) > 0;

/** What the milestones of the owner allow in bases. Only the own research of the owner counts. */
export async function baseMilestones(
  sql: Sql | TransactionSql,
  owner: { readonly type: "player" | "crew"; readonly id: string },
): Promise<{ readonly modules: number; readonly orbitalSites: number }> {
  const { construction, geology } =
    owner.type === "crew"
      ? await technologyLevels(sql, owner)
      : await personalLevels(sql, owner.id);
  const { baseModules, orbitalSites } = researchConfig.milestones;
  return {
    modules: milestonesOf(construction) * baseModules,
    orbitalSites: milestonesOf(geology) * orbitalSites,
  };
}
