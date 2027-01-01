import { useState, type FormEvent } from "react";
import { useAuth } from "../auth/AuthProvider.js";
import { useTranslation } from "../preferences/PreferencesProvider.js";

/** Creates an account and signs in at once, with or without an invitation. */
export function RegisterForm({ inviteToken }: { inviteToken?: string }) {
  const t = useTranslation();
  const { register } = useAuth();
  const [email, setEmail] = useState("");
  const [playerName, setPlayerName] = useState("");
  const [password, setPassword] = useState("");
  const [repeated, setRepeated] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (password !== repeated) {
      setError(t("Die beiden Passwörter stimmen nicht überein."));
      return;
    }
    setBusy(true);
    setError("");
    try {
      await register({
        ...(inviteToken === undefined ? {} : { inviteToken }),
        email: email.trim(),
        playerName: playerName.trim(),
        password,
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("Registrierung fehlgeschlagen."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="auth-form" onSubmit={submit}>
      <label htmlFor="register-email">{t("E-Mail-Adresse")}</label>
      <input
        id="register-email"
        type="email"
        required
        maxLength={254}
        autoComplete="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />
      <label htmlFor="register-name">{t("Spielername")}</label>
      <input
        id="register-name"
        required
        minLength={3}
        maxLength={24}
        value={playerName}
        onChange={(e) => setPlayerName(e.target.value)}
      />
      <label htmlFor="register-password">{t("Passwort (12–128 Zeichen)")}</label>
      <input
        id="register-password"
        type="password"
        required
        minLength={12}
        maxLength={128}
        autoComplete="new-password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      <label htmlFor="register-repeat">{t("Passwort wiederholen")}</label>
      <input
        id="register-repeat"
        type="password"
        required
        maxLength={128}
        autoComplete="new-password"
        value={repeated}
        onChange={(e) => setRepeated(e.target.value)}
      />
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <button className="primary-button" disabled={busy}>
        {busy ? t("Konto wird erstellt …") : t("Konto erstellen")}
      </button>
    </form>
  );
}
