import { Link, Navigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../auth/AuthProvider.js";
import { useTranslation } from "../preferences/PreferencesProvider.js";
import { RegisterForm } from "./RegisterForm.js";

export function InviteAcceptPage() {
  const t = useTranslation();
  const [params] = useSearchParams();
  const token = params.get("token") ?? "";
  const { account } = useAuth();
  if (account) return <Navigate to="/account" replace />;
  return (
    <section className="section-placeholder auth-panel">
      <div className="eyebrow">{t("KONTO ERSTELLEN")}</div>
      <h1>{t("Einladung annehmen")}</h1>
      {!token ? (
        <p className="form-error" role="alert">
          {t(
            "Der Einladungslink enthält keinen Token. Bitte öffne den vollständigen Link aus deiner Einladungs-E-Mail.",
          )}
        </p>
      ) : (
        <RegisterForm inviteToken={token} />
      )}
      <p>
        <Link className="text-link" to="/login">
          {t("Zur Anmeldung")}
        </Link>
      </p>
    </section>
  );
}
