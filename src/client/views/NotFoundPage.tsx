import { Link } from "react-router-dom";
import { useTranslation } from "../preferences/PreferencesProvider.js";
export function NotFoundPage() {
  const t = useTranslation();
  return (
    <section className="section-placeholder">
      <div className="eyebrow">{t("NAVIGATION")}</div>
      <h1>{t("Ansicht nicht gefunden")}</h1>
      <p>{t("Dieser Bereich ist nicht vorhanden oder wurde verschoben.")}</p>
      <Link className="text-link" to="/">
        {t("Zur Übersicht")}
      </Link>
    </section>
  );
}
