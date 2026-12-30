import { recipes } from "../crafting/recipes.js";
import { tradeConfig } from "../market/trade.js";
import { shipModules } from "../ships/service.js";
import { resaleShare } from "../ships/shipyard.js";

const minorUnits = 10 ** tradeConfig.currency.fractionDigits;

/**
 * Provisional price for the stock of a dissolved crew, in the smallest unit of the currency.
 * It never exceeds the lowest price at a station, so dissolving is no way to trade.
 */
export function salvagePrice(itemId: string): bigint {
  return BigInt(Math.floor(value(itemId) * (1 - tradeConfig.stationPriceSpread)));
}

function value(itemId: string): number {
  const price = tradeConfig.stationPrices[itemId];
  if (price !== undefined) return price;
  const module = shipModules.find((entry) => "module." + entry.id === itemId);
  if (module) return module.cost * resaleShare * minorUnits;
  const recipe = recipes.find((entry) => entry.itemId === itemId);
  if (!recipe) return 0;
  const materials = Object.entries(recipe.materials);
  return materials.reduce((sum, [id, count]) => sum + value(id) * count, 0) / recipe.output;
}
