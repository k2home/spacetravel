import { useState } from "react";
import { Link } from "react-router-dom";
import { apiRequest } from "../api/http.js";
import { useAuth } from "../auth/AuthProvider.js";
import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";
import { formatMoney } from "./marketModel.js";
import { guideLink, type GuideStep, type Overview } from "./overviewModel.js";
import "./overview.css";

export function useGuideTexts(): Record<GuideStep, { title: string; hint: string }> {
  const t = useTranslation();
  return {
    mine: {
      title: t("Baue Rohstoffe ab"),
      hint: t(
        "Baue auf der Schiffsseite unter „Ausrüstung“ kostenlos einen Bergbaulaser oder Gassammler ein und starte unter „Abbau“ ein Vorkommen. Gibt es im System keines, fliege zuerst weiter.",
      ),
    },
    sell: {
      title: t("Verkaufe Waren an eine Station"),
      hint: t("Beende den Abbau und verkaufe die Ladung unter „Handel“ an die Station im System."),
    },
    module: {
      title: t("Kaufe ein Modul und baue es ein"),
      hint: t(
        "Kaufe an einer Station unter „Ausrüstung“ zum Beispiel einen Ionenantrieb. Er macht dein Schiff schneller und sparsamer.",
      ),
    },
    travel: {
      title: t("Fliege in ein anderes System"),
      hint: t(
        "Wähle auf der Sternenkarte ein Nachbarsystem und starte die Reise. Sie läuft weiter, auch wenn du das Spiel schließt.",
      ),
    },
    scan: {
      title: t("Scanne ein System"),
      hint: t(
        "Öffne die Systemansicht dort, wo dein Schiff steht, und starte einen Scan. Die Daten kannst du im Logbuch verkaufen.",
      ),
    },
  };
}

/** The introduction. The server recognises each step by what the player really did. */
export function GuidePanel({
  overview,
  onChanged,
}: {
  overview: Overview;
  onChanged: () => Promise<void>;
}) {
  const t = useTranslation();
  const { language } = usePreferences();
  const { csrfToken } = useAuth();
  const texts = useGuideTexts();
  const [claiming, setClaiming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const done = overview.guide.filter((entry) => entry.done).length;
  const current = overview.guide.find((entry) => !entry.done)?.step;
  const { name, fractionDigits } = overview.currency;

  async function claim(step: GuideStep) {
    if (!csrfToken || claiming) return;
    setClaiming(true);
    setError(null);
    try {
      await apiRequest("/api/guide/claim", { method: "POST", csrfToken, body: { step } });
      await onChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("Anfrage fehlgeschlagen."));
    } finally {
      setClaiming(false);
    }
  }

  return (
    <div className="guide-panel">
      <div className="guide-progress">
        <span>
          {done} / {overview.guide.length} {t("Schritte erledigt")}
        </span>
        <progress
          max={overview.guide.length}
          value={done}
          aria-label={t("Fortschritt der Einführung")}
        />
      </div>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
      <ol className="guide-steps">
        {overview.guide.map((entry, index) => {
          const text = texts[entry.step];
          const reward = `${formatMoney(entry.rewardMinorUnits, fractionDigits, language)} ${name}`;
          return (
            <li
              key={entry.step}
              className={`guide-step${entry.done ? " done" : ""}${entry.step === current ? " current" : ""}`}
            >
              <span className="guide-number" aria-hidden="true">
                {entry.done ? "✓" : index + 1}
              </span>
              <div>
                <strong>{text.title}</strong>
                {entry.done ? null : <p>{text.hint}</p>}
                <small>
                  {t("Belohnung")}: {reward}
                  {entry.claimed ? ` · ${t("erhalten")}` : ""}
                </small>
              </div>
              {entry.claimed ? null : entry.done ? (
                <button
                  type="button"
                  className="primary-button"
                  disabled={!csrfToken || claiming}
                  onClick={() => void claim(entry.step)}
                >
                  {t("Belohnung abholen")}
                </button>
              ) : (
                <Link className="secondary-button" to={guideLink(entry.step, overview)}>
                  {t("Hier geht es los")}
                </Link>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
