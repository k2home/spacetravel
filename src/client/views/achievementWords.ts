import type { ApiResponses } from "../../shared/contracts.js";
import { useTranslation } from "../preferences/PreferencesProvider.js";

type Achievement = ApiResponses["/api/social/achievements"]["achievements"][number];
export type Deed = Achievement["id"];

export function useAchievementWords(): Record<Deed, { name: string; deed: string; icon: string }> {
  const t = useTranslation();
  return {
    scans: { name: t("Kartograf der Sterne"), deed: t("Systeme gescannt"), icon: "📡" },
    discoveries: { name: t("Pioniergeist"), deed: t("Erstentdeckungen"), icon: "🔭" },
    trips: { name: t("Weit gereist"), deed: t("Reisen beendet"), icon: "🧭" },
    missions: { name: t("Verlässliche Hilfe"), deed: t("Missionen erfüllt"), icon: "📜" },
    victories: { name: t("Piratenschreck"), deed: t("Kämpfe gewonnen"), icon: "⚔️" },
    mined: { name: t("Erz im Blut"), deed: t("Rohstoffe gefördert"), icon: "⛏️" },
    crafted: { name: t("Geschickte Hände"), deed: t("Gegenstände hergestellt"), icon: "🛠️" },
    sales: { name: t("Guter Riecher"), deed: t("Verkäufe in Credits"), icon: "💰" },
    help: { name: t("Da, wenn es zählt"), deed: t("Bei Ereignissen geholfen"), icon: "🤝" },
  };
}

/** The tier that comes next, or null once all are reached. */
export const nextTier = ({ tiers }: Pick<Achievement, "tiers">) =>
  tiers.find((tier) => tier.reachedAt === null) ?? null;
