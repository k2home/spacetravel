import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";
import { useCrewLabels } from "./CrewPage.js";
import { useDevelopmentLabels } from "./developmentModel.js";

export type CrewLogEntry = {
  id: number;
  kind: string;
  type: string;
  actorName: string;
  subject: string;
  occurredAt: string;
};

export function CrewLog({ entries }: { entries: readonly CrewLogEntry[] }) {
  const t = useTranslation();
  const { language } = usePreferences();
  const labels = useCrewLabels();
  const development = useDevelopmentLabels();
  return (
    <ol className="crew-log">
      {entries.map((entry) => (
        <li key={entry.id}>
          <small>
            {new Date(entry.occurredAt).toLocaleString(language, {
              dateStyle: "short",
              timeStyle: "short",
            })}{" "}
            {entry.actorName ? `· ${entry.actorName}` : ""}
            {entry.kind === "action" ? ` · ${t("nur für Berechtigte")}` : ""}
          </small>
          <span>
            {labels.events[entry.type] ?? entry.type}
            {entry.subject
              ? `: ${/^(research|project)\./.test(entry.type) ? development.subject(entry.subject) : entry.subject}`
              : ""}
          </span>
        </li>
      ))}
    </ol>
  );
}
