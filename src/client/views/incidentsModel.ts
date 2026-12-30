import { useTranslation } from "../preferences/PreferencesProvider.js";

export type IncidentKind = "war" | "raid" | "aid" | "anomaly";
export type CrisisKind = "strike" | "energy" | "water" | "blockade" | "epidemic";
export type Incident = {
  id: string;
  kind: IncidentKind;
  location: { systemId: string; name: string; sector: { x: number; y: number; z: number } };
  progress: number;
  goal: number;
  crisis: CrisisKind | null;
  itemId: string | null;
  itemName: string | null;
  payMinorUnits: string | null;
  sides: Array<{ id: string; name: string }>;
  factionName: string;
  startedAt: string;
  endsAt: string | null;
  distance: number;
  ownContributions: Array<{ side: string; amount: number }>;
  nextContributionAt: string | null;
  bonusMinorUnits: string;
  ships: Array<{ id: string; name: string; carried: number }>;
};
export type Incidents = {
  currency: { name: string; fractionDigits: number };
  incidents: Incident[];
};

export function useIncidentTitles(): (kind: IncidentKind) => string {
  const t = useTranslation();
  const titles: Record<IncidentKind, string> = {
    war: t("Fraktionskrieg"),
    raid: t("Piratenüberfälle"),
    aid: t("Hilfsaktion"),
    anomaly: t("Anomalie"),
  };
  return (kind) => titles[kind];
}
