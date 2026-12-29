# ADR-0006: PostgreSQL-Persistenz und Drizzle

- Status: Angenommen
- Datum: 2026-12-29

## Kontext

Phase 2 stellt Modulgrenzen, Serverzeit, Idempotenz- und Audit-Verträge bereit, besitzt aber
noch keine dauerhafte Datenhaltung. Spielzustände müssen Neustarts überstehen und kritische
Änderungen müssen über mehrere Serverprozesse konsistent bleiben.

## Entscheidung

- PostgreSQL ist die maßgebliche Datenbank; Drizzle ORM (stabile 0.45-Linie) beschreibt und
  typisiert das Schema und führt versionierte SQL-Migrationen aus.
- Postgres.js ist der Treiber. Verbindungen werden über DATABASE_URL konfiguriert und gepoolt.
  Zugangsdaten werden niemals protokolliert.
- Domänenzustände werden hinter Repository-Schnittstellen gekapselt. Spielerzustände verwenden
  optimistische Versionsnummern; Weltsektoren und Besitzzuordnungen besitzen eindeutige Constraints.
- Weltseeds und Generatorversionen werden mit jedem Sektor gespeichert. Welt- und
  Aggregatereignisse besitzen persistente Idempotenzschlüssel.
- Kritische Idempotenz-Claims und Ergebnisse liegen mit Lease-Token und Transaktion in PostgreSQL.
  Audit-Ereignisse werden append-only eingefügt.
- Alle Änderungen eines fachlichen Commands müssen in einer einzelnen Drizzle-Transaktion laufen.
- Maßgebliche Zeitstempel sind timestamptz und repräsentieren UTC-Zeitpunkte.

## Konsequenzen

Die Persistenzgrundlage übersteht Neustarts und ist mehrprozessfähig. Fachliche Domänentabellen
für Handel, Inventar, Crafting und Accounts folgen mit den jeweiligen Phasen. Backups und
Wiederherstellungen müssen vor Produktion regelmäßig geprüft werden. Account- und
Kommunikationsaufbewahrung benötigt eine separate fachliche und rechtliche Fristentscheidung;
es werden keine unbegründeten Fristen im Code fest verdrahtet.
