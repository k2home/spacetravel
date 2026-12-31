import { Link } from "react-router-dom";
import { useLiveReload } from "../api/live.js";
import { useApiResource } from "../api/useApiResource.js";
import { useTranslation } from "../preferences/PreferencesProvider.js";
import { GuidePanel } from "./GuidePanel.js";
import type { Overview } from "./overviewModel.js";

export function TutorialPage() {
  const t = useTranslation();
  const { data, error, reload } = useApiResource<Overview>("/api/overview");
  useLiveReload(["events"], reload, 30_000);
  return (
    <section className="section-placeholder tutorial-panel">
      <div className="eyebrow">{t("EINFÜHRUNG")}</div>
      <h1>{t("Erste Schritte")}</h1>
      <p>
        {t(
          "Fünf Schritte zeigen dir die Grundlagen. Das Spiel erkennt selbst, was du erledigt hast, und jeder Schritt bringt eine Belohnung. Die Reihenfolge ist frei.",
        )}
      </p>
      {data ? <GuidePanel overview={data} onChanged={reload} /> : null}
      {error ? (
        <p className="form-error" role="alert">
          {error.message}
        </p>
      ) : null}
      <p>
        <Link className="text-link" to="/codex">
          {t("Alle Themen im Nachschlagewerk öffnen")}
        </Link>
      </p>
    </section>
  );
}
