import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Navigate } from "react-router-dom";
import { apiRequest } from "../api/http.js";
import { useAuth } from "../auth/AuthProvider.js";
import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";

type Session = { id: string; createdAt: string; lastSeenAt: string; expiresAt: string };
function date(value: string, language: "de" | "en") {
  return new Intl.DateTimeFormat(language === "de" ? "de-DE" : "en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}
export function AccountPage() {
  const { account, status, csrfToken, signOut, refreshAccount } = useAuth();
  const { language } = usePreferences();
  const t = useTranslation();
  const [sessions, setSessions] = useState<Session[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<"player" | "moderator" | "admin">("player");
  const [busy, setBusy] = useState(false);
  const [updateBusy, setUpdateBusy] = useState(false);
  const [updateMessage, setUpdateMessage] = useState("");
  const [updateState, setUpdateState] = useState("");
  const loadSessions = useCallback(async () => {
    setLoading(true);
    try {
      const result = await apiRequest<{ sessions: Session[] }>("/api/account/sessions");
      setSessions(result.sessions);
      setError("");
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : t("Sitzungen konnten nicht geladen werden."),
      );
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    if (account) void loadSessions();
  }, [account, loadSessions]);
  async function revoke(sessionId: string) {
    if (!csrfToken) {
      setError(t("Bitte erneut anmelden, um Sitzungen zu widerrufen."));
      return;
    }
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await apiRequest("/api/account/sessions/revoke", {
        method: "DELETE",
        body: { sessionId },
        csrfToken,
      });
      setMessage(t("Sitzung widerrufen."));
      await loadSessions();
      await refreshAccount();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : t("Sitzung konnte nicht widerrufen werden."),
      );
    } finally {
      setBusy(false);
    }
  }
  async function invite(event: FormEvent) {
    event.preventDefault();
    if (!csrfToken) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await apiRequest("/api/admin/invites", {
        method: "POST",
        body: { email: inviteEmail.trim(), role: inviteRole },
        csrfToken,
      });
      setMessage(t("Einladung wurde zur Zustellung übergeben."));
      setInviteEmail("");
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : t("Einladung konnte nicht erstellt werden."),
      );
    } finally {
      setBusy(false);
    }
  }
  async function requestServerUpdate() {
    if (!csrfToken) {
      setUpdateMessage(t("Bitte erneut anmelden, um ein Serverupdate zu starten."));
      return;
    }
    setUpdateBusy(true);
    setUpdateMessage("");
    try {
      const result = await apiRequest<{ status: string; message: string }>("/api/admin/update", {
        method: "POST",
        csrfToken,
      });
      setUpdateState(result.status);
      setUpdateMessage(result.message);
    } catch (cause) {
      setUpdateMessage(
        cause instanceof Error ? cause.message : t("Update konnte nicht gestartet werden."),
      );
    } finally {
      setUpdateBusy(false);
    }
  }
  async function refreshUpdateStatus() {
    setUpdateBusy(true);
    try {
      const result = await apiRequest<{ status?: string; message?: string }>(
        "/api/admin/update/status",
      );
      setUpdateState(result.status ?? "unknown");
      setUpdateMessage(result.message ?? "");
    } catch (cause) {
      setUpdateMessage(
        cause instanceof Error ? cause.message : t("Update-Status konnte nicht geladen werden."),
      );
    } finally {
      setUpdateBusy(false);
    }
  }
  async function logout() {
    setBusy(true);
    setError("");
    try {
      await signOut();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("Abmeldung fehlgeschlagen."));
    } finally {
      setBusy(false);
    }
  }
  if (status === "checking") {
    return (
      <section className="section-placeholder" aria-live="polite">
        {t("Kontositzung wird geprüft …")}
      </section>
    );
  }
  if (!account) return <Navigate to="/login" replace />;
  const canInvite = account.roles.includes("admin");
  return (
    <div className="page-stack">
      <section className="section-placeholder account-panel">
        <div className="eyebrow">{t("PERSÖNLICHES KONTO")}</div>
        <h1>{account.playerName}</h1>
        <dl className="account-facts">
          <div>
            <dt>{t("Kontostatus")}</dt>
            <dd>{t(account.status)}</dd>
          </div>
          <div>
            <dt>{t("Rollen")}</dt>
            <dd>{account.roles.map((role) => t(role)).join(", ")}</dd>
          </div>
          <div>
            <dt>{t("Zwei-Faktor-Authentifizierung")}</dt>
            <dd>{account.twoFactorEnabled ? t("Aktiviert") : t("Nicht aktiviert")}</dd>
          </div>
        </dl>
        {!csrfToken && (
          <p className="implementation-note">
            {t(
              "Deine Sitzung wurde über das sichere HttpOnly-Cookie wiederhergestellt. Der CSRF-Token wird bewusst nicht dauerhaft gespeichert. Für schreibende Kontoaktionen musst du dich erneut anmelden.",
            )}
          </p>
        )}
        <button
          className="secondary-button"
          disabled={busy || !csrfToken}
          onClick={() => void logout()}
        >
          {t("Abmelden")}
        </button>
      </section>
      <section className="section-placeholder account-panel">
        <div className="section-heading">
          <div>
            <div className="eyebrow">{t("SICHERHEIT")}</div>
            <h2>{t("Aktive Sitzungen")}</h2>
          </div>
          <button
            className="secondary-button"
            onClick={() => void loadSessions()}
            disabled={loading}
          >
            {t("Aktualisieren")}
          </button>
        </div>
        {loading ? (
          <p aria-live="polite">{t("Sitzungen werden geladen …")}</p>
        ) : sessions.length === 0 ? (
          <p>{t("Keine aktiven Sitzungen gefunden.")}</p>
        ) : (
          <div className="session-list">
            {sessions.map((session) => (
              <article className="session-row" key={session.id}>
                <div>
                  <strong>{session.id.slice(0, 8)}</strong>
                  <span>
                    {t("Erstellt: ")}
                    {date(session.createdAt, language)}
                  </span>
                  <span>
                    {t("Zuletzt aktiv: ")}
                    {date(session.lastSeenAt, language)}
                  </span>
                  <span>
                    {t("Läuft ab: ")}
                    {date(session.expiresAt, language)}
                  </span>
                </div>
                <button
                  className="danger-button"
                  disabled={busy || !csrfToken}
                  onClick={() => void revoke(session.id)}
                >
                  {t("Widerrufen")}
                </button>
              </article>
            ))}
          </div>
        )}
      </section>
      {canInvite && (
        <section className="section-placeholder account-panel">
          <div className="eyebrow">{t("ADMINISTRATION")}</div>
          <h2>{t("Spieler einladen")}</h2>
          <form className="auth-form" onSubmit={invite}>
            <label htmlFor="invite-admin-email">{t("E-Mail-Adresse")}</label>
            <input
              id="invite-admin-email"
              type="email"
              required
              maxLength={254}
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
            />
            <label htmlFor="invite-admin-role">{t("Rolle")}</label>
            <select
              id="invite-admin-role"
              value={inviteRole}
              onChange={(e) => setInviteRole(e.target.value as typeof inviteRole)}
            >
              <option value="player">{t("Spieler")}</option>
              <option value="moderator">{t("Moderator")}</option>
              <option value="admin">{t("Administrator")}</option>
            </select>
            <button className="primary-button" disabled={busy || !csrfToken}>
              {t("Einladung versenden")}
            </button>
          </form>
        </section>
      )}
      {canInvite && (
        <section className="section-placeholder account-panel">
          <div className="eyebrow">{t("SERVERADMINISTRATION")}</div>
          <h2>{t("Server aktualisieren")}</h2>
          <p>
            {t(
              "Das Update lädt den neuesten Stand des installierten GitHub-Branches. Vor dem Update wird automatisch ein PostgreSQL-Backup erstellt.",
            )}
          </p>
          <div className="section-heading">
            <button
              className="primary-button"
              disabled={updateBusy || !csrfToken}
              onClick={() => void requestServerUpdate()}
            >
              {updateBusy ? t("Wird gestartet …") : t("Update starten")}
            </button>
            <button
              className="secondary-button"
              disabled={updateBusy}
              onClick={() => void refreshUpdateStatus()}
            >
              {t("Status aktualisieren")}
            </button>
          </div>
          {updateState && (
            <p>
              {t("Status")}: {updateState}
            </p>
          )}
          {updateMessage && (
            <p className="implementation-note" role="status">
              {updateMessage}
            </p>
          )}
        </section>
      )}
      {(error || message) && (
        <p className={error ? "form-error" : "form-success"} role="status">
          {error || message}
        </p>
      )}
    </div>
  );
}
