import { Link } from "react-router-dom";

export function LoginPage() {
  return (
    <section className="section-placeholder">
      <div className="eyebrow">ZUGANG</div>
      <h1>Anmeldung</h1>
      <p>
        Die Anmeldeoberfläche wird an den bestehenden serverseitigen Sitzungs- und CSRF-Mechanismus
        angebunden.
      </p>
      <div className="implementation-note">
        Bis zur Implementierung des Authentifizierungsflows werden hier keine Zugangsdaten
        entgegengenommen.
      </div>
      <Link className="text-link" to="/">
        Zurück zur Übersicht
      </Link>
    </section>
  );
}
