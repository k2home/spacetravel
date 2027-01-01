import type { StorageContainer, StoredStack } from "./inventoryModel.js";

/** Formats an amount in smallest currency units without losing precision. */
export function formatMoney(minorUnits: string, fractionDigits: number, language: string): string {
  const digits = minorUnits.padStart(fractionDigits + 1, "0");
  const whole = BigInt(digits.slice(0, digits.length - fractionDigits)).toLocaleString(language);
  if (fractionDigits === 0) return whole;
  return whole + (language === "de" ? "," : ".") + digits.slice(-fractionDigits);
}

/** An amount as a player would type it, for example "2,50". */
export function formatAmount(minorUnits: string, fractionDigits: number): string {
  return formatMoney(minorUnits, fractionDigits, "de").replaceAll(".", "");
}

/** Reads a typed price such as "2,50" as smallest units; null if it is not a valid price. */
export function parseMoney(input: string, fractionDigits: number): string | null {
  const match = /^(\d{1,12})(?:[.,](\d+))?$/.exec(input.trim());
  if (!match) return null;
  const fraction = match[2] ?? "";
  if (fraction.length > fractionDigits) return null;
  const amount = BigInt(match[1]! + fraction.padEnd(fractionDigits, "0"));
  return amount > 0n ? amount.toString() : null;
}

export function multiplyMoney(minorUnits: string, quantity: number): string {
  return (BigInt(minorUnits) * BigInt(Math.max(0, Math.trunc(quantity)))).toString();
}

export type Container = StorageContainer & {
  name: string | null;
  ownerType: string;
  /** Hold of a crew ship. What it trades goes through the treasury of the crew. */
  crew: boolean;
  stacks: StoredStack[];
};
export type Offer = {
  id: string;
  shopName: string;
  itemId: string;
  itemName: string;
  unitPriceMinorUnits: string;
  remainingQuantity: number;
  own: boolean;
  crew: boolean;
};
export type RegionGood = {
  itemId: string;
  stock: number;
  target: number;
  purchaseBase: number;
  saleBase: number | null;
  available: number;
};
export type Region = {
  rising: boolean;
  demandPercent: number;
  crises: Array<{
    kind: "strike" | "energy" | "water" | "blockade" | "epidemic";
    endsAt: string;
  }>;
  incoming: number;
  goods: RegionGood[];
};
export type Station = {
  id: string;
  name: string;
  systemName: string;
  factionName: string;
  operatorType: string;
  kind: { name: string; advantages: Array<{ text: string; percent: number }> } | null;
  feeBasisPoints: number;
  storageOpeningMinorUnits: string | null;
  containerIds: string[];
  region: Region | null;
  suggestions: Record<string, string>;
  offers: Offer[];
  requests: Offer[];
};
export type OwnOffer = {
  id: string;
  shopId: string;
  stationId: string;
  stationName: string;
  itemName: string;
  unitPriceMinorUnits: string;
  remainingQuantity: number;
};
export type Shop = {
  id: string;
  crew: boolean;
  name: string;
  stationId: string;
  stationName: string;
  systemName: string;
  distance: number | null;
  docked: boolean;
  suggestions: Record<string, string>;
  storage: {
    containerId: string;
    expansions: number;
    expansionMinorUnits: string | null;
  } | null;
};
export type CrewTrade = {
  id: string;
  name: string;
  balanceMinorUnits: string;
  mayTrade: boolean;
  mayManageOffers: boolean;
};
export type Market = {
  crew: CrewTrade | null;
  currency: { name: string; fractionDigits: number };
  balanceMinorUnits: string;
  stations: Station[];
  containers: Container[];
  shops: Shop[];
  ownOffers: OwnOffer[];
  ownRequests: Array<OwnOffer & { deliveredQuantity: number }>;
  items: Array<{ id: string; name: string }>;
  /** What the goods cost that were bought and are still there. */
  costs: Record<"player" | "crew", Record<string, { quantity: number; costMinorUnits: string }>>;
};
/** Sends a command and reloads the market. */
export type Run = (path: string, body: Record<string, unknown>, success: string) => void;
/** What every part of the market page needs. */
export type MarketTools = {
  money: (minorUnits: string) => string;
  fractionDigits: number;
  saving: boolean;
  run: Run;
};

/**
 * Gain compared to the purchase. Units that were not bought do not count. Null if none were.
 */
export function profitOf(
  cost: { quantity: number; costMinorUnits: string } | undefined,
  quantity: number,
  totalMinorUnits: string,
): string | null {
  if (!cost || quantity < 1) return null;
  const bought = BigInt(Math.min(cost.quantity, quantity));
  const share = (BigInt(cost.costMinorUnits) * bought) / BigInt(cost.quantity);
  return String((BigInt(totalMinorUnits) * bought) / BigInt(quantity) - share);
}

export function profitText(
  minorUnits: string,
  money: (minorUnits: string) => string,
  t: (text: string) => string,
): string {
  const loss = minorUnits.startsWith("-");
  return `${loss ? t("Verlust") : t("Gewinn")} ${money(loss ? minorUnits.slice(1) : minorUnits)}`;
}

/** Money that pays for goods in this storage. Without the right of the crew there is none. */
export function purse(market: Market, container: Container | undefined): string {
  if (!container?.crew) return market.balanceMinorUnits;
  return market.crew?.mayTrade ? market.crew.balanceMinorUnits : "0";
}

export function containerLabel(
  container: Pick<Container, "name" | "ownerType"> & { crew?: boolean },
  t: (text: string) => string,
): string {
  if (container.ownerType === "station") return t("Stationslager");
  if (container.crew) return `${container.name} (${t("Crew")})`;
  return container.name ?? t("Persönliches Inventar");
}

/** Occupied and available cargo units, one of which holds a tonne and a cubic metre. */
export function cargoUnits(container: StorageContainer): { used: number; capacity: number } {
  const share = Math.max(
    container.usedWeightGrams / 1_000_000,
    container.usedVolumeCm3 / 1_000_000,
  );
  return {
    used: Math.ceil(share),
    capacity: Math.floor(container.capacityWeightGrams / 1_000_000),
  };
}
