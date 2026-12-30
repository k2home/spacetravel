import { Link } from "react-router-dom";
import { isRetryableApiError } from "../api/http.js";
import { useApiResource } from "../api/useApiResource.js";
import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";

type WorldEvent = {
  id: number;
  systemId: string;
  systemName: string;
  sector: { x: number; y: number; z: number };
  occurredAt: string;
  discovererName: string | null;
  firstDiscoverer: boolean;
};

export function EventsPage() {
  const t = useTranslation();
  const { language } = usePreferences();
  const { data, loading, error, reload } = useApiResource<{ events: WorldEvent[] }>(
    "/api/world/events/recent?limit=30",
  );
  const events = data?.events ?? [];
  const dateLocale = language === "de" ? "de-DE" : "en-US";

  return (
    <section className="events-page">
      <header className="events-heading">
        <div>
          <div className="eyebrow">{t("GALAKTISCHE EREIGNISSE")}</div>
          <h1>{t("Ereignisübersicht")}</h1>
          <p>
            {t(
              "Wichtige Entdeckungen in der Galaxie, mit betroffenen Sternensystemen und Sektorkoordinaten.",
            )}
          </p>
        </div>
        <button
          type="button"
          className="secondary-button"
          disabled={loading}
          onClick={() => void reload()}
        >
          {loading ? t("Aktualisierung läuft …") : t("Aktualisieren")}
        </button>
      </header>
      <p className="events-scope">
        {t(
          "Derzeit werden Systementdeckungen angezeigt. Weitere Ereignistypen werden mit den jeweiligen Spielsystemen angebunden.",
        )}
      </p>
      {loading && events.length === 0 ? (
        <div className="events-state" role="status">
          {t("Ereignisse werden geladen …")}
        </div>
      ) : null}
      {error ? (
        <div className="events-state events-error" role="alert">
          <p>{error.message}</p>
          {isRetryableApiError(error) ? (
            <button type="button" className="secondary-button" onClick={() => void reload()}>
              {t("Erneut versuchen")}
            </button>
          ) : null}
        </div>
      ) : null}
      {!loading && !error && events.length === 0 ? (
        <div className="events-state">{t("Noch keine Entdeckungsereignisse vorhanden.")}</div>
      ) : null}
      {loading && events.length > 0 ? (
        <p className="resource-refreshing" role="status">
          {t("Aktualisierung läuft …")}
        </p>
      ) : null}
      <div className="events-list">
        {events.map((event) => (
          <article className="event-card" key={event.id}>
            <div className="event-marker">
              <span />
            </div>
            <div className="event-content">
              <div className="event-meta">
                {new Intl.DateTimeFormat(dateLocale, {
                  dateStyle: "medium",
                  timeStyle: "short",
                }).format(new Date(event.occurredAt))}
                {event.firstDiscoverer ? (
                  <span className="event-first">{t("Erstentdeckung")}</span>
                ) : null}
              </div>
              <h2>
                {t("System entdeckt")}: {event.systemName}
              </h2>
              <p>
                {t("Sektor ")}
                {event.sector.x} / {event.sector.y} / {event.sector.z} · {t("Entdecker")}:{" "}
                {event.discovererName ?? t("Unbekannt")}
              </p>
              <Link
                className="text-link"
                to={`/galaxy?${new URLSearchParams({
                  x: String(event.sector.x),
                  y: String(event.sector.y),
                  z: String(event.sector.z),
                  systemId: event.systemId,
                }).toString()}`}
              >
                {t("Sternenkarte öffnen")}
              </Link>
              <Link
                className="text-link"
                to={`/system?x=${event.sector.x}&y=${event.sector.y}&z=${event.sector.z}&systemId=${event.systemId}`}
              >
                {t("Systemansicht öffnen")}
              </Link>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
