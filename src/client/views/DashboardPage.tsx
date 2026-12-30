import { Link } from "react-router-dom";
import { useTranslation } from "../preferences/PreferencesProvider.js";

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
];

export function DashboardPage() {
  const t = useTranslation();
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
