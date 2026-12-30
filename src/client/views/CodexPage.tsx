import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { guideTopics } from "../content/guide.js";
import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";
export function CodexPage() {
  const t = useTranslation();
  const { language } = usePreferences();
  const [query, setQuery] = useState("");
  const filteredTopics = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase(language === "de" ? "de-DE" : "en-US");
    if (!normalized) return guideTopics;
    return guideTopics.filter((topic) =>
      [topic.title, topic.summary, ...topic.details]
        .map((value) => t(value))
        .join(" ")
        .toLocaleLowerCase(language === "de" ? "de-DE" : "en-US")
        .includes(normalized),
    );
  }, [language, query, t]);
  return (
    <section className="codex-page">
      <header className="codex-heading">
        <div className="eyebrow">{t("WISSEN UND SPIELHILFE")}</div>
        <h1>{t("Nachschlagewerk")}</h1>
        <p>{t("Grundlagen, Abläufe und Sicherheitsregeln der Spielsysteme an einem Ort.")}</p>
      </header>
      <div className="codex-grid">
        {guideTopics.map((topic) => (
          <article className="codex-card" key={topic.id}>
            <div className="eyebrow">{t("SPIELWISSEN")}</div>
            <h2>{t(topic.title)}</h2>
            <p>{t(topic.summary)}</p>
            <ul>
              {topic.details.map((detail) => (
                <li key={detail}>{t(detail)}</li>
              ))}
            </ul>
            <Link className="text-link" to={topic.route}>
              {t("Bereich öffnen")}
            </Link>
          </article>
        ))}
      </div>
    </section>
  );
}
