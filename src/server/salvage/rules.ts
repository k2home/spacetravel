import type { Danger } from "../combat/rules.js";
import { referencePrice } from "../crews/salvage.js";

export interface LostGoods {
  readonly itemId: string;
  readonly quantity: number;
}

/** Provisional balancing values (roadmap section 23). All tuning of lost cargo is here. */
export const salvageConfig = {
  moduleId: "salvage-arm",
  /** Share of each good that drifts in space. The rest is destroyed or stolen. */
  driftShare: 0.5,
  /** Hours in which only the owner and the crew may recover it, and until it is gone. */
  hours: {
    secure: { protected: 48, total: 120 },
    guarded: { protected: 24, total: 96 },
    dangerous: { protected: 12, total: 60 },
  } satisfies Record<Danger, { protected: number; total: number }>,
  /** Valuable cargo sends out signals for longer. */
  robustCategories: ["equipment", "component", "commodity"],
  robustFactor: 1.5,
  /** The owner can buy recovered cargo back for this long. */
  buybackHours: 24,
  /** What the owner pays the finder, compared to the usual worth. */
  rewardShare: 0.3,
  /** After that the finder has this long to collect it. */
  collectionHours: 168,
  sweepMs: 300_000,
} as const;

export function drifting(cargo: readonly LostGoods[]): LostGoods[] {
  return cargo
    .map(({ itemId, quantity }) => ({
      itemId,
      quantity: Math.floor(quantity * salvageConfig.driftShare),
    }))
    .filter(({ quantity }) => quantity > 0);
}

/** In the smallest unit of the currency. */
export function buybackPrice(goods: readonly LostGoods[]): bigint {
  const worth = goods.reduce(
    (sum, { itemId, quantity }) => sum + referencePrice(itemId) * quantity,
    0,
  );
  return BigInt(Math.max(1, Math.ceil(worth * salvageConfig.rewardShare)));
}
