import { Link } from "react-router-dom";

export function NotFoundPage() {
  return (
    <section className="section-placeholder">
      <div className="eyebrow">NAVIGATION</div>
      <h1>Ansicht nicht gefunden</h1>
      <p>Dieser Bereich ist nicht vorhanden oder wurde verschoben.</p>
      <Link className="text-link" to="/">
        Zur Übersicht
      </Link>
    </section>
  );
}
