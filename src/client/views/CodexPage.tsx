import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useApiResource } from "../api/useApiResource.js";
import { filterGuideTopics } from "../content/guide.js";
import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";
import { CodexFigures, type CodexData } from "./CodexFigures.js";

export function CodexPage() {
  const t = useTranslation();
  const { language } = usePreferences();
  const { data } = useApiResource<CodexData>("/api/codex");
  const [query, setQuery] = useState("");
  const filteredTopics = useMemo(
    () => filterGuideTopics(query, t, language === "de" ? "de-DE" : "en-US"),
    [language, query, t],
  );

  return (
    <section className="codex-page">
      <header className="codex-heading">
        <div className="eyebrow">{t("WISSEN UND SPIELHILFE")}</div>
        <h1>{t("Nachschlagewerk")}</h1>
        <p>{t("So funktioniert das Spiel. Die Zahlen sind die Werte, die gerade gelten.")}</p>
      </header>
      <label className="codex-search">
        <span>{t("Nach Themen suchen")}</span>
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t("Begriff oder Thema eingeben")}
        />
      </label>
      {filteredTopics.length === 0 ? (
        <p className="codex-empty">{t("Keine passenden Themen gefunden.")}</p>
      ) : (
        <div className="codex-grid">
          {filteredTopics.map((topic) => (
            <article className="codex-card" key={topic.id}>
              <h2>{t(topic.title)}</h2>
              <p>{t(topic.summary)}</p>
              <ul>
                {topic.details.map((detail) => (
                  <li key={detail}>{t(detail)}</li>
                ))}
              </ul>
              {data ? <CodexFigures topic={topic.id} data={data} /> : null}
              <Link className="text-link" to={topic.route}>
                {t("Bereich öffnen")}
              </Link>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
