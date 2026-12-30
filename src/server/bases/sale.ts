import type { TransactionSql } from "postgres";
import { clearStock, salvagePrice } from "../crews/salvage.js";
import { tradeConfig } from "../market/trade.js";
import { resaleShare } from "../ships/shipyard.js";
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
  return { bases: value, goods };
}

/** Never more than the construction has cost. */
export function buildValue(cost: BuildCost): bigint {
  return Object.entries(cost.materials).reduce(
    (sum, [itemId, quantity]) => sum + salvagePrice(itemId) * BigInt(quantity),
    resale(cost.credits * 10 ** tradeConfig.currency.fractionDigits),
  );
}

const resale = (minorUnits: number) => BigInt(Math.floor(minorUnits * resaleShare));
