import { Link, Navigate } from "react-router-dom";
import { useApiResource } from "../api/useApiResource.js";
import { useAuth } from "../auth/AuthProvider.js";
import { useTranslation } from "../preferences/PreferencesProvider.js";
import { RegisterForm } from "./RegisterForm.js";

export function RegisterPage() {
  const t = useTranslation();
  const { account } = useAuth();
  const { data } = useApiResource<{ open: boolean }>("/api/auth/registration");
  if (account) return <Navigate to="/" replace />;
  return (
    <section className="section-placeholder auth-panel">
      <div className="eyebrow">{t("KONTO ERSTELLEN")}</div>
      <h1>{t("Registrierung")}</h1>
      {data?.open === false ? (
        <p role="alert">
          {t(
            "Die Registrierung ist zurzeit geschlossen. Mit einer Einladung kannst du mitspielen.",
          )}
        </p>
      ) : (
        <>
          <p>
            {t(
              "Du kannst sofort losspielen, eine Bestätigung per E-Mail ist nicht nötig. Mit der E-Mail-Adresse meldest du dich an, andere Spieler sehen nur deinen Spielernamen.",
            )}
          </p>
          <RegisterForm />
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
