import { factionPatterns, paintColours, paintPatterns } from "../../shared/paint.js";
import { factionTitles } from "../../shared/titles.js";
import { fillIn } from "../api/gameRules.js";
import { Link } from "react-router-dom";
import { useLiveReload } from "../api/live.js";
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
    rewards: {
      friendlyFrom: number;
      alliedFrom: number;
      moduleName: string;
      moduleDescription: string;
    };
    serviceFactor: number;
    station: { name: string; advantages: Array<{ text: string; percent: number }> };
    systems: Array<{ id: string; name: string; conquered: boolean }>;
    relations: Array<{ name: string; value: number }>;
    fleets: Array<{
      sector: { x: number; y: number; z: number };
      state: "patrol" | "battle" | "hunt" | "repair" | "hiding" | "raiding";
      strength: number;
    }>;
    wars: Array<{ systemName: string; opponentName: string; attacking: boolean }>;
  }>;
};

export function FactionsPage() {
  const t = useTranslation();
  const { language } = usePreferences();
  const word = language === "en" ? 1 : 0;
  const { data, error, reload } = useApiResource<Factions>("/api/factions");
  useLiveReload(["events"], reload, 60_000);
  const states = {
    patrol: t("auf Patrouille"),
    battle: t("im Gefecht"),
    hunt: t("jagt Piraten"),
    repair: t("in Reparatur"),
    hiding: t("versteckt"),
    raiding: t("auf Beutezug"),
  };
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
            "Missionen, Verkäufe an Stationen und Hilfe bei Ereignissen verbessern deinen Ruf bei der Fraktion, der das System gehört. Fraktionen führen Kriege und erobern Gebiete, auch wenn niemand spielt.",
          )}
        </p>
        <p>
          <Link to="/missions">{t("Zu den Missionen")}</Link>{" "}
          <Link to="/events">{t("Ereignisübersicht")}</Link>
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
            <dt>{t("Reparaturpreise")}</dt>
            <dd>{faction.serviceFactor.toLocaleString(language, { style: "percent" })}</dd>
            <dt>{t("Stationsart")}</dt>
            <dd>
              {t(faction.station.name)}:{" "}
              {faction.station.advantages.map((entry) => fillIn(t(entry.text), entry)).join(", ")}
            </dd>
            <dt>{t("Verbündete Fraktion")}</dt>
            <dd>{t(faction.allyName)}</dd>
            <dt>{t("Rivale")}</dt>
            <dd>{t(faction.rivalName)}</dd>
          </dl>
          <h3>{t("Belohnungen")}</h3>
          <ul className="faction-rewards">
            <li className={faction.points >= faction.rewards.friendlyFrom ? "reached" : undefined}>
              <span>
                {levels.friendly} ({t("ab")} {faction.rewards.friendlyFrom})
              </span>
              <span>
                {t("Titel")} „{factionTitles[faction.id]?.[word]}“, {t("Lackierung")} „
                {Object.values(paintColours)
                  .filter((colour) => colour.factionId === faction.id)
                  .map((colour) => colour.name[word])}
                “ {t("und")} „
                {Object.entries(factionPatterns)
                  .filter(([, id]) => id === faction.id)
                  .map(([pattern]) => paintPatterns[pattern]?.[word])}
                “
              </span>
            </li>
            <li className={faction.points >= faction.rewards.alliedFrom ? "reached" : undefined}>
              <span>
                {levels.allied} ({t("ab")} {faction.rewards.alliedFrom})
              </span>
              <span>
                {t("Modul")} „{t(faction.rewards.moduleName)}“:{" "}
                {t(faction.rewards.moduleDescription)}
              </span>
            </li>
          </ul>
          {faction.wars.map((war) => (
            <p key={war.systemName + war.opponentName}>
              <strong>{t("Krieg")}:</strong> {war.systemName},{" "}
              {war.attacking ? t("Angriff auf") : t("Verteidigung gegen")} {t(war.opponentName)}
            </p>
          ))}
          <details>
            <summary>{t("Beziehungen und Flotten")}</summary>
            <ul>
              {faction.relations.map((relation) => (
                <li key={relation.name}>
                  <span>{t(relation.name)}</span>
                  <strong>
                    {relation.value > 0 ? "+" : ""}
                    {relation.value}
                  </strong>
                </li>
              ))}
              {faction.fleets.map((fleet) => (
                <li key={Object.values(fleet.sector).join("/")}>
                  <span>
                    {t("Flotte in Sektor")} {fleet.sector.x} / {fleet.sector.y} / {fleet.sector.z}:{" "}
                    {states[fleet.state]}
                  </span>
                  <span>
                    {t("Stärke")} {fleet.strength}
                  </span>
                </li>
              ))}
            </ul>
          </details>
          <details>
            <summary>
              {t("Bekannte Systeme")} ({faction.systems.length})
            </summary>
            <p>
              {faction.systems.length
                ? faction.systems
                    .map((system) =>
                      system.conquered ? `${system.name} (${t("erobert")})` : system.name,
                    )
                    .join(", ")
                : t("Keine Systeme in der Nähe deiner Schiffe.")}
            </p>
          </details>
        </article>
      ))}
    </section>
  );
}
