import { missionChains, type ChainStep } from "../../shared/chains.js";

/** Provisional balancing values (roadmap section 23) for the stories of the factions. */
export const chainConfig = {
  /** Reward compared to usual missions, and the reputation that each step needs. */
  steps: [
    { rewardFactor: 1.25, reputationFrom: -99 },
    { rewardFactor: 1.5, reputationFrom: 20 },
    { rewardFactor: 1.75, reputationFrom: 60 },
    { rewardFactor: 2.5, reputationFrom: 120 },
  ],
  /** Extra reputation for the end of a story. A blueprint always comes with it. */
  finalReputation: 60,
} as const;

/** Third part of an offer's key. Usual offers have a number or an event there. */
export const storyPart = ({ factionId, step }: StoryPosition) => `story-${factionId}-${step}`;

export const storyKeyPart = (offerKey: string): string | null => {
  const part = offerKey.split(":")[2] ?? "";
  return part.startsWith("story-") ? part : null;
};

export interface StoryPosition {
  readonly factionId: string;
  readonly step: number;
}

/** The step of a story that an offer or an accepted mission belongs to. */
export function storyOf(offerKey: string): StoryPosition | null {
  const match = /^story-(.+)-(\d+)$/.exec(storyKeyPart(offerKey) ?? "");
  const position = match ? { factionId: match[1]!, step: Number(match[2]) } : null;
  return position && stepOf(position) ? position : null;
}

export const stepOf = ({ factionId, step }: StoryPosition): ChainStep | undefined =>
  missionChains[factionId]?.steps[step];

export const isFinalStep = ({ factionId, step }: StoryPosition): boolean =>
  step === missionChains[factionId]!.steps.length - 1;

export interface StoryProgress {
  readonly factionId: string;
  /** Finished steps. */
  readonly done: number;
  readonly total: number;
  /** The next step has been accepted and is not finished. */
  readonly active: boolean;
}

/** Follows from the missions of a player, so a cancelled step simply comes back. */
export function storyProgress(
  missions: ReadonlyArray<{ readonly offer_key: string; readonly status: string }>,
): StoryProgress[] {
  const has = (factionId: string, step: number, status: string) =>
    missions.some(
      (entry) =>
        entry.status === status && storyKeyPart(entry.offer_key) === storyPart({ factionId, step }),
    );
  return Object.entries(missionChains).map(([factionId, { steps }]) => {
    let done = 0;
    while (done < steps.length && has(factionId, done, "completed")) done += 1;
    return { factionId, done, total: steps.length, active: has(factionId, done, "active") };
  });
}

/** The step that the stations of a faction offer to a player with this reputation. */
export function nextStep(
  progress: readonly StoryProgress[],
  factionId: string,
  points: number,
): StoryPosition | null {
  const story = progress.find((entry) => entry.factionId === factionId);
  if (!story || story.active || story.done >= story.total) return null;
  return points >= chainConfig.steps[story.done]!.reputationFrom
    ? { factionId, step: story.done }
    : null;
}
