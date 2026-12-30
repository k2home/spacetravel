import { Link } from "react-router-dom";
import { useApiResource } from "../api/useApiResource.js";
import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";

type Level = "hostile" | "unfriendly" | "neutral" | "friendly" | "allied";
type Factions = {
  limit: number;
  factions: Array<{
    id: string;
    name: string;
    description: string;
    allyName: string;
    rivalName: string;
    points: number;
    level: Level;
    payFactor: number;
    nextLevelAt: number | null;
    systems: Array<{ id: string; name: string }>;
  }>;
};

export function FactionsPage() {
  const t = useTranslation();
  const { language } = usePreferences();
  const { data, error } = useApiResource<Factions>("/api/factions");
  const levels: Record<Level, string> = {
    allied: t("Verbündet"),
    friendly: t("Befreundet"),
    neutral: t("Neutral"),
    unfriendly: t("Unfreundlich"),
    hostile: t("Feindlich"),
  };
  return (
    <section className="market-page">
      <header>
        <div className="eyebrow">{t("FRAKTIONEN")}</div>
        <h1>{t("Fraktionen und Ruf")}</h1>
        <p>
          {t(
            "Missionen und Verkäufe an Stationen verbessern deinen Ruf bei der Fraktion, der das System gehört.",
          )}
        </p>
        <p>
          <Link to="/missions">{t("Zu den Missionen")}</Link>
        </p>
      </header>
      {error ? (
        <p className="form-error" role="alert">
          {error.message}
        </p>
      ) : null}
      {!data && !error ? <p role="status">{t("Fraktionen werden geladen …")}</p> : null}
      {data?.factions.map((faction) => (
        <article className="market-station faction" key={faction.id}>
          <h2>{t(faction.name)}</h2>
          <p>{t(faction.description)}</p>
          <label>
            <span>
              {t("Ruf")}: <strong>{levels[faction.level]}</strong> ({faction.points})
            </span>
            <meter min={-data.limit} max={data.limit} value={faction.points} />
          </label>
          {faction.nextLevelAt !== null ? (
            <small>
              {t("Nächste Stufe ab")} {faction.nextLevelAt}
            </small>
          ) : null}
          <dl>
            <dt>{t("Stationspreise und Missionslohn")}</dt>
            <dd>{faction.payFactor.toLocaleString(language, { style: "percent" })}</dd>
            <dt>{t("Verbündete Fraktion")}</dt>
            <dd>{t(faction.allyName)}</dd>
            <dt>{t("Rivale")}</dt>
            <dd>{t(faction.rivalName)}</dd>
          </dl>
          <details>
            <summary>
              {t("Bekannte Systeme")} ({faction.systems.length})
            </summary>
            <p>
              {faction.systems.length
                ? faction.systems.map((system) => system.name).join(", ")
                : t("Keine Systeme in der Nähe deiner Schiffe.")}
            </p>
          </details>
        </article>
      ))}
    </section>
  );
}
