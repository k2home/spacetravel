import { useState, type FormEvent } from "react";
import { Link, Navigate } from "react-router-dom";
import { ApiError } from "../api/http.js";
import { useAuth } from "../auth/AuthProvider.js";

export function LoginPage() {
  const { account, status, signIn } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  if (account && status === "authenticated") return <Navigate to="/account" replace />;
  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      await signIn(email.trim(), password, totpCode.trim() || undefined);
    } catch (cause) {
      setError(
        cause instanceof ApiError && cause.code === "INVALID_CREDENTIALS"
          ? "E-Mail-Adresse, Passwort oder Bestätigungscode sind nicht korrekt."
          : cause instanceof Error
            ? cause.message
            : "Anmeldung fehlgeschlagen.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="section-placeholder auth-panel">
      <div className="eyebrow">SICHERER ZUGANG</div>
      <h1>Anmeldung</h1>
      <p>Melde dich mit deinem SpaceTravel-Konto an.</p>
      <form className="auth-form" onSubmit={submit}>
        <label htmlFor="login-email">E-Mail-Adresse</label>
        <input
          id="login-email"
          type="email"
          autoComplete="username"
          required
          maxLength={254}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <label htmlFor="login-password">Passwort</label>
        <input
          id="login-password"
          type="password"
          autoComplete="current-password"
          required
          maxLength={128}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <label htmlFor="login-totp">Authenticator-Code (falls aktiviert)</label>
        <input
          id="login-totp"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={32}
          value={totpCode}
          onChange={(e) => setTotpCode(e.target.value)}
        />
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button className="primary-button" disabled={busy}>
          {busy ? "Anmeldung läuft …" : "Anmelden"}
        </button>
      </form>
      <p>
        <Link className="text-link" to="/password/forgot">
          Passwort vergessen?
        </Link>
      </p>
      <p>
        <Link className="text-link" to="/">
          Zur Übersicht
        </Link>
      </p>
    </section>
  );
}
