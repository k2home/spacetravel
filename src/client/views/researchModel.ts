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
