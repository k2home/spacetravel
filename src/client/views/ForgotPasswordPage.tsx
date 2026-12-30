import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { apiRequest } from "../api/http.js";
import { useTranslation } from "../preferences/PreferencesProvider.js";
export function ForgotPasswordPage() {
  const t = useTranslation();
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await apiRequest("/api/auth/password/forgot", {
        method: "POST",
        body: { email: email.trim() },
      });
      setSent(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("Anfrage fehlgeschlagen."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="section-placeholder auth-panel">
      <div className="eyebrow">{t("KONTO-WIEDERHERSTELLUNG")}</div>
      <h1>{t("Passwort zurücksetzen")}</h1>
      {sent ? (
        <p role="status">
          {t(
            "Falls ein aktives Konto zu dieser Adresse existiert, wurde ein Link zum Zurücksetzen versendet. Prüfe dein Postfach.",
          )}
        </p>
      ) : (
        <>
          <p>{t("Die Antwort verrät aus Sicherheitsgründen nicht, ob ein Konto existiert.")}</p>
          <form className="auth-form" onSubmit={submit}>
            <label htmlFor="forgot-email">{t("E-Mail-Adresse")}</label>
            <input
              id="forgot-email"
              type="email"
              required
              maxLength={254}
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
            <button className="primary-button" disabled={busy}>
              {busy ? t("Wird gesendet …") : t("Reset-Link anfordern")}
            </button>
          </form>
        </>
      )}
      <p>
        <Link className="text-link" to="/login">
          {t("Zur Anmeldung")}
        </Link>
      </p>
    </section>
  );
}
