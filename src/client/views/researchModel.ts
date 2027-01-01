import { fillIn, percentOf, type GameRules } from "../api/gameRules.js";
import { useTranslation } from "../preferences/PreferencesProvider.js";

export type PersonalTechnologyId =
  "materials" | "precision" | "construction" | "geology" | "mining" | "cartography";
export type ResearchBranch = "production" | "resources" | "exploration";
export type BlueprintView = {
  recipeId: string;
  itemName: string;
  rarity: "rare" | "very-rare" | "unique";
  known: boolean;
};
export type ResearchData = {
  serverTime: string;
  currency: { name: string; fractionDigits: number };
  balanceMinorUnits: string;
  focus: ResearchBranch | null;
  branches: ResearchBranch[];
  running: {
    technology: PersonalTechnologyId;
    level: number;
    startedAt: string;
    finishesAt: string;
  } | null;
  technologies: Array<{
    id: PersonalTechnologyId;
    branch: ResearchBranch;
    level: number;
    requires: Array<{ id: PersonalTechnologyId; level: number; met: boolean }>;
    next: {
      creditsMinorUnits: string;
      seconds: number;
      materials: Array<{ itemId: string; name: string; quantity: number }>;
    };
  }>;
  blueprints: BlueprintView[];
  holds: Array<{
    shipId: string;
    name: string | null;
    stock: Record<string, number>;
    blueprints: BlueprintView[];
    stationId: string | null;
  }>;
  stations: Array<{
    id: string;
    name: string;
    factionName: string;
    offers: Array<
      BlueprintView & { priceMinorUnits: string; requiredReputation: number; trusted: boolean }
    >;
  }>;
};

export function useResearchLabels(): Record<
  PersonalTechnologyId,
  { name: string; effect: string }
> {
  const t = useTranslation();
  return {
    materials: { name: t("Werkstoffkunde"), effect: t("Herstellung dauert kürzer.") },
    precision: {
      name: t("Präzisionsfertigung"),
      effect: t("Module gelingen häufiger in besserer Qualität."),
    },
    construction: { name: t("Bautechnik"), effect: t("Basen und Module sind schneller fertig.") },
    geology: { name: t("Geologie"), effect: t("Förderanlagen liefern mehr.") },
    mining: { name: t("Abbautechnik"), effect: t("Schiffe bauen mehr ab.") },
    cartography: { name: t("Kartografie"), effect: t("Erkundungsdaten bringen mehr ein.") },
  };
}

type Milestones = Readonly<Record<keyof GameRules["milestones"], number>>;

/** How many milestones of a technology bring something. */
function lastMilestone(technology: PersonalTechnologyId, { bareMining }: Milestones): number {
  if (technology === "cartography") return 1;
  if (technology === "mining") return bareMining > 0 ? Math.ceil(1 / bareMining) : 0;
  return Infinity;
}

/** How many milestones have been reached and which level brings the next one. */
export function milestoneState(
  technology: PersonalTechnologyId,
  level: number,
  milestones: Milestones,
): { readonly reached: number; readonly nextLevel: number | null } {
  const last = lastMilestone(technology, milestones);
  const reached = Math.min(Math.floor(level / milestones.every), last);
  return { reached, nextLevel: reached < last ? (reached + 1) * milestones.every : null };
}

/** What a number of milestones brings altogether. */
export function useMilestoneWords() {
  const t = useTranslation();
  return (technology: PersonalTechnologyId, count: number, milestones: Milestones): string => {
    switch (technology) {
      case "materials":
        return fillIn(t("Aufträge in der Warteschlange je Schiff: +{count}"), {
          count: count * milestones.craftingJobs,
        });
      case "precision":
        return fillIn(t("Durchläufe je Auftrag im Schiff: +{count}"), {
          count: count * milestones.craftingRuns,
        });
      case "construction":
        return fillIn(t("Module je eigener Basis: +{count}"), {
          count: count * milestones.baseModules,
        });
      case "geology":
        return fillIn(t("Bauplätze im Orbit je eigenem Planeten: +{count}"), {
          count: count * milestones.orbitalSites,
        });
      case "mining":
        return fillIn(t("Abbau ohne passendes Modul mit {percent} % Tempo"), {
          percent: percentOf(Math.min(1, count * milestones.bareMining)),
        });
      case "cartography":
        return t("Tiefenscans ohne Tiefenscanner");
    }
  };
}
