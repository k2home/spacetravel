import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { guideTopics } from "../content/guide.js";
import { useTranslation } from "../preferences/PreferencesProvider.js";
const tutorialKey = "spacetravel.tutorial.dismissed.v1";
export function TutorialPage() {
  const [step, setStep] = useState(0);
  const navigate = useNavigate();
  const t = useTranslation();
  const topic = guideTopics[step]!;
  function finish() {
    try {
      window.localStorage.setItem(tutorialKey, "true");
    } catch {
      /* Tutorial remains dismissible for this visit. */
    }
    navigate("/");
  }
  return (
    <section className="section-placeholder tutorial-panel">
      <div className="eyebrow">{t("EINFÜHRUNG")}</div>
      <div className="tutorial-progress">
        {t("Schritt")} {step + 1} / {guideTopics.length}
      </div>
      <h1>{t(topic.title)}</h1>
      <p>{t(topic.summary)}</p>
      <ul className="tutorial-details">
        {topic.details.map((detail) => (
          <li key={detail}>{t(detail)}</li>
        ))}
      </ul>
      <p className="settings-note">
        {t(
          "Die Einführung ist optional und kann jederzeit übersprungen werden. Sie verändert keinen Spielinhalt und keinen Spielfortschritt.",
        )}
      </p>
      <div className="tutorial-actions">
        <button type="button" className="secondary-button" onClick={finish}>
          {t("Einführung überspringen")}
        </button>
        <div className="tutorial-step-actions">
          <button
            type="button"
            className="secondary-button"
            disabled={step === 0}
            onClick={() => setStep((value) => Math.max(0, value - 1))}
          >
            {t("Zurück")}
          </button>
          {step < guideTopics.length - 1 ? (
            <button
              type="button"
              className="primary-button"
              onClick={() => setStep((value) => Math.min(guideTopics.length - 1, value + 1))}
            >
              {t("Weiter")}
            </button>
          ) : (
            <button type="button" className="primary-button" onClick={finish}>
              {t("Einführung abschließen")}
            </button>
          )}
        </div>
      </div>
      <p>
        <Link className="text-link" to="/codex">
          {t("Alle Themen im Nachschlagewerk öffnen")}
        </Link>
      </p>
    </section>
  );
}
