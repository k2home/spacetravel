import { stories } from "../../shared/stories.js";
import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";
import type { TripEvent } from "./travelModel.js";

type Event = Pick<TripEvent, "kind" | "detail">;
const storyOf = (kind: string) =>
  Object.hasOwn(stories, kind) ? stories[kind as keyof typeof stories] : undefined;

/** Texts for everything that happens on the way, in the language of the player. */
export function useEventWords() {
  const t = useTranslation();
  const { language } = usePreferences();
  const say = (words: readonly [string, string] | undefined) =>
    words?.[language === "en" ? 1 : 0] ?? "";
  const titles: Record<string, string> = {
    trader: t("Händler teilen Treibstoff"),
    patrol: t("Patrouille hilft bei Reparaturen"),
    cargo: t("Treibende Fracht gefunden"),
    scan: t("System im Vorbeiflug gescannt"),
    hazard: t("Trümmerfeld"),
    attack: t("Angriff"),
  };
  const places = { wreck: t("Wrack"), anomaly: t("Anomalie") };
  const choices: Record<string, string> = {
    through: t("Hindurchfliegen"),
    detour: t("Umfliegen"),
    investigate: t("Untersuchen"),
    ignore: t("Weiterfliegen"),
  };
  const done: Record<string, string> = {
    through: t("durchflogen"),
    detour: t("umflogen"),
    investigate: t("untersucht"),
    ignore: t("nicht untersucht"),
  };
  return {
    title: ({ kind, detail }: Event): string =>
      say(storyOf(kind)?.title) ||
      (kind === "discovery"
        ? detail.place
          ? places[detail.place]
          : t("Entdeckung")
        : (titles[kind] ?? t("Ereignis"))),
    question(event: Event): string {
      const story = storyOf(event.kind);
      if (story) return `${say(story.title)}. ${say(story.text)}`;
      if (event.kind === "hazard") {
        return t("Trümmerfeld voraus. Hindurch geht es schneller, kostet aber Hülle.");
      }
      return event.detail.place === "anomaly"
        ? t("Anomalie entdeckt. Möchtest du sie untersuchen?")
        : t("Wrack entdeckt. Möchtest du es untersuchen?");
    },
    choice: (event: Event, id: string): string =>
      say(storyOf(event.kind)?.choices[id]) || (choices[id] ?? id),
    decided({ kind, detail }: Event): string {
      const story = storyOf(kind);
      if (!story) return detail.choice ? (done[detail.choice] ?? "") : "";
      const choice = say(story.choices[detail.choice ?? ""]);
      return [choice, say(story.results[detail.result ?? ""])].filter(Boolean).join(". ");
    },
  };
}
