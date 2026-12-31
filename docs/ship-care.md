# Betrieb und Verlust von Schiffen

## Betriebskosten und Verschleiß

Jede Reise kostet Credits nach ihrer Dauer. Der Stundensatz hängt von der Schiffsklasse und dem Preis der
eingebauten Module ab. Die Reisevorschau zeigt die Kosten als Summe und je Schiff. Abgerechnet wird nach dem Ende jedes
Abschnitts durch die Hintergrundaufgabe `ship-costs`, genau einmal je Abschnitt (`ship_trips.upkeep_due`, Tabelle
`ship_costs`). Private Schiffe zahlt der Spieler, Schiffe der Crew die Crew-Kasse.

Fehlt das Geld, fliegt das Schiff trotzdem weiter. Es verschleißt dann aber schneller. Verschleiß entsteht mit der
Strecke, bremst ab 50 % und verschwindet bei jeder Reparatur an einer Station.

## Vorräte

Reparatursätze und Treibstoffzellen werden hergestellt und liegen im Frachtraum. Stehende Schiffe einer Flotte am
selben Ort nutzen alle Vorräte gemeinsam, zuerst die eigenen. Das gilt auch für gemeinsam angehaltene Schiffe im freien
Raum. Eine Bordwerkstatt in der Gruppe verdoppelt die Wirkung eines Reparatursatzes. Mit der Reiseregel `useSupplies`
setzt die Flotte Vorräte bei weniger als 60 % Hülle oder 25 % Treibstoff selbst ein.

## Verlust

Nur in gefährlichen Gebieten kann eine Niederlage das Schiff zerstören. Die Wahrscheinlichkeit steigt bei
Kampfdrohnen und beschädigten Bereichen, sinkt mit stärkeren Schilden und deutlich mit einer Rettungsbake. Vorschau und
Kampfansicht nennen sie vorher.

- Fracht und, beim ersten Schiff, das persönliche Inventar gehen verloren. Ein Sicherungstresor rettet Ausrüstung,
  Verbrauchsgüter und Artefakte, soweit sie ins persönliche Inventar passen.
- Wer kein eigenes Schiff mehr hat, bekommt am letzten Standort kostenlos einen einfachen Aufklärer.
- 14 Tage lang lässt sich das Schiff mit seinen Modulen am letzten Standort wiederherstellen.
- Bei Crew-Schiffen tragen Mitglieder frei wählbare Beträge bei. Mit dem Recht zum Schiffshandel kann ein Mitglied den
  Rest aus der Crew-Kasse zahlen. Läuft die Frist ab oder löst sich die Crew auf, erhalten alle ihre Beiträge zurück.

## Automatisches Nachkaufen

In den Regeln einer Flotte legt der Spieler fest, wie viele Reparatursätze und Treibstoffzellen jedes Schiff vorrätig hält
(höchstens 10 je Sorte). Fehlende kauft es an bewohnten Systemen, auch bei Tankstopps unterwegs. Ein Reparatursatz kostet
60 Credits, eine Treibstoffzelle 20 Credits. Reicht das Guthaben nicht für alles, kauft die Flotte nichts. Schiffe
einer Crew sind ausgenommen, weil dafür niemand Geld der Crew freigegeben hat.

## HTTP-Schnittstelle

| Methode und Pfad | Zweck |
| --- | --- |
| `GET /api/ships/costs` | Kosten der letzten sieben Tage je Schiff |
| `GET /api/ships/supplies` | Vorräte je Schiff |
| `POST /api/ships/supplies` | Einen Vorrat mit `shipId` und `supply` einsetzen |
| `GET`, `POST /api/ships/lost` | Eigene zerstörte Schiffe, Wiederherstellung mit `id` |
| `GET`, `POST /api/crew/ships/lost` | Zerstörte Schiffe der Crew, Beitrag mit `id`, `source` und `credits` |

## Vorläufige Annahmen

Alle Werte stehen in `src/server/ships/costs.ts`, `supplies.ts` und `lossRules.ts` und gelten, bis Abschnitt 23 der
Roadmap sie festlegt.
