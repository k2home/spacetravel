import { marketPrice } from "../../shared/pricing.js";
import { useGameRules, type GameRules } from "../api/gameRules.js";
import { useTranslation } from "../preferences/PreferencesProvider.js";
import type { StoredStack } from "./inventoryModel.js";
import {
  multiplyMoney,
  profitOf,
  profitText,
  type Container,
  type Market,
  type Region,
  type RegionGood,
  type Run,
} from "./marketModel.js";

type Goods = ReadonlyArray<{
  readonly container: Pick<Container, "id" | "crew">;
  readonly stack: Pick<StoredStack, "id" | "itemId" | "quantity">;
}>;

/** Prices of one sale after the other, as every one of them lowers the price for the next. */
export function planCargoSale(
  region: { readonly goods: readonly RegionGood[] },
  goods: Goods,
  costs: Market["costs"]["player"],
  limits?: GameRules["priceLimits"],
) {
  const stocks = new Map(region.goods.map((good) => [good.itemId, good.stock]));
  const sold = new Map<string, { quantity: number; total: bigint }>();
  const sales = goods.flatMap(({ container, stack }) => {
    const good = region.goods.find((entry) => entry.itemId === stack.itemId);
    if (!good) return [];
    const stock = stocks.get(stack.itemId)! + stack.quantity;
    stocks.set(stack.itemId, stock);
    const price = marketPrice(good.purchaseBase, stock, good.target, limits);
    const known = sold.get(stack.itemId) ?? { quantity: 0, total: 0n };
    sold.set(stack.itemId, {
      quantity: known.quantity + stack.quantity,
      total: known.total + BigInt(multiplyMoney(price, stack.quantity)),
    });
    return [
      {
        containerId: container.id,
        stackId: stack.id,
        quantity: stack.quantity,
        expectedUnitPrice: price,
      },
    ];
  });
  let total = 0n;
  let profit: bigint | null = null;
  for (const [itemId, sale] of sold) {
    total += sale.total;
    const gain = profitOf(costs[itemId], sale.quantity, String(sale.total));
    if (gain !== null) profit = (profit ?? 0n) + BigInt(gain);
  }
  return {
    sales,
    units: sales.reduce((sum, sale) => sum + sale.quantity, 0),
    total: String(total),
    profit: profit === null ? null : String(profit),
  };
}

/** Sells everything the station buys. Goods of the crew stay out of it. */
export function CargoSale({
  stationId,
  region,
  goods,
  costs,
  money,
  saving,
  run,
}: {
  stationId: string;
  region: Region;
  goods: Goods;
  costs: Market["costs"]["player"];
  money: (minorUnits: string) => string;
  saving: boolean;
  run: Run;
}) {
  const t = useTranslation();
  const rules = useGameRules();
  const own = goods.filter(({ container }) => !container.crew);
  const plan = planCargoSale(region, own, costs, rules?.priceLimits);
  if (plan.sales.length < 2 || plan.sales.length > 100) return null;
  return (
    <p>
      <button
        type="button"
        disabled={saving}
        onClick={() =>
          run(
            "/api/market/station-sale/all",
            { stationId, sales: plan.sales },
            t("Ware wurde verkauft."),
          )
        }
      >
        {t("Alles verkaufen")} ({money(plan.total)})
      </button>{" "}
      {plan.units} {t("Einheiten")}
      {plan.profit === null ? "" : ` · ${profitText(plan.profit, money, t)}`}
    </p>
  );
}
