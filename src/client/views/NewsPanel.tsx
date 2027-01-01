import { useState } from "react";
import type { ApiResponses } from "../../shared/contracts.js";
import { fillIn } from "../api/gameRules.js";
import { useLiveReload } from "../api/live.js";
import { useApiResource } from "../api/useApiResource.js";
import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";
import type { CrisisKind } from "./incidentsModel.js";
import "./NewsPanel.css";

type News = ApiResponses["/api/news"]["news"][number];
const shortList = 8;

function useNewsText(): (entry: News) => { icon: string; text: string } {
  const t = useTranslation();
  const crises: Record<CrisisKind, string> = {
    strike: t("ein Streik der Bergleute"),
    energy: t("ein Energiemangel"),
    water: t("ein Wassermangel"),
    blockade: t("eine Blockade"),
    epidemic: t("eine Epidemie"),
  };
  return (entry) => {
    if (entry.kind === "named") {
      const who = entry.playerName ?? t("Jemand");
      return {
        icon: "🏷️",
        text: fillIn(t("{who} gibt einem System den Namen {system}."), {
          who,
          system: entry.systemName,
        }),
      };
    }
    if (entry.kind === "relic") {
      return {
        icon: "💎",
        text: fillIn(t("{who} birgt das einzigartige Fundstück „{item}“ im System {system}."), {
          who: entry.playerName ?? t("Jemand"),
          item: t(entry.itemName),
          system: entry.systemName ?? t("Unbekannt"),
        }),
      };
    }
    if (entry.kind === "crew") {
      return {
        icon: "🧑‍🚀",
        text: fillIn(t("Eine neue Crew ist unterwegs: {crew}."), { crew: entry.crewName }),
      };
    }
    if (entry.kind === "discoveries") {
      return {
        icon: "🔭",
        text:
          entry.count === 1
            ? t("Ein System wurde zum ersten Mal entdeckt.")
            : fillIn(t("{count} Systeme wurden zum ersten Mal entdeckt."), { count: entry.count }),
      };
    }
    const names = {
      system: entry.systemName,
      attacker: t(entry.attackerName ?? ""),
      defender: t(entry.defenderName ?? ""),
      crisis: entry.crisis ? crises[entry.crisis] : t("eine Notlage"),
    };
    const texts = {
      war: {
        started: t("Die {attacker} greift {system} an. Die {defender} verteidigt das Gebiet."),
        succeeded: t("Die {attacker} erobert das Gebiet um {system} von der {defender}."),
        failed: t("Die {defender} hält {system}. Der Angriff der {attacker} ist gescheitert."),
      },
      raid: {
        started: t("Piraten machen die Umgebung von {system} unsicher."),
        succeeded: t("Die Piraten bei {system} sind besiegt."),
        failed: t("Die Piraten bei {system} ziehen mit ihrer Beute ab."),
      },
      aid: {
        started: t("Die Bewohner von {system} bitten um Hilfe. Der Grund: {crisis}."),
        succeeded: t("Gemeinsame Hilfe rettet {system}. Überstanden ist {crisis}."),
        failed: t("Für {system} kam die Hilfe zu spät. Der Grund war {crisis}."),
      },
      anomaly: {
        started: t("Forscher melden eine Anomalie bei {system}."),
        succeeded: t("Die Anomalie bei {system} ist erforscht."),
        failed: t("Die Anomalie bei {system} ist verschwunden, bevor sie erforscht war."),
      },
    };
    const icons = { war: "⚔️", raid: "🏴‍☠️", aid: "🆘", anomaly: "🌀" };
    return {
      icon: icons[entry.incident],
      text: fillIn(texts[entry.incident][entry.phase], names),
    };
  };
}

/** What has happened in the galaxy lately, for everybody. */
export function NewsPanel() {
  const t = useTranslation();
  const { language } = usePreferences();
  const textOf = useNewsText();
  const [all, setAll] = useState(false);
  const { data, error, reload } = useApiResource<ApiResponses["/api/news"]>("/api/news");
  useLiveReload(["events"], reload, 120_000);
  const news = data?.news ?? [];
  return (
    <section className="market-page news-panel" aria-labelledby="news-heading">
      <h2 id="news-heading">{t("Galaxienachrichten")}</h2>
      {error ? (
        <p className="form-error" role="alert">
          {error.message}
        </p>
      ) : null}
      {data && news.length === 0 ? (
        <p>{t("Zurzeit ist es ruhig in der Galaxie.")}</p>
      ) : (
        <ol>
          {(all ? news : news.slice(0, shortList)).map((entry) => {
            const { icon, text } = textOf(entry);
            return (
              <li key={entry.id}>
                <span aria-hidden="true">{icon}</span>
                <span>{text}</span>
                <time dateTime={entry.at}>
                  {new Date(entry.at).toLocaleString(language, {
                    dateStyle: "short",
                    timeStyle: "short",
                  })}
                </time>
              </li>
            );
          })}
        </ol>
      )}
      {news.length > shortList ? (
        <button type="button" className="text-link" onClick={() => setAll(!all)}>
          {all ? t("Weniger anzeigen") : `${t("Alle anzeigen")} (${news.length})`}
        </button>
      ) : null}
    </section>
  );
}
