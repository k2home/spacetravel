# Tests

| Befehl | Was er prüft |
| --- | --- |
| `npm test` | Regeln, Berechnungen, Datenbank und Schnittstellen. Ohne `DATABASE_URL` entfallen die Datenbanktests. |
| `npm run check` | Format, Lint, Typen, `npm test` und den Produktionsbuild |
| `npm run e2e` | Die gebaute Anwendung in einem echten Browser |
| `npm run load` | Viele simulierte Spieler gleichzeitig gegen die gebaute Anwendung |

Die CI führt bei jedem Pull Request alles davon aus, dazu Installation, Update und das Einspielen eines
Backups auf einem frischen Server (`scripts/test-install.sh`).

## Browsertests

`npm run e2e` braucht einen aktuellen Build (`npm run build`), `DATABASE_URL` mit dem Recht, Datenbanken
anzulegen, und einmalig `npx playwright install chromium`. Die Tests arbeiten ausschließlich in der eigenen
Datenbank `spacetravel_e2e`, die sie bei jedem Lauf neu anlegen, und auf den Ports 3190 und 3191.

Der Ablauf erzählt ein Spiel von Anfang an: Einrichtung des Servers, Einladung per Mail, Registrierung mit und ohne Einladung,
Abbau, Verkauf, Reise mit Neuladen, Chat zwischen zwei Spielern, Rechte, alle Seiten auf einem Telefon,
bewegte Systemansicht, Benachrichtigungen, Installation als App,
Ton und Abmeldung. Texte und Namen mit HTML müssen dabei Text bleiben. Ein Test scheitert auch, wenn ein
Skript abbricht, die Content-Security-Policy etwas blockiert oder der Server einen Fehler meldet. Weil der
echte Client mit dem echten Server spricht, fallen dabei auch unterschiedliche Datenformate auf.

## Testwelten

Browser- und Lasttest nutzen einen festen Startwert, die Galaxie ist also in jedem Lauf dieselbe. Eigene
Szenarien setzen `GALAXY_SEED`. Tests für Regeln übergeben Startwert, Uhr und Zufall direkt.

## Lasttest

`npm run load -- --players 50 --seconds 30` legt die Datenbank `spacetravel_load` neu an, startet den Server
und lässt Spieler Seiten öffnen, tanken, reisen, einkaufen, chatten und in
Crews zu fünft zusammenarbeiten. Ihre Entscheidungen folgen aus einem festen
Startwert. Am Ende stehen Antwortzeiten je Schnittstelle und eine Prüfung der Daten. Ziele und Messwerte
stehen unter [Leistung und Überwachung](performance.md). `--relaxed` lockert die Zeitgrenzen für fremde
Rechner wie in der CI.

## Migrationen

`tests/migrations.test.ts` spielt ältere Stände der Datenbank ein, legt Daten an, aktualisiert sie auf den
neuesten Stand und prüft, dass nichts verloren geht.
