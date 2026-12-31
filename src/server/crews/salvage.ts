import { priceLimits } from "../../shared/pricing.js";
import type { TransactionSql } from "postgres";
import { blueprintPrice, blueprintRecipes } from "../crafting/blueprints.js";
import { recipes } from "../crafting/recipes.js";
import { tradeConfig } from "../market/trade.js";
import { shipModules } from "../ships/service.js";
import { resaleShare } from "../ships/shipyard.js";

/** Provisional: a used blueprint brings little. */
const blueprintResale = 0.2;
const minorUnits = 10 ** tradeConfig.currency.fractionDigits;

/**
 * Provisional price for the stock of a dissolved crew, in the smallest unit of the currency.
 * It never exceeds the lowest price at any station, so dissolving is no way to trade.
 */
export function salvagePrice(itemId: string): bigint {
  return BigInt(
    Math.floor(referencePrice(itemId) * (1 - tradeConfig.stationPriceSpread) * priceLimits.minimum),
  );
}

/** Usual worth of one item in the smallest unit of the currency, without regional differences. */
export function referencePrice(itemId: string): number {
  const price = tradeConfig.stationPrices[itemId];
  if (price !== undefined) return price;
  const module = shipModules.find((entry) => "module." + entry.id === itemId);
  if (module) return module.cost * resaleShare * minorUnits;
  const blueprint = blueprintRecipes.find((entry) => entry.blueprintId === itemId);
  if (blueprint) return blueprintPrice(blueprint) * blueprintResale * minorUnits;
  const recipe = recipes.find((entry) => entry.itemId === itemId);
  if (!recipe) return 0;
  const materials = Object.entries(recipe.materials);
  return (
    materials.reduce((sum, [id, count]) => sum + referencePrice(id) * count, 0) / recipe.output
  );
}

/** Removes containers with their content and returns what the content is worth. */
export async function clearStock(
  tx: TransactionSql,
  containerIds: readonly string[],
): Promise<bigint> {
  const ids = [...containerIds];
  await tx`SELECT 1 FROM inventory_containers WHERE id = ANY(${ids}::uuid[]) ORDER BY id FOR UPDATE`;
  const stacks = await tx<Array<{ item_id: string; quantity: number }>>`
    DELETE FROM inventory_stacks WHERE container_id = ANY(${ids}::uuid[])
    RETURNING item_id, quantity`;
  await tx`DELETE FROM inventory_containers WHERE id = ANY(${ids}::uuid[])`;
  return stacks.reduce(
    (sum, stack) => sum + salvagePrice(stack.item_id) * BigInt(stack.quantity),
    0n,
  );
}
