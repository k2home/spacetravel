import { marketPrice } from "../../shared/pricing.js";
import { standing } from "../factions/factions.js";
import {
  businessCycle,
  economyConfig,
  isSoldByStations,
  regionTraits,
  targetStock,
  type CrisisKind,
  type Region,
} from "../economy/simulation.js";
import type { MarketOfferView } from "./service.js";
import { stationPrice, tradeConfig } from "./trade.js";

export interface StationGoodView {
  readonly itemId: string;
  /** Goods in the region and their usual amount. Both decide about the price. */
  readonly stock: number;
  readonly target: number;
  /** Prices at the usual stock. `marketPrice` turns them into the price of a trade. */
  readonly purchaseBase: number;
  /** Null if stations only buy these goods. */
  readonly saleBase: number | null;
  readonly available: number;
}

export interface RegionView {
  readonly rising: boolean;
  /** Demand compared to the average in percent. */
  readonly demandPercent: number;
  readonly crises: ReadonlyArray<{ readonly kind: CrisisKind; readonly endsAt: string }>;
  /** Units that NPC haulers are bringing. */
  readonly incoming: number;
  readonly goods: readonly StationGoodView[];
}

/** What a station pays for goods at the usual stock, for a player with this reputation. */
export function purchaseBase(systemId: string, itemId: string, points: number): number | null {
  const price = stationPrice(systemId, itemId);
  return price === null
    ? null
    : Math.max(1, Math.round(Number(price) * standing(points).payFactor));
}

/** What a station asks for. A good reputation lowers it, but never below any purchase price. */
export function saleBase(systemId: string, itemId: string, points: number): number | null {
  const price = isSoldByStations(itemId) ? stationPrice(systemId, itemId) : null;
  if (price === null) return null;
  return Math.ceil(Number(price) * tradeConfig.saleMarkup * (2 - standing(points).payFactor));
}

/** Stations keep a reserve that is not for sale. */
export const reserve = (itemId: string) =>
  Math.ceil(targetStock(itemId) * tradeConfig.reserveShare);

export function regionView(
  seed: string,
  region: Region,
  tick: number,
  systemId: string,
  points: number,
): RegionView {
  const cycle = businessCycle(regionTraits(seed, region.sector), tick);
  return {
    rising: cycle.rising,
    demandPercent: Math.round(cycle.demand * 100),
    crises: region.crises.map(({ kind, endsTick }) => ({
      kind,
      endsAt: new Date(endsTick * economyConfig.tickMs).toISOString(),
    })),
    incoming: region.shipments.reduce((sum, shipment) => sum + shipment.quantity, 0),
    goods: Object.keys(tradeConfig.stationPrices).map((itemId) => {
      const stock = region.stocks[itemId] ?? targetStock(itemId);
      return {
        itemId,
        stock,
        target: targetStock(itemId),
        purchaseBase: purchaseBase(systemId, itemId, points)!,
        saleBase: saleBase(systemId, itemId, points),
        available: isSoldByStations(itemId) ? Math.max(0, Math.floor(stock - reserve(itemId))) : 0,
      };
    }),
  };
}

/** Prices that a station pays for the first unit. */
export function purchasePrices(view: RegionView): Record<string, string> {
  return Object.fromEntries(
    view.goods.map((good) => [
      good.itemId,
      marketPrice(good.purchaseBase, good.stock + 1, good.target),
    ]),
  );
}

/**
 * Suggested prices for own offers. They follow the regional market, recent sales in the region,
 * competing offers and open buy offers. Players remain free in their choice.
 */
export function suggestPrices(input: {
  readonly region: RegionView | null;
  readonly offers: ReadonlyArray<MarketOfferView & { readonly own: boolean }>;
  readonly requests: ReadonlyArray<MarketOfferView & { readonly own: boolean }>;
  /** Average price per unit of recent sales between players in the region. */
  readonly recent: ReadonlyMap<string, number>;
}): Record<string, string> {
  const { region, recent } = input;
  const offers = input.offers.filter((offer) => !offer.own);
  const requests = input.requests.filter((offer) => !offer.own);
  const items = new Set([
    ...(region?.goods.map((good) => good.itemId) ?? []),
    ...offers.map((offer) => offer.itemId),
    ...requests.map((offer) => offer.itemId),
    ...recent.keys(),
  ]);
  const suggestions: Record<string, string> = {};
  for (const itemId of items) {
    const prices = (list: readonly MarketOfferView[]) =>
      list
        .filter((offer) => offer.itemId === itemId)
        .map((offer) => Number(offer.unitPriceMinorUnits));
    const good = region?.goods.find((entry) => entry.itemId === itemId);
    const lowest = good ? Number(marketPrice(good.purchaseBase, good.stock, good.target)) : 1;
    const highest =
      good && good.saleBase !== null && good.available > 0
        ? Number(marketPrice(good.saleBase, good.stock, good.target))
        : Infinity;
    const middle = good
      ? Number.isFinite(highest)
        ? (lowest + highest) / 2
        : lowest * tradeConfig.advice.markup
      : null;
    const signals = [middle, recent.get(itemId)].filter((value) => value != null);
    const cheapest = Math.min(...prices(offers));
    const wanted = Math.max(0, ...prices(requests));
    let price = signals.length
      ? signals.reduce((sum, value) => sum + value, 0) / signals.length
      : cheapest;
    if (cheapest < Infinity) price = Math.min(price, cheapest * tradeConfig.advice.undercut);
    // Nobody pays more than the station asks, and nobody should take less than others pay at once.
    price = Math.max(Math.min(price, highest), lowest, wanted);
    if (Number.isFinite(price)) suggestions[itemId] = String(Math.max(1, Math.round(price)));
  }
  return suggestions;
}
