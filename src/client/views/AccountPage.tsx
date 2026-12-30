import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, Navigate } from "react-router-dom";
import { apiRequest } from "../api/http.js";
import { useAuth } from "../auth/AuthProvider.js";

type Session = { id: string; createdAt: string; lastSeenAt: string; expiresAt: string };
function date(value: string) {
  return new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeStyle: "short" }).format(
    new Date(value),
  );
}
export function AccountPage() {
  const { account, status, csrfToken, signOut, refreshAccount } = useAuth();
  const [sessions, setSessions] = useState<Session[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<"player" | "moderator" | "admin">("player");
  const [busy, setBusy] = useState(false);
  const loadSessions = useCallback(async () => {
    setLoading(true);
    try {
      const result = await apiRequest<{ sessions: Session[] }>("/api/account/sessions");
      setSessions(result.sessions);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Sitzungen konnten nicht geladen werden.");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);
  async function revoke(sessionId: string) {
    if (!csrfToken) {
      setError("Bitte erneut anmelden, um Sitzungen zu widerrufen.");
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
      setMessage("Sitzung widerrufen.");
      await loadSessions();
      await refreshAccount();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Sitzung konnte nicht widerrufen werden.");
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
      setMessage("Einladung wurde zur Zustellung übergeben.");
      setInviteEmail("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Einladung konnte nicht erstellt werden.");
    } finally {
      setBusy(false);
    }
  }
  async function logout() {
    setBusy(true);
    setError("");
    try {
      await signOut();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Abmeldung fehlgeschlagen.");
    } finally {
      setBusy(false);
    }
  }
  if (!account)
    return (
      <section className="section-placeholder">
        <h1>Sitzung nicht verfügbar</h1>
        <p>Bitte melde dich erneut an.</p>
        <Link className="text-link" to="/login">
          Zur Anmeldung
        </Link>
      </section>
    );
  const canInvite = account.roles.includes("admin");
  return (
    <div className="page-stack">
      <section className="section-placeholder account-panel">
        <div className="eyebrow">PERSÖNLICHES KONTO</div>
        <h1>{account.playerName}</h1>
        <dl className="account-facts">
          <div>
            <dt>Kontostatus</dt>
            <dd>{account.status}</dd>
          </div>
          <div>
            <dt>Rollen</dt>
            <dd>{account.roles.join(", ")}</dd>
          </div>
          <div>
            <dt>Zwei-Faktor-Authentifizierung</dt>
            <dd>{account.twoFactorEnabled ? "Aktiviert" : "Nicht aktiviert"}</dd>
          </div>
        </dl>
        {!csrfToken && (
          <p className="implementation-note">
            Deine Sitzung wurde über das sichere HttpOnly-Cookie wiederhergestellt. Der CSRF-Token
            wird bewusst nicht dauerhaft gespeichert. Für schreibende Kontoaktionen musst du dich
            erneut anmelden.
          </p>
        )}
        <button
          className="secondary-button"
          disabled={busy || !csrfToken}
          onClick={() => void logout()}
        >
          Abmelden
        </button>
      </section>
      <section className="section-placeholder account-panel">
        <div className="section-heading">
          <div>
            <div className="eyebrow">SICHERHEIT</div>
            <h2>Aktive Sitzungen</h2>
          </div>
          <button
            className="secondary-button"
            onClick={() => void loadSessions()}
            disabled={loading}
          >
            Aktualisieren
          </button>
        </div>
        {loading ? (
          <p aria-live="polite">Sitzungen werden geladen …</p>
        ) : sessions.length === 0 ? (
          <p>Keine aktiven Sitzungen gefunden.</p>
        ) : (
          <div className="session-list">
            {sessions.map((session) => (
              <article className="session-row" key={session.id}>
                <div>
                  <strong>{session.id.slice(0, 8)}</strong>
                  <span>Erstellt: {date(session.createdAt)}</span>
                  <span>Zuletzt aktiv: {date(session.lastSeenAt)}</span>
                  <span>Läuft ab: {date(session.expiresAt)}</span>
                </div>
                <button
                  className="danger-button"
                  disabled={busy || !csrfToken}
                  onClick={() => void revoke(session.id)}
                >
                  Widerrufen
                </button>
              </article>
            ))}
          </div>
        )}
      </section>
      {canInvite && (
        <section className="section-placeholder account-panel">
          <div className="eyebrow">ADMINISTRATION</div>
          <h2>Spieler einladen</h2>
          <form className="auth-form" onSubmit={invite}>
            <label htmlFor="invite-admin-email">E-Mail-Adresse</label>
            <input
              id="invite-admin-email"
              type="email"
              required
              maxLength={254}
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
            />
            <label htmlFor="invite-admin-role">Rolle</label>
            <select
              id="invite-admin-role"
              value={inviteRole}
              onChange={(e) => setInviteRole(e.target.value as typeof inviteRole)}
            >
              <option value="player">Spieler</option>
              <option value="moderator">Moderator</option>
              <option value="admin">Administrator</option>
            </select>
            <button className="primary-button" disabled={busy || !csrfToken}>
              Einladung versenden
            </button>
          </form>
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
