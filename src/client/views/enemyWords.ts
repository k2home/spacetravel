import type { ApiResponses } from "../../shared/contracts.js";
import { useTranslation } from "../preferences/PreferencesProvider.js";

export type EnemyType = ApiResponses["/api/encounters/forecast"]["fights"][number]["enemy"]["type"];

/** What makes each kind of enemy special, and what to do about it. */
export function useEnemyWords() {
  const t = useTranslation();
  const words: Record<EnemyType, string> = {
    raider: t("Keine besondere Schwäche."),
    swarm: t("Viele kleine Schiffe. Ein Impulslaser trifft sie gut, eine Railgun schlecht."),
    armoured: t("Dicke Panzerung. Eine Railgun durchschlägt sie, ein Impulslaser kaum."),
    jammer: t("Stört das gezielte Schießen. Eine Ionenkanone lässt sich davon nicht beirren."),
    drones: t("Maschinen ohne Besatzung. Eine Ionenkanone bringt sie aus dem Takt."),
  };
  return (type: EnemyType | undefined) => (type ? words[type] : "");
}
