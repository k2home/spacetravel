# ADR-0003: Minimale Backend-Laufzeit

- Status: Angenommen
- Datum: 2026-12-29

## Kontext

Phase 2 benötigt einen ausführbaren HTTP-Server, kontrollierten Lebenszyklus, Healthchecks, Modulregistrierung und eine Grundlage für Hintergrundjobs. Die Roadmap lässt das Backend-Framework bewusst offen. Der aktuelle Umfang enthält noch keine fachlichen HTTP-Endpunkte und soll keine unnötige Laufzeitabhängigkeit erzwingen.

## Entscheidung

- Zunächst wird der stabile HTTP-Server aus Node.js (node:http) statt eines zusätzlichen Webframeworks verwendet.
- Die Anwendung startet als modularer Monolith mit expliziter Modulregistrierung und Service-Kontext.
- Konfiguration wird zentral aus Umgebungsvariablen geladen und beim Start validiert.
- /health und /ready sind getrennte Endpunkte.
- Hintergrundjobs erhalten begrenzte Parallelität, Abbruchsignal und begrenzte Wiederholungen.
- Fehler werden als einheitliches JSON-Format ausgegeben; interne Fehlerdetails gelangen nicht in HTTP-Antworten.
- Externe Logging-, Validierungs- und Scheduler-Bibliotheken werden erst bei konkretem Bedarf ergänzt.

## Konsequenzen

Keine zusätzliche Produktionsabhängigkeit für den Serverstart. HTTP-Routing bleibt bewusst klein; bei komplexeren API-Anforderungen wird die Framework-Auswahl erneut bewertet. Authentifizierung, Persistenz und Domänenmodule bleiben späteren Phasen vorbehalten.
