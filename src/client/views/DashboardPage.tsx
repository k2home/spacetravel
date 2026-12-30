import { useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "../preferences/PreferencesProvider.js";
import { NotificationFeed } from "../components/NotificationFeed.js";

const shortcuts = [
  {
    to: "/galaxy",
    number: "01",
    title: "Galaxie erkunden",
    description: "Sternensysteme und Reiseziele entdecken.",
  },
  {
    to: "/ships",
    number: "02",
    title: "Schiffe verwalten",
    description: "Flotte, Ausrüstung und Betriebszustand überblicken.",
  },
  {
    to: "/inventory",
    number: "03",
    title: "Fracht organisieren",
    description: "Inventar und verfügbare Lager verwalten.",
  },
  {
    to: "/market",
    number: "04",
    title: "Märkte aufrufen",
    description: "Regionale Handelsmöglichkeiten untersuchen.",
  },
  {
    to: "/logbook",
    number: "05",
    title: "Logbuch",
    description: "Gescannte Systeme ansehen und Daten verkaufen.",
  },
];

export function DashboardPage() {
  const t = useTranslation();
  const [tutorialDismissed, setTutorialDismissed] = useState(() => {
    try {
      return window.localStorage.getItem("spacetravel.tutorial.dismissed.v1") === "true";
    } catch {
      return false;
    }
  });
  function dismissTutorial() {
    try {
      window.localStorage.setItem("spacetravel.tutorial.dismissed.v1", "true");
    } catch {
      /* Dismissal is local and optional. */
    }
    setTutorialDismissed(true);
  }
  return (
    <div className="page-stack">
      <section className="welcome-panel">
        <div className="eyebrow">{t("WILLKOMMEN AN BORD")}</div>
        <h1>{t("Dein Platz im Universum.")}</h1>
        <p>
          {t(
            "Von hier aus erreichst du die zentralen Bereiche deiner Reise. Spielstände und Aktionen werden erst nach Anbindung der autoritativen Server-APIs angezeigt.",
          )}
        </p>
        <Link className="primary-link" to="/galaxy">
          {t("Zur Sternenkarte")} <span aria-hidden="true">→</span>
        </Link>
        <div className="orbit-decoration" aria-hidden="true">
          <span className="orbit orbit-one" />
          <span className="orbit orbit-two" />
          <span className="orbit-core">✦</span>
        </div>
      </section>

      <section className="tutorial-prompt" aria-labelledby="tutorial-prompt-title">
        <div>
          <div className="eyebrow">{t("ERSTE SCHRITTE")}</div>
          <h2 id="tutorial-prompt-title">
            {t(tutorialDismissed ? "Einführung erneut öffnen" : "Deine Einführung")}
          </h2>
          <p>
            {t(
              "Lerne die wichtigsten Spielbereiche kennen. Die Einführung ist freiwillig und jederzeit überspringbar.",
            )}
          </p>
        </div>
        <div className="tutorial-prompt-actions">
          <Link className="primary-link" to="/tutorial">
            {t(tutorialDismissed ? "Einführung öffnen" : "Einführung starten")}
          </Link>
          {!tutorialDismissed && (
            <button type="button" className="secondary-button" onClick={dismissTutorial}>
              {t("Überspringen")}
            </button>
          )}
        </div>
      </section>
      <section className="dashboard-resources" aria-label={t("Weitere Hilfen")}>
        <Link to="/codex">{t("Nachschlagewerk öffnen")} ↗</Link>
        <Link to="/tasks">{t("Persönliche Aufgabenliste")} ↗</Link>
        <Link to="/events">{t("Ereignisübersicht")} ↗</Link>
      </section>

      <NotificationFeed limit={5} compact />

      <section aria-labelledby="shortcuts-heading" className="section-block">
        <div className="section-heading">
          <div>
            <div className="eyebrow">{t("SCHNELLZUGRIFF")}</div>
            <h2 id="shortcuts-heading">{t("Kommandobereiche")}</h2>
          </div>
          <span className="section-note">{t("Client-Grundstruktur")}</span>
        </div>
        <div className="shortcut-grid">
          {shortcuts.map((shortcut) => (
            <Link className="shortcut-card" key={shortcut.to} to={shortcut.to}>
              <span className="shortcut-number">{shortcut.number}</span>
              <strong>{t(shortcut.title)}</strong>
              <span>{t(shortcut.description)}</span>
              <span className="shortcut-arrow" aria-hidden="true">
                ↗
              </span>
            </Link>
          ))}
        </div>
      </section>

      <section className="notice-panel" aria-live="polite">
        <span className="notice-symbol" aria-hidden="true">
          i
        </span>
        <p>
          {t(
            "Die Oberfläche ist vorbereitet. Verbindliche Spielinformationen, Ressourcen und Aktionen werden ausschließlich vom Server geliefert und bestätigt.",
          )}
        </p>
      </section>
    </div>
  );
}
