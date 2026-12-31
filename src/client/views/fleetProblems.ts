import { useTranslation } from "../preferences/PreferencesProvider.js";

export type FleetProblem = "empty" | "busy" | "scattered" | "damaged" | "distance";

/** Why a fleet of the crew cannot leave. */
export function useFleetProblems(): Record<FleetProblem, string> {
  const t = useTranslation();
  return {
    empty: t("Die Flotte hat keine Schiffe."),
    busy: t("Mindestens ein Schiff ist unterwegs oder wird gerade gesteuert."),
    scattered: t("Alle Schiffe müssen im selben System liegen."),
    damaged: t("Mindestens ein Schiff muss zuerst repariert werden."),
    distance: t("Das Ziel ist zu weit entfernt."),
  };
}
