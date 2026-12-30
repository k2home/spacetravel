import { createHash } from "node:crypto";
import { tradeConfig } from "../market/trade.js";
import { distanceBetween, type SystemLocation } from "../navigation/travel.js";
import { mineableResources } from "../resources/deposits.js";

export type MissionType = "collect" | "transport" | "explore";

export interface MissionOffer {
  /** Station system, time window and position in the list. Identical for all players. */
  readonly key: string;
  readonly type: MissionType;
  readonly origin: SystemLocation;
  readonly target: SystemLocation;
  readonly itemId: string | null;
  readonly quantity: number;
  readonly distance: number;
  readonly rewardMinorUnits: string;
  /** Only for players whom the station's faction trusts. */
  readonly trustedOnly: boolean;
}

/** Provisional balancing values (roadmap section 23). All mission tuning belongs here. */
export const missionConfig = {
  offersPerStation: 4,
  /** One more offer goes only to players with a good reputation and pays better. */
  trustedRewardFactor: 1.5,
  windowHours: 6,
  maxActive: 5,
  cargoItemId: "mission.cargo",
  /** Collected goods pay this multiple of the average station price. */
  collectFactor: 1.5,
  collectValueCredits: { min: 40, max: 160 },
  cargoUnits: { min: 3, max: 15 },
  baseCredits: 10,
  creditsPerCargoUnitAndDistance: 0.05,
  creditsPerExploredDistance: 0.3,
} as const;

const types: readonly MissionType[] = ["collect", "transport", "explore"];
const minorPerCredit = 10 ** tradeConfig.currency.fractionDigits;

export const missionWindow = (now: Date) =>
  Math.floor(now.getTime() / (missionConfig.windowHours * 3_600_000));

export const windowEnd = (window: number) =>
  new Date((window + 1) * missionConfig.windowHours * 3_600_000);

/**
 * Offers follow from the station and the time window, so nothing is stored before a player
 * accepts one, and every server shows the same list.
 */
export function stationOffers(
  origin: SystemLocation,
  systems: ReadonlyArray<{ readonly location: SystemLocation; readonly inhabited: boolean }>,
  window: number,
): MissionOffer[] {
  const others = systems.filter((entry) => entry.location.systemId !== origin.systemId);
  return Array.from({ length: missionConfig.offersPerStation + 1 }, (_, slot) => {
    const trustedOnly = slot === missionConfig.offersPerStation;
    const factor = trustedOnly ? missionConfig.trustedRewardFactor : 1;
    const key = `${origin.systemId}:${window}:${slot}`;
    const digest = createHash("sha256").update(`spacetravel/mission/v1/${key}`).digest("hex");
    const fraction = (index: number) =>
      Number.parseInt(digest.slice(index * 8, index * 8 + 8), 16) / 0x100000000;
    const pick = <T>(list: readonly T[], index: number) =>
      list[Math.floor(fraction(index) * list.length)];
    const between = (range: { min: number; max: number }, index: number) =>
      range.min + fraction(index) * (range.max - range.min);
    const offer = (
      type: MissionType,
      target: SystemLocation,
      itemId: string | null,
      quantity: number,
      credits: (distance: number) => number,
    ): MissionOffer => {
      const distance = distanceBetween(origin, target);
      return {
        key,
        type,
        origin,
        target,
        itemId,
        quantity,
        distance: Number(distance.toFixed(1)),
        rewardMinorUnits: String(
          Math.max(1, Math.round(credits(distance) * factor * minorPerCredit)),
        ),
        trustedOnly,
      };
    };

    // The first offers differ in type, so a station never shows only one kind of work.
    const type = types[slot] ?? pick(types, 0)!;
    if (type === "transport") {
      const target = pick(
        others.filter((entry) => entry.inhabited),
        1,
      );
      if (target) {
        const quantity = Math.round(between(missionConfig.cargoUnits, 2));
        return offer(
          type,
          target.location,
          missionConfig.cargoItemId,
          quantity,
          (distance) =>
            missionConfig.baseCredits +
            quantity * distance * missionConfig.creditsPerCargoUnitAndDistance,
        );
      }
    }
    if (type === "explore") {
      const target = pick(others, 1);
      if (target) {
        return offer(
          type,
          target.location,
          null,
          0,
          (distance) =>
            missionConfig.baseCredits + distance * missionConfig.creditsPerExploredDistance,
        );
      }
    }
    const resource = pick(mineableResources, 1)!;
    const price = tradeConfig.stationPrices[resource.itemId]! / minorPerCredit;
    const quantity = Math.max(1, Math.round(between(missionConfig.collectValueCredits, 2) / price));
    return offer(
      "collect",
      origin,
      resource.itemId,
      quantity,
      () => price * quantity * missionConfig.collectFactor,
    );
  });
}
