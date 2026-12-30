import { useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { apiRequest } from "../api/http.js";
export function PasswordResetPage() {
  const [params] = useSearchParams();
  const token = params.get("token") ?? "";
  const [password, setPassword] = useState("");
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await apiRequest("/api/auth/password/reset", { method: "POST", body: { token, password } });
      setDone(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Passwort konnte nicht geändert werden.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="section-placeholder auth-panel">
      <div className="eyebrow">KONTO-WIEDERHERSTELLUNG</div>
      <h1>Neues Passwort festlegen</h1>
      {!token ? (
        <p className="form-error" role="alert">
          Der Reset-Link enthält keinen Token oder ist unvollständig.
        </p>
      ) : done ? (
        <p role="status">
          Dein Passwort wurde geändert. Alle bestehenden Sitzungen wurden aus Sicherheitsgründen
          widerrufen.
        </p>
      ) : (
        <form className="auth-form" onSubmit={submit}>
          <label htmlFor="reset-password">Neues Passwort (12–128 Zeichen)</label>
          <input
            id="reset-password"
            type="password"
            minLength={12}
            maxLength={128}
            required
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
            {busy ? "Wird gespeichert …" : "Passwort ändern"}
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
