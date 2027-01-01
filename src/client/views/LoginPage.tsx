import { useState, type FormEvent } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
import { ApiError } from "../api/http.js";
import { useAuth } from "../auth/AuthProvider.js";
import { useTranslation } from "../preferences/PreferencesProvider.js";
import { getSafeReturnTo } from "../auth/returnTo.js";

export function LoginPage() {
  const { account, status, signIn } = useAuth();
  const location = useLocation();
  const returnTo = getSafeReturnTo(location.state);
  const t = useTranslation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  if (account && status === "authenticated") {
    return <Navigate to={returnTo ?? "/account"} replace />;
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      await signIn(email.trim(), password, totpCode.trim() || undefined);
    } catch (cause) {
      setError(
        cause instanceof ApiError && cause.code === "INVALID_CREDENTIALS"
          ? t("E-Mail-Adresse, Passwort oder Bestätigungscode sind nicht korrekt.")
          : cause instanceof Error
            ? cause.message
            : t("Anmeldung fehlgeschlagen."),
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="section-placeholder auth-panel">
      <div className="eyebrow">{t("SICHERER ZUGANG")}</div>
      <h1>{t("Anmeldung")}</h1>
      <p>{t("Melde dich mit deinem SpaceTravel-Konto an.")}</p>
      <form className="auth-form" onSubmit={submit}>
        <label htmlFor="login-email">{t("E-Mail-Adresse")}</label>
        <input
          id="login-email"
          type="email"
          autoComplete="username"
          required
          maxLength={254}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <label htmlFor="login-password">{t("Passwort")}</label>
        <input
          id="login-password"
          type="password"
          autoComplete="current-password"
          required
          maxLength={128}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <label htmlFor="login-totp">{t("Authenticator-Code (falls aktiviert)")}</label>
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
          {busy ? t("Anmeldung läuft …") : t("Anmelden")}
        </button>
      </form>
      <p>
        {t("Noch kein Konto?")}{" "}
        <Link className="text-link" to="/register">
          {t("Jetzt registrieren")}
        </Link>
      </p>
      <p>
        <Link className="text-link" to="/password/forgot">
          {t("Passwort vergessen?")}
        </Link>
      </p>
      <p>
        <Link className="text-link" to="/">
          {t("Zur Übersicht")}
        </Link>
      </p>
    </section>
  );
}
