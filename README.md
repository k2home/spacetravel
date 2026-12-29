# SpaceTravel

SpaceTravel ist ein browserbasiertes Multiplayer-Sandbox-Spiel im Science-Fiction-Setting.

## Projektübersicht

- [**Implementation Dashboard öffnen**](https://k2home.github.io/spacetravel/implementation-dashboard.html) – Phasen, Arbeitspakete und Umsetzungsfortschritt verfolgen.
- [Roadmap](roadmap.md) – verbindliche Produkt- und Technikentscheidungen sowie fachliche Anforderungen.
- [Browser-Client](docs/client-architecture.md) – Clientstruktur, Routing, lokale Entwicklung und Build.
- [Backend-Laufzeit](docs/backend-runtime.md) – Serverstart, Endpunkte, Middleware und Produktionsgrenzen.
- [Persistenz und Datenbetrieb](docs/persistence.md) – PostgreSQL, Migrationen, Transaktionen, Backups und Diagnose.
- [Benutzerkonten und Sitzungen](docs/accounts-and-sessions.md) – Einladungen, Anmeldung, Rollen, 2FA, Passwort-Reset und Sitzungsbetrieb.
- [Architekturentscheidungen](docs/architecture/adr/) – dokumentierte technische Entscheidungen.
- [Dashboard-Quelltext](docs/implementation-dashboard.html)

> **Statuspflege:** Die Roadmap ist die fachliche Quelle der Wahrheit. Jede abgeschlossene Umsetzung wird in derselben Änderung sowohl in `roadmap.md` als auch im Dashboard-Quelltext dokumentiert. Browserseitige Filter und lokale Ansichten werden nicht nach GitHub synchronisiert.

## Entwicklungsprinzip

Die Umsetzung erfolgt in kleinen, überprüfbaren Arbeitspaketen. Ein Arbeitspaket gilt erst nach Implementierung, automatisierten Tests, Review und Dokumentation als abgeschlossen.

## Entwicklung

Voraussetzungen, lokale Befehle und Pull-Request-Regeln stehen in [CONTRIBUTING.md](CONTRIBUTING.md). Die Repository-Struktur ist unter [docs/architecture/repository-structure.md](docs/architecture/repository-structure.md) dokumentiert. Der gemeinsame Qualitätslauf ist `npm run check`.
