import type { TransactionSql } from "postgres";
import { salvagePrice } from "./salvage.js";
import { levelCost, technologies, type TechnologyId } from "./technology.js";

/**
 * Cancels research and projects and returns what they are still worth: the share of the money that
 * has not been worked off, and the same share of the materials at the price of sold stock.
 */
export async function cancelDevelopment(
  tx: TransactionSql,
  crewId: string,
  now: Date,
  projectId: string | null = null,
): Promise<bigint> {
  const projects = await tx<
    Array<{
      id: string;
      cost: string;
      started_at: Date | string | null;
      finishes_at: Date | string | null;
    }>
  >`SELECT id, cost_minor_units::text AS cost, started_at, finishes_at FROM crew_projects
    WHERE crew_id = ${crewId}::uuid AND NOT completed
      AND (${projectId}::uuid IS NULL OR id = ${projectId}::uuid) ORDER BY id FOR UPDATE`;
  const ids = projects.map((project) => project.id);
  const tasks = await tx<Array<{ project_id: string; item_id: string; delivered: number }>>`
    SELECT project_id, item_id, delivered FROM crew_project_tasks
    WHERE project_id = ANY(${ids}::uuid[])`;
  let total = 0n;
  for (const project of projects) {
    const materials = tasks
      .filter((task) => task.project_id === project.id)
      .map((task) => [task.item_id, task.delivered] as const);
    total += refund(project.cost, materials, project.started_at, project.finishes_at, now);
  }
  await tx`DELETE FROM crew_projects WHERE id = ANY(${ids}::uuid[])`;
  if (projectId !== null) return total;
  const research = await tx<
    Array<{
      technology: TechnologyId;
      level: number;
      cost: string;
      started_at: Date | string;
      finishes_at: Date | string;
    }>
  >`DELETE FROM crew_research WHERE crew_id = ${crewId}::uuid AND NOT completed
    RETURNING technology, level, cost_minor_units::text AS cost, started_at, finishes_at`;
  for (const entry of research) {
    const { materials } = levelCost(technologies[entry.technology].cost, entry.level);
    total += refund(
      entry.cost,
      Object.entries(materials),
      entry.started_at,
      entry.finishes_at,
      now,
    );
  }
  return total;
}

/** Everything comes back before the work has begun. */
export function refund(
  costMinorUnits: string,
  materials: ReadonlyArray<readonly [itemId: string, quantity: number]>,
  startedAt: Date | string | null,
  finishesAt: Date | string | null,
  now: Date,
): bigint {
  const invested = materials.reduce(
    (sum, [itemId, quantity]) => sum + salvagePrice(itemId) * BigInt(quantity),
    BigInt(costMinorUnits),
  );
  if (startedAt === null || finishesAt === null) return invested;
  const start = new Date(startedAt).getTime();
  const end = new Date(finishesAt).getTime();
  const open = Math.min(Math.max(end - now.getTime(), 0), end - start);
  return end > start ? (invested * BigInt(Math.floor(open))) / BigInt(end - start) : 0n;
}
