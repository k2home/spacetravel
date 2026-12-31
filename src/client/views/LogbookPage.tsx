import { useState } from "react";
import { Link } from "react-router-dom";
import { apiRequest } from "../api/http.js";
import { useApiResource } from "../api/useApiResource.js";
import { useAuth } from "../auth/AuthProvider.js";
import { BookmarkList } from "./Bookmarks.js";
import { StationHints } from "./StationHints.js";
import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";

type Log = {
  canSell: boolean;
  surveys: Array<{
    systemId: string;
    systemName: string;
    sector: { x: number; y: number; z: number };
    level: 1 | 2;
    scannedAt: string;
    value: number;
    visitedLocations: number;
    source: string | null;
    published: boolean;
  }>;
};

export function LogbookPage() {
  const t = useTranslation();
  const { language } = usePreferences();
  const { csrfToken } = useAuth();
  const { data, error, reload } = useApiResource<Log>("/api/exploration/log");
  const social = useApiResource<{ friends: Array<{ id: string; name: string }> }>("/api/social");
  const friends = social.data?.friends ?? [];
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [actionError, setActionError] = useState("");

  async function run(path: string, body: Record<string, string>, success: string) {
    if (!csrfToken || busy) return;
    setBusy(true);
    setFeedback("");
    setActionError("");
    try {
      await apiRequest("/api/exploration/" + path, { method: "POST", csrfToken, body });
      setFeedback(success);
    } catch (cause) {
      setActionError(
        cause instanceof Error ? cause.message : t("Aktion konnte nicht ausgeführt werden."),
      );
    } finally {
      await reload();
      setBusy(false);
    }
  }

  return (
    <section className="market-page">
      <header>
        <div className="eyebrow">{t("LOGBUCH")}</div>
        <h1>{t("Logbuch")}</h1>
        <p>
          {t(
            "Hier stehen die Systeme, die du gescannt hast. Stationen kaufen die Daten, solange sie neu für sie sind.",
          )}
        </p>
        <p>
          <Link to="/galaxy">{t("Zur Sternenkarte")}</Link>
        </p>
      </header>
      {error || actionError ? (
        <p className="form-error" role="alert">
          {actionError || error?.message}
        </p>
      ) : null}
      {feedback ? <p role="status">{feedback}</p> : null}
      {!data && !error ? <p role="status">{t("Logbuch wird geladen …")}</p> : null}
      {data && !data.canSell && data.surveys.length ? (
        <p>{t("Zum Verkaufen muss eines deiner Schiffe an einer Station liegen.")}</p>
      ) : null}
      {data && !data.surveys.length ? <p>{t("Du hast noch kein System gescannt.")}</p> : null}
      <BookmarkList />
      <StationHints />
      {data?.surveys.length ? (
        <article className="market-station">
          <ul>
            {data.surveys.map((survey) => (
              <li key={survey.systemId}>
                <div>
                  <strong>
                    <Link
                      to={`/system?x=${survey.sector.x}&y=${survey.sector.y}&z=${survey.sector.z}&systemId=${survey.systemId}`}
                    >
                      {survey.systemName}
                    </Link>
                  </strong>
                  <span>
                    {survey.level === 2 ? t("Tiefenscan") : t("Einfacher Scan")},{" "}
                    {new Date(survey.scannedAt).toLocaleDateString(language, {
                      dateStyle: "medium",
                    })}
                  </span>
                  <span>
                    {t("Untersuchte Orte")}: {survey.visitedLocations}
                  </span>
                  {survey.source ? (
                    <span>
                      {t("Quelle")}: {survey.source}
                    </span>
                  ) : null}
                  <details>
                    <summary>{t("Weitergeben")}</summary>
                    {survey.published ? (
                      <p>{t("Diese Daten sind öffentlich.")}</p>
                    ) : (
                      <button
                        type="button"
                        disabled={busy || !csrfToken}
                        onClick={() =>
                          void run(
                            "publication",
                            { systemId: survey.systemId },
                            t("Daten für alle veröffentlicht."),
                          )
                        }
                      >
                        {t("Für alle veröffentlichen")}
                      </button>
                    )}
                    {friends.map((friend) => (
                      <button
                        key={friend.id}
                        type="button"
                        disabled={busy || !csrfToken}
                        onClick={() =>
                          void run(
                            "share",
                            { systemId: survey.systemId, friendId: friend.id },
                            t("Daten geteilt."),
                          )
                        }
                      >
                        {t("Teilen mit")} {friend.name}
                      </button>
                    ))}
                  </details>
                  {survey.value > 0 ? (
                    <span>
                      {t("Wert der Daten")}: {survey.value.toLocaleString(language)} Credits
                    </span>
                  ) : null}
                </div>
                {survey.value > 0 ? (
                  <button
                    type="button"
                    disabled={busy || !data.canSell || !csrfToken}
                    onClick={() =>
                      void run(
                        "sale",
                        { systemId: survey.systemId },
                        t("Erkundungsdaten verkauft."),
                      )
                    }
                  >
                    {t("Daten verkaufen")}
                  </button>
                ) : (
                  <small>{survey.source ? t("Nicht verkäuflich") : t("Verkauft")}</small>
                )}
              </li>
            ))}
          </ul>
        </article>
      ) : null}
    </section>
  );
}
