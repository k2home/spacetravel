# Mitwirken

## Voraussetzungen

- Node.js 22 oder neuer
- npm 10 oder neuer
- PostgreSQL 17 oder kompatibel für lokale Persistenztests

## Lokaler Ablauf

```bash
npm ci
cp .env.example .env
npm run db:migrate
npm run check
```

Der Server wird mit npm run dev gestartet. Wenn DATABASE_URL gesetzt ist, prüft der
Server beim Start die PostgreSQL-Verbindung und registriert den Persistenzdienst.
Migrationen werden bewusst separat ausgeführt. npm run db:diagnose führt read-only
Integritätsprüfungen aus.

npm run check muss vor einem Pull Request erfolgreich sein. Neue Logik benötigt passende
automatisierte Tests. Tests dürfen keine Secrets oder Produktionsdaten enthalten.
PostgreSQL-Integrationstests werden übersprungen, wenn DATABASE_URL nicht gesetzt ist;
die CI stellt dafür einen isolierten PostgreSQL-Dienst bereit. Änderungen an der Oberfläche oder an
zentralen Abläufen zusätzlich mit npm run e2e prüfen, siehe [Tests](docs/testing.md).

## Branches und Commits

- Änderungen erfolgen auf einem kurzlebigen Branch, nicht direkt auf main.
- Branch-Namen beschreiben Bereich und Zweck, z. B. phase-3/persistence-foundation.
- Commits verwenden kurze, imperative Nachrichten.
- Ein Arbeitspaket wird erst nach erfolgreicher Prüfung und Review als umgesetzt markiert.

## Pull Requests

Jeder Pull Request beschreibt Zweck, Umfang, relevante Roadmap-Punkte, Testnachweise und bekannte
Einschränkungen. Änderungen an Anforderungen oder Architekturentscheidungen müssen in Roadmap
und/oder ADR nachvollziehbar sein.
