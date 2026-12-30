import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { apiRequest } from "../api/http.js";
export function ForgotPasswordPage() {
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
      setError(cause instanceof Error ? cause.message : "Anfrage fehlgeschlagen.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="section-placeholder auth-panel">
      <div className="eyebrow">KONTO-WIEDERHERSTELLUNG</div>
      <h1>Passwort zurücksetzen</h1>
      {sent ? (
        <p role="status">
          Falls ein aktives Konto zu dieser Adresse existiert, wurde ein Link zum Zurücksetzen
          versendet. Prüfe dein Postfach.
        </p>
      ) : (
        <>
          <p>Die Antwort verrät aus Sicherheitsgründen nicht, ob ein Konto existiert.</p>
          <form className="auth-form" onSubmit={submit}>
            <label htmlFor="forgot-email">E-Mail-Adresse</label>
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
              {busy ? "Wird gesendet …" : "Reset-Link anfordern"}
            </button>
          </form>
        </>
      )}
      <p>
        <Link className="text-link" to="/login">
          Zur Anmeldung
        </Link>
      </p>
    </section>
  );
}
