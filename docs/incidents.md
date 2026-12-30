# Gemeinsame Ereignisse

Ereignisse entstehen ohne Zutun der Spieler, wirken automatisch auf die Welt und brauchen keine Anmeldung.
Sie stehen in der Ereignisübersicht und sind auf der Sternkarte rot umrandet.

| Art | Entsteht durch | Beitrag | Wirkung |
| --- | --- | --- | --- |
| Fraktionskrieg | Schlechte Beziehungen | Metallplatten an eine Seite liefern | Gebiet kann den Besitzer wechseln, offenes Ende |
| Piratenüberfälle | Erstarkte Piraten | Kämpfe im Sektor gewinnen | Angriffe sind 1,5-mal so wahrscheinlich, höchstens vier Tage |
| Hilfsaktion | Krise der [regionalen Wirtschaft](regional-economy.md) | Fehlende Ware liefern | Die Krise endet vorzeitig |
| Anomalie | Zufall | Vor Ort untersuchen, alle acht Stunden | Bonus, verschwindet nach drei Tagen |

Im Kriegsgebiet sind Angriffe 1,25-mal so wahrscheinlich. NPC-Flotten kämpfen und jagen Piraten auch ohne Spieler.

## Belohnung

Lieferungen werden sofort mit dem 1,2-fachen Grundpreis bezahlt und verbessern den Ruf. Wird das Ziel
erreicht, erhält jeder Beteiligte seinen Anteil am gemeinsamen Bonus, auch offline. Der Anteil richtet sich
nach dem Beitrag gemessen am Ziel. Im Krieg zählt nur die siegreiche Seite. Zu viel gelieferte Ware bleibt an
Bord. Eine Benachrichtigung meldet das Ergebnis; eine Chronik gibt es nicht.

## Technik

- `src/server/factions/politics.ts` enthält die Simulation, `incidents.ts` speichert sie und verbucht Beiträge.
- Der Job läuft jede Minute und rechnet volle Stunden nach. Eine Zeilensperre auf `politics_clock` verhindert
  doppelte Schritte bei mehreren Prozessen.
- Eine sofort wiederholte Lieferung zählt nur einmal, jeder Bonus wird genau einmal gebucht.

| Methode und Pfad | Zweck |
| --- | --- |
| `GET /api/incidents` | Laufende Ereignisse, die nächsten zuerst |
| `POST /api/incidents/contribute` | Beitrag mit `incidentId`, `shipId`, `quantity`, `side`, `idempotencyKey` |

Häufigkeit, Dauer, Ziele und Boni sind vorläufig (Roadmap, Abschnitt 23).
