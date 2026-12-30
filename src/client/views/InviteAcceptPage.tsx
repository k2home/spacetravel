import { useState, type FormEvent } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../auth/AuthProvider.js";
export function InviteAcceptPage() {
  const [params] = useSearchParams();
  const token = params.get("token") ?? "";
  const { account, register } = useAuth();
  const [email, setEmail] = useState("");
  const [playerName, setPlayerName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  if (account) return <Navigate to="/account" replace />;
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await register({
        inviteToken: token,
        email: email.trim(),
        playerName: playerName.trim(),
        password,
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Registrierung fehlgeschlagen.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="section-placeholder auth-panel">
      <div className="eyebrow">KONTO ERSTELLEN</div>
      <h1>Einladung annehmen</h1>
      {!token ? (
        <p className="form-error" role="alert">
          Der Einladungslink enthält keinen Token. Bitte öffne den vollständigen Link aus deiner
          Einladungs-E-Mail.
        </p>
      ) : (
        <form className="auth-form" onSubmit={submit}>
          <label htmlFor="invite-email">E-Mail-Adresse</label>
          <input
            id="invite-email"
            type="email"
            required
            maxLength={254}
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <label htmlFor="invite-name">Spielername</label>
          <input
            id="invite-name"
            required
            minLength={3}
            maxLength={24}
            value={playerName}
            onChange={(e) => setPlayerName(e.target.value)}
          />
          <label htmlFor="invite-password">Passwort (12–128 Zeichen)</label>
          <input
            id="invite-password"
            type="password"
            required
            minLength={12}
            maxLength={128}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <button className="primary-button" disabled={busy}>
            {busy ? "Konto wird erstellt …" : "Konto erstellen"}
          </button>
        </form>
      )}
      <p>
        <Link className="text-link" to="/login">
          Zur Anmeldung
        </Link>
      </p>
    </section>
  );
}
