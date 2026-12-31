import { fillIn, percentOf, useGameRules } from "../api/gameRules.js";
import { useTranslation } from "../preferences/PreferencesProvider.js";

export type TechnologyId =
  "materials" | "geology" | "automation" | "construction" | "mining" | "administration";
export type ProjectKind = "hangar" | "academy" | "depot" | "institute";
export type StaffRole = "engineer" | "scientist" | "mechanic";
export type PlaceType = "base" | "ship" | "project";
export type Cost = {
  creditsMinorUnits: string;
  seconds: number;
  materials: Array<{ itemId: string; name: string; quantity: number; inStorage: number }>;
};
type Period = { incomeMinorUnits: string; expensesMinorUnits: string };
export type Development = {
  serverTime: string;
  crewName: string;
  currency: { name: string; fractionDigits: number };
  rights: string[];
  treasuryMinorUnits: string;
  /** Empty without a limit. */
  researchBudgetMinorUnits: string | null;
  members: Array<{ id: string; name: string }>;
  technologies: Array<{
    id: TechnologyId;
    branch: "production" | "resources" | "organization";
    level: number;
    missing: TechnologyId[];
    requires: Array<{ id: TechnologyId; level: number }>;
    next: Cost;
    running: { startedAt: string; finishesAt: string } | null;
  }>;
  labs: Array<{ baseId: string; name: string; free: number; durationFactor: number }>;
  staff: {
    resting: boolean;
    nextPaymentAt: string;
    limit: number;
    roles: Array<{
      role: StaffRole;
      workplaces: PlaceType[];
      hireMinorUnits: string;
      hourlyMinorUnits: string;
    }>;
    people: Array<{
      id: string;
      role: StaffRole;
      name: string;
      place: { type: PlaceType; id: string } | null;
      placeName: string | null;
    }>;
    places: Array<{ type: "base" | "ship"; id: string; name: string }>;
  };
  projects: Array<{
    id: string;
    kind: ProjectKind;
    level: number;
    manager: { id: string; name: string } | null;
    startedAt: string | null;
    finishesAt: string | null;
    tasks: Array<{
      itemId: string;
      name: string;
      required: number;
      delivered: number;
      priceMinorUnits: string;
      assignee: { id: string; name: string } | null;
      inStorage: number;
    }>;
  }>;
  facilities: Array<{ kind: ProjectKind; level: number; running: boolean; next: Cost }>;
  finances: {
    hourlyMinorUnits: string;
    hoursLeft: number | null;
    warningHours: number;
    details: {
      wagesMinorUnits: string;
      extractorsMinorUnits: string;
      report: {
        current: Period;
        previous: Period;
        kinds: Array<{ kind: string } & Period>;
      };
    } | null;
  };
  assets: {
    planets: number;
    bases: number;
    ships: number;
    staff: number;
    research: number;
    runningResearch: number;
    projects: number;
    storedItems: number;
  };
  containers: Array<{
    id: string;
    name: string | null;
    stacks: Array<{ itemId: string; quantity: number }>;
  }>;
};

export function useDevelopmentLabels() {
  const t = useTranslation();
  const rules = useGameRules();
  const technologies: Record<TechnologyId, { name: string; effect: string }> = {
    materials: {
      name: t("Werkstoffkunde"),
      effect: t("Alle Mitglieder stellen Waren schneller her."),
    },
    geology: { name: t("Geologie"), effect: t("Förderanlagen liefern mehr.") },
    automation: { name: t("Automatisierung"), effect: t("Fabriken arbeiten schneller.") },
    construction: {
      name: t("Bautechnik"),
      effect: t("Basen und Module sind schneller fertig."),
    },
    mining: { name: t("Abbautechnik"), effect: t("Schiffe aller Mitglieder bauen mehr ab.") },
    administration: { name: t("Verwaltungslehre"), effect: t("Gehälter sinken.") },
  };
  const projects: Record<ProjectKind, { name: string; effect: string }> = {
    hangar: {
      name: t("Raumdock"),
      effect: fillIn(t("Platz für {count} weitere Crew-Schiffe"), { count: rules?.hangarShips }),
    },
    academy: {
      name: t("Akademie"),
      effect: fillIn(t("Platz für {count} weitere Angestellte"), { count: rules?.academyStaff }),
    },
    depot: {
      name: t("Zentraldepot"),
      effect: fillIn(t("{count} Einheiten mehr Platz im Crew-Lager"), { count: rules?.depotUnits }),
    },
    institute: {
      name: t("Forschungsinstitut"),
      effect: fillIn(t("Forschung geht {percent} % schneller"), {
        percent: percentOf(rules?.instituteBonus),
      }),
    },
  };
  /** The server writes both as a key with a level, for example "materials:2". */
  function subject(value: string): string {
    const [key, level] = value.split(":");
    const name =
      technologies[key as TechnologyId]?.name ?? projects[key as ProjectKind]?.name ?? null;
    return name && level ? `${name} ${level}` : value;
  }
  return { technologies, projects, subject };
}

/** How many units of an item the project still needs and the storage can give. */
export const deliverable = (
  task: { required: number; delivered: number },
  available: number,
): number => Math.max(0, Math.min(task.required - task.delivered, available));

/** Whether the treasury, the own budget and the storage of the crew cover the costs. */
export function shortageOf(
  cost: Cost,
  treasuryMinorUnits: string,
  budgetMinorUnits: string | null,
): "money" | "budget" | "materials" | null {
  const price = BigInt(cost.creditsMinorUnits);
  if (cost.materials.some((entry) => entry.inStorage < entry.quantity)) return "materials";
  if (BigInt(treasuryMinorUnits) < price) return "money";
  return budgetMinorUnits !== null && BigInt(budgetMinorUnits) < price ? "budget" : null;
}
