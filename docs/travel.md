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

## Kurs ändern und umkehren

Eine neue Reise für ein fliegendes Schiff ändert dessen Kurs. Ziel und Geschwindigkeit sind frei
wählbar, auch die Umkehr oder ein anderes Tempo zum selben Ziel. Der Server berechnet die aktuelle
Position, beendet die bisherige Reise dort als `cancelled` und startet die neue Reise aus dem freien
Raum. Beides geschieht in einer Transaktion.

- Die beendete Reise kostet nur Treibstoff für die tatsächlich zurückgelegte Strecke. Der Rest steht
  der neuen Reise zur Verfügung.
- Reicht der Treibstoff für das neue Ziel nicht, bleibt die bisherige Reise unverändert.
- Ein Schiff kann nicht im freien Raum stehen bleiben. Es hat immer ein erreichbares Ziel.

## Benachrichtigungen

Ankünfte (`trip.completed`), [Piratenangriffe](combat.md) (`encounter.started`), automatisch beendeter Abbau (`mining.finished`) und fertige Waren
(`crafting.finished`) erscheinen im Benachrichtigungszentrum, auch wenn sie während der Abwesenheit eintreten. Selbst ausgelöste
Vorgänge wie Kursänderungen werden nicht gemeldet. Die Ereignisse liegen in `world_events` mit dem Typ
`player` und der Konto-ID; nur dieses Konto kann sie lesen. Sie entstehen in derselben Transaktion
wie die Ankunft oder das Abbauende. Der Zähler in der Kopfzeile aktualisiert sich alle 30 Sekunden.

## HTTP-Schnittstelle

| Methode und Pfad | Zweck |
| --- | --- |
| `GET /api/navigation` | Schiffe mit Standort und laufender Reise, letzte 20 Reisen, Serverzeit |
| `GET /api/navigation/preview` | Vorschau für `shipId`, Sektor `x`, `y`, `z` und `systemId` |
| `POST /api/navigation/start` | Reise mit `speedFactor`, `graphRevision` und `idempotencyKey` starten oder Kurs ändern |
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

- Anhalten im freien Raum sowie Einschränkungen des Kurswechsels durch Schiff oder Gefahren.
- Zwischenziele, automatische Zwischenstationen und lokale Orte als Ziel.
- Gefahren, Reiseereignisse und Scans.
- Gemeinsame Reisen von Flotten und der Einfluss der Schiffsmasse.
- Anwesenheit als Voraussetzung für Entdeckungen.
