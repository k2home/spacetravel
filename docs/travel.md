# Reisen zwischen Sternsystemen

Jedes Schiff befindet sich in einem Sternsystem oder ist zu einem unterwegs. Standort, Treibstoff,
Reisezeit und Ankunft bestimmt ausschließlich der Server. Neue Schiffe starten in einem gemeinsamen
bewohnten Heimatsystem im Sektor 0/0/0.

## Ablauf

1. Auf der Sternkarte ein Zielsystem und ein Schiff auswählen.
2. Die Vorschau nennt Entfernung sowie Dauer und Treibstoff je Geschwindigkeitsstufe.
3. Ein separater Befehl startet die Reise. Der Server prüft Besitz, Standort, Route und Treibstoff
   erneut. Haben sich die Bedingungen geändert, lehnt er mit `ROUTE_STALE` ab.
4. Die Ankunftszeit ist gespeichert. Ein regelmäßiger Hintergrundlauf und jeder Abruf schließen
   fällige Reisen ab. Logout, Verbindungsabbruch und Serverneustart ändern daran nichts.

Der Start zieht den Treibstoff in derselben Transaktion ab, in der die Reise entsteht. Je Schiff ist
nur eine laufende Reise möglich; andere Schiffe bleiben unabhängig nutzbar.

## HTTP-Schnittstelle

| Methode und Pfad | Zweck |
| --- | --- |
| `GET /api/navigation` | Schiffe mit Standort und laufender Reise, letzte 20 Reisen, Serverzeit |
| `GET /api/navigation/preview` | Vorschau für `shipId`, Sektor `x`, `y`, `z` und `systemId` |
| `POST /api/navigation/start` | Reise mit `speedFactor`, `graphRevision` und `idempotencyKey` starten |
| `POST /api/navigation/refuel` | Schiff auftanken |

Alle Aufrufe benötigen eine Sitzung, schreibende zusätzlich ein CSRF-Token. Wiederholt ein Client
den Start mit demselben Schlüssel, erhält er die bereits gestartete Reise.

## Vorläufige Werte

Alle Balancingwerte stehen in `travelConfig` in `src/server/navigation/travel.ts`: Entfernungsmaß,
Grundgeschwindigkeit, Verbrauch, Geschwindigkeitsstufen und Notreserve. Sie sind Annahmen, bis
Abschnitt 23 der Roadmap sie festlegt. Auftanken ist bis zur Einführung von Preisen kostenlos.
Bewohnte Systeme füllen den Tank, unbewohnte nur bis zur Notreserve, damit kein Schiff strandet.

## Fracht

Gegenstände lassen sich nur zwischen Schiffen im selben System verschieben. Das persönliche
Inventar reist mit dem ersten Schiff. Die Prüfung läuft vor dem Verschieben und nicht in derselben
Transaktion; ein genau gleichzeitig startendes Schiff kann sie knapp überholen.

## Noch nicht enthalten

- Abbruch, Kursänderung und Prioritätswechsel während der Reise.
- Zwischenziele, automatische Zwischenstationen und lokale Orte als Ziel.
- Gefahren, Reiseereignisse, Scans und Benachrichtigungen im Benachrichtigungszentrum.
- Gemeinsame Reisen von Flotten und der Einfluss der Schiffsmasse.
- Anwesenheit als Voraussetzung für Entdeckungen.
