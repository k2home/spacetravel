import { createHash } from "node:crypto";
import { tradeConfig } from "../market/trade.js";
import { distanceBetween, type SystemLocation } from "../navigation/travel.js";
import { mineableResources } from "../resources/deposits.js";
import { chainConfig, stepOf, storyPart, type StoryPosition } from "./chains.js";

export type MissionType = "collect" | "transport" | "explore" | "hunt" | "escort";
/** What is going on in the sector and creates additional work. */
export interface MissionOccasion {
  readonly raid: boolean;
  /** A war or a crisis, both need supplies. */
  readonly need: boolean;
}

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
  /** Exists only because of an event in the sector. */
  readonly event: boolean;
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
  /** Dangerous work: the fight on the way is certain. */
  hunt: { baseCredits: 150, creditsPerDistance: 0.4 },
  escort: { baseCredits: 80, creditsPerDistance: 0.5 },
  eventRewardFactor: 1.3,
  /** Best paid offers of each type from other stations nearby. */
  networkPerType: 5,
} as const;

const peaceful: readonly MissionType[] = ["collect", "transport", "explore"];
const dangerous: readonly MissionType[] = ["hunt", "escort"];
export const isDangerous = (type: MissionType) => dangerous.includes(type);
const minorPerCredit = 10 ** tradeConfig.currency.fractionDigits;

export const missionWindow = (now: Date) =>
  Math.floor(now.getTime() / (missionConfig.windowHours * 3_600_000));

export const windowEnd = (window: number) =>
  new Date((window + 1) * missionConfig.windowHours * 3_600_000);

type Systems = ReadonlyArray<{ readonly location: SystemLocation; readonly inhabited: boolean }>;

/**
 * Offers follow from the station and the time window, so nothing is stored before a player
 * accepts one, and every server shows the same list.
 */
export function stationOffers(
  origin: SystemLocation,
  systems: Systems,
  window: number,
  occasion: MissionOccasion = { raid: false, need: false },
): MissionOffer[] {
  const eventType = occasion.raid ? "hunt" : occasion.need ? "transport" : null;
  const count = missionConfig.offersPerStation + (eventType ? 2 : 1);
  return Array.from({ length: count }, (_, slot) => {
    const event = slot > missionConfig.offersPerStation;
    const trustedOnly = slot === missionConfig.offersPerStation;
    const factor = trustedOnly
      ? missionConfig.trustedRewardFactor
      : event
        ? missionConfig.eventRewardFactor
        : 1;
    const key = `${origin.systemId}:${window}:${event ? eventType : slot}`;
    return createOffer(origin, systems, {
      key,
      // The first offers differ in type, the fourth is always dangerous.
      types: event
        ? [eventType!]
        : peaceful[slot]
          ? [peaceful[slot]]
          : trustedOnly
            ? [...peaceful, ...dangerous]
            : dangerous,
      factor,
      trustedOnly,
      event,
    });
  });
}

/** The next step of a faction's story. Every station of the faction leads to another place. */
export function storyOffer(
  origin: SystemLocation,
  systems: Systems,
  window: number,
  story: StoryPosition,
): MissionOffer {
  return createOffer(origin, systems, {
    key: `${origin.systemId}:${window}:${storyPart(story)}`,
    types: [stepOf(story)!.type],
    factor: chainConfig.steps[story.step]!.rewardFactor,
    trustedOnly: false,
    event: false,
  });
}

/** Everything about an offer follows from its key. */
function createOffer(
  origin: SystemLocation,
  systems: Systems,
  {
    key,
    types,
    factor,
    trustedOnly,
    event,
  }: {
    readonly key: string;
    readonly types: readonly MissionType[];
    readonly factor: number;
    readonly trustedOnly: boolean;
    readonly event: boolean;
  },
): MissionOffer {
  const others = systems.filter((entry) => entry.location.systemId !== origin.systemId);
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
      event,
    };
  };

  const type = pick(types, 0)!;
  if (type === "hunt" || type === "escort") {
    const { baseCredits, creditsPerDistance } = missionConfig[type];
    // Pirates hide in uninhabited systems, freighters go to stations.
    const fitting = others.filter((entry) => entry.inhabited === (type === "escort"));
    const target = pick(fitting.length > 0 || type === "escort" ? fitting : others, 1);
    if (target) {
      return offer(
        type,
        target.location,
        null,
        0,
        (distance) => baseCredits + distance * creditsPerDistance,
      );
    }
  }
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
}
