/** Limits of the price factor. Scarce goods cost up to twice, plentiful ones half the usual price. */
export const priceLimits = { minimum: 0.5, maximum: 2 } as const;

/** How much scarcity changes a price. The usual stock of a region leads to a factor of one. */
export function scarcityFactor(
  stock: number,
  target: number,
  /** The client gets the current limits from the server. */
  limits: { readonly minimum: number; readonly maximum: number } = priceLimits,
): number {
  const factor = 1 / Math.sqrt(Math.max(stock, 1) / target);
  return Math.min(limits.maximum, Math.max(limits.minimum, factor));
}

/**
 * Price per unit in the smallest unit of the currency. `stock` is the stock after the trade, so
 * splitting a trade or trading back and forth never brings a gain.
 */
export function marketPrice(
  basePrice: number,
  stock: number,
  target: number,
  limits: { readonly minimum: number; readonly maximum: number } = priceLimits,
): string {
  return String(Math.max(1, Math.round(basePrice * scarcityFactor(stock, target, limits))));
}
