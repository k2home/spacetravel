import type { TransactionSql } from "postgres";
import { recipes } from "../crafting/recipes.js";
import { clearStock, salvagePrice } from "../crews/salvage.js";
import { tradeConfig } from "../market/trade.js";
import { resaleConfig } from "../ships/shipyard.js";
import {
  baseCosts,
  moduleCosts,
  type BaseModuleKind,
  type BaseSiteKind,
  type BuildCost,
} from "./rules.js";

/**
 * Sells all planets and bases of a dissolving crew. An unfinished claim returns its whole fee,
 * an unfinished construction counts like a finished one. The planets are free again afterwards.
 */
export async function sellBases(
  tx: TransactionSql,
  crewId: string,
): Promise<{ readonly bases: bigint; readonly goods: bigint }> {
  const claims = await tx<Array<{ planet_id: string; status: string; fee: string }>>`
    SELECT planet_id, status, fee_minor_units::text AS fee FROM planet_claims
    WHERE owner_type = 'crew' AND owner_id = ${crewId} ORDER BY planet_id FOR UPDATE`;
  const planets = claims.map((claim) => claim.planet_id);
  // Production books while it holds this lock, so nothing is stored after the sale.
  const bases = await tx<Array<{ id: string }>>`SELECT id FROM bases
    WHERE planet_id = ANY(${planets}::text[]) ORDER BY id FOR UPDATE`;
  const ids = bases.map((base) => base.id);
  const modules = await tx<Array<{ kind: BaseModuleKind; site_kind: BaseSiteKind }>>`
    SELECT module.kind, base.site_kind FROM base_modules module
    JOIN bases base ON base.id = module.base_id WHERE base.id = ANY(${ids}::uuid[])`;
  const containers = await tx<Array<{ id: string }>>`SELECT id FROM inventory_containers
    WHERE owner_type = 'base' AND owner_id = ANY(${ids}::text[])`;
  const goods = await clearStock(
    tx,
    containers.map((container) => container.id),
  );
  // Running jobs are cancelled. The materials of what is not delivered yet count as goods.
  const jobs = await tx<
    Array<{ recipe_id: string; runs: number; quantity: number; delivered: number }>
  >`SELECT recipe_id, runs, quantity, delivered FROM base_jobs
    WHERE base_id = ANY(${ids}::uuid[]) AND delivered < quantity`;
  let refund = 0n;
  for (const job of jobs) {
    const recipe = recipes.find((entry) => entry.id === job.recipe_id);
    const open = BigInt(job.quantity - job.delivered);
    for (const [itemId, needed] of Object.entries(recipe?.materials ?? {})) {
      refund += (salvagePrice(itemId) * BigInt(needed * job.runs) * open) / BigInt(job.quantity);
    }
  }
  let value = 0n;
  for (const claim of claims) {
    value += claim.status === "owned" ? resale(Number(claim.fee)) : BigInt(claim.fee);
  }
  for (const module of modules) {
    value += buildValue(
      module.kind === "core" ? baseCosts[module.site_kind] : moduleCosts[module.kind],
    );
  }
  await tx`DELETE FROM bases WHERE id = ANY(${ids}::uuid[])`;
  await tx`DELETE FROM planet_claims WHERE planet_id = ANY(${planets}::text[])`;
  return { bases: value, goods: goods + refund };
}

/** Never more than the construction has cost. */
export function buildValue(cost: BuildCost): bigint {
  return Object.entries(cost.materials).reduce(
    (sum, [itemId, quantity]) => sum + salvagePrice(itemId) * BigInt(quantity),
    resale(cost.credits * 10 ** tradeConfig.currency.fractionDigits),
  );
}

const resale = (minorUnits: number) => BigInt(Math.floor(minorUnits * resaleConfig.share));
