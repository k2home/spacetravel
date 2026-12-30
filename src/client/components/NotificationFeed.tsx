import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { apiRequest, isRetryableApiError } from "../api/http.js";
import { useApiResource } from "../api/useApiResource.js";
import { useAuth } from "../auth/AuthProvider.js";
import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";

type Notification = {
  id: number;
  type: "system.discovered";
  systemId: string;
  systemName: string;
  regionName: string;
  sector: { x: number; y: number; z: number };
  occurredAt: string;
  discovererName: string | null;
  firstDiscoverer: boolean;
  read: boolean;
};

type NotificationFeedData = {
  notifications: Notification[];
  unreadCount: number;
  latestEventId: number;
};

export function NotificationFeed({
  limit = 30,
  compact = false,
}: {
  limit?: number;
  compact?: boolean;
}) {
  const t = useTranslation();
  const { language } = usePreferences();
  const { csrfToken } = useAuth();
  const { data, loading, error, reload } = useApiResource<NotificationFeedData>(
    `/api/notifications?limit=${limit}`,
  );
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const feed = data?.notifications ?? [];
  const dateLocale = language === "de" ? "de-DE" : "en-US";

  async function markAllRead() {
    if (!csrfToken || !data || data.latestEventId < 1) return;
    setBusy(true);
    setActionError("");
    try {
      await apiRequest<{ unreadCount: number }>("/api/notifications/read", {
        method: "POST",
        body: { throughEventId: data.latestEventId },
        csrfToken,
      });
      await reload();
      window.dispatchEvent(new Event("spacetravel:notifications-updated"));
    } catch (cause) {
      setActionError(
        cause instanceof Error
          ? cause.message
          : t("Benachrichtigungen konnten nicht aktualisiert werden."),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className={compact ? "notification-panel notification-panel-compact" : "notification-panel"}
      aria-label={compact ? t("Benachrichtigungen") : undefined}
      aria-labelledby={compact ? undefined : "notification-feed-title"}
    >
      <header className="notification-panel-heading">
        <div>
          {!compact && <div className="eyebrow">{t("GALAKTISCHE EREIGNISSE")}</div>}
          {compact ? (
            <h2>{t("Benachrichtigungen")}</h2>
          ) : (
            <h1 id="notification-feed-title">{t("Benachrichtigungen")}</h1>
          )}
          <p>
            {data?.unreadCount
              ? t("Ungelesene Ereignisse: ") + data.unreadCount
              : t("Du bist auf dem neuesten Stand.")}
          </p>
        </div>
        <div className="notification-actions">
          <button
            type="button"
            className="secondary-button"
            onClick={() => void reload()}
            disabled={loading || busy}
          >
            {t("Aktualisieren")}
          </button>
          {data && data.unreadCount > 0 ? (
            <button
              type="button"
              className="secondary-button"
              onClick={() => void markAllRead()}
              disabled={busy || !csrfToken}
              title={!csrfToken ? t("Sitzung bitte erneut laden.") : undefined}
            >
              {busy ? t("Wird gespeichert …") : t("Alle als gelesen markieren")}
            </button>
          ) : null}
        </div>
      </header>
      {!compact ? (
        <p className="notification-scope">
          {t(
            "Der Ereignisfeed verbindet galaktische Entdeckungen mit ihrer Region und den Sektorkoordinaten.",
          )}
        </p>
      ) : null}

      {loading && feed.length === 0 ? (
        <p className="notification-state" role="status">
          {t("Benachrichtigungen werden geladen …")}
        </p>
      ) : null}
      {error ? (
        <div className="notification-state notification-error" role="alert">
          <p>{error.message}</p>
          {isRetryableApiError(error) ? (
            <button type="button" className="secondary-button" onClick={() => void reload()}>
              {t("Erneut versuchen")}
            </button>
          ) : null}
        </div>
      ) : null}
      {actionError ? (
        <p className="notification-error" role="alert">
          {actionError}
        </p>
      ) : null}
      {!loading && !error && feed.length === 0 ? (
        <p className="notification-state">{t("Noch keine galaktischen Ereignisse vorhanden.")}</p>
      ) : null}

      <div className="notification-list">
        {feed.map((notification) => (
          <article
            className={
              notification.read ? "notification-item" : "notification-item notification-unread"
            }
            key={notification.id}
          >
            <span className="notification-unread-dot" aria-hidden="true" />
            <div className="notification-item-content">
              <div className="notification-item-meta">
                <time dateTime={notification.occurredAt}>
                  {new Intl.DateTimeFormat(dateLocale, {
                    dateStyle: "medium",
                    timeStyle: "short",
                  }).format(new Date(notification.occurredAt))}
                </time>
                {notification.firstDiscoverer ? (
                  <span className="event-first">{t("Erstentdeckung")}</span>
                ) : null}
                {!notification.read ? <span className="notification-new">{t("Neu")}</span> : null}
              </div>
              <strong>
                {t("System entdeckt")}: {notification.systemName}
              </strong>
              <p>
                {t("Sektor ")}
                {notification.sector.x} / {notification.sector.y} / {notification.sector.z}
                {" · "}
                {t("Region")}: {notification.regionName}
                {" · "}
                {t("Entdecker")}: {notification.discovererName ?? t("Unbekannt")}
              </p>
              <Link
                className="text-link"
                to={`/galaxy?${new URLSearchParams({
                  x: String(notification.sector.x),
                  y: String(notification.sector.y),
                  z: String(notification.sector.z),
                  systemId: notification.systemId,
                }).toString()}`}
              >
                {t("Auf Sternenkarte anzeigen")}
              </Link>
            </div>
          </article>
        ))}
      </div>
      {compact ? (
        <Link className="text-link notification-all-link" to="/events">
          {t("Alle Ereignisse anzeigen")} ↗
        </Link>
      ) : null}
    </section>
  );
}

export function NotificationLink() {
  const t = useTranslation();
  const { data, reload } = useApiResource<NotificationFeedData>("/api/notifications?limit=1");
  useEffect(() => {
    const refresh = () => void reload();
    window.addEventListener("spacetravel:notifications-updated", refresh);
    return () => window.removeEventListener("spacetravel:notifications-updated", refresh);
  }, [reload]);
  return (
    <Link
      className="account-link notification-nav-link"
      to="/events"
      aria-label={t("Benachrichtigungen")}
    >
      {t("Benachrichtigungen")}
      {data && data.unreadCount > 0 ? (
        <span className="notification-count">
          {data.unreadCount > 99 ? "99+" : data.unreadCount}
        </span>
      ) : null}
    </Link>
  );
}
2026-12-30T16:21:44.0838890
