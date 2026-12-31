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

Auf Wunsch endet die Reise an einem bestimmten [Ort im Zielsystem](local-places.md), etwa an einer Landestelle.

## Kurs ändern und umkehren

Eine neue Reise für ein fliegendes Schiff ändert dessen Kurs. Ziel und Geschwindigkeit sind frei
wählbar, auch die Umkehr oder ein anderes Tempo zum selben Ziel. Der Server berechnet die aktuelle
Position, beendet die bisherige Reise dort als `cancelled` und startet die neue Reise aus dem freien
Raum. Beides geschieht in einer Transaktion.

- Die beendete Reise kostet nur Treibstoff für die tatsächlich zurückgelegte Strecke. Der Rest steht
  der neuen Reise zur Verfügung.
- Reicht der Treibstoff für das neue Ziel nicht, bleibt die bisherige Reise unverändert.
- Ein Schiff kann nicht freiwillig im freien Raum stehen bleiben. Es hat immer ein erreichbares Ziel.

## Routen mit Zwischenzielen

Eine Route kann bis zu 20 Ziele enthalten. Jeder Abschnitt ist eine eigene Zeile in `ship_trips`; die
restlichen Ziele stehen in `stops`. Der nächste Abschnitt beginnt genau zur Ankunftszeit des vorigen,
auch wenn der Server in dieser Zeit nicht lief. Gemeldet wird nur die Ankunft am letzten Ziel.

- Treibstoff wird je Abschnitt abgebucht. Aufgetankt wird unterwegs nur, wenn der Spieler das vor
  dem Start festlegt.
- Reicht der Treibstoff an einem Zwischenziel nicht mehr, endet die Reise dort mit der Meldung
  `trip.halted`.
- Ist ein Ziel zu weit entfernt, schlägt die Vorschau in `suggestion` eine Route über bewohnte Systeme
  mit Tankstopps vor. Der Spieler übernimmt sie ausdrücklich.
- Zwischenziele lassen sich während der Reise durch eine Kursänderung ersetzen.

## Flottenreisen

Ein Befehl mit `fleetId` bewegt alle Schiffe einer Flotte. Sie müssen im selben System liegen oder
bereits gemeinsam fliegen, sonst antwortet der Server mit `FLEET_SCATTERED`. Die Schiffe teilen
Start, Ziel, Zeiten und `convoy_id`.

- Das langsamste Schiff bestimmt das Tempo. Schnellere Schiffe zahlen keinen Aufschlag, solange sie
  unter ihrer normalen Geschwindigkeit bleiben.
- Die Reiseregeln der Flotte (`PUT /api/fleets/rules`) speichern Tempo, Auftanken an Zwischenzielen und
  das Teilen von Treibstoff. Beim Teilen gleichen Schiffe mit Reserven fehlenden Treibstoff aus.
- Piraten treffen das Führungsschiff und halten alle Schiffe an. Nach dem Kampf fliegen alle weiter.
- Fällt das Schiff aus, bleiben die übrigen angehalten (`halted`), bis der Spieler sie mit
  `POST /api/navigation/resume` weiterschickt oder ein neues Ziel wählt.
- Ein Schiff verlässt den Verband durch einen eigenen Reisebefehl oder wenn es aus der Flotte
  entfernt wird, aber nicht während eines Angriffs. Das meldet `fleet.deviation`. Entfernte Schiffe
  behalten ihre Route.
- Gibt ein Pilot ein Crew-Schiff zurück, endet dessen Reise am nächsten Zwischenziel.

Die Sternkarte zeigt für einen Verband nur das Führungsschiff. Schiffe und Flotten lassen sich über den
Kartenmarker oder die Liste auswählen.

## Schiffe anderer Spieler

`GET /api/navigation/nearby` nennt Schiffe anderer Spieler und Crews mit Name, Klasse und Besitzer,
aber nur in Systemen, in denen ein eigenes Schiff liegt. Reisende Schiffe erscheinen nicht. Je System
werden höchstens 30 Schiffe aufgeführt (`nearbyLimit`), dazu die Gesamtzahl. Sternkarte und
Systemansicht zeigen die Angaben an; die Sternkarte lädt sie regelmäßig neu.

**Vorläufige Annahme (noch zu bestätigen):** Sichtbar ist nur, wer im selben System liegt. Tarnung
oder Sensoren gibt es nicht.

## Bordcomputer und sicherere Routen

Die Genauigkeit der Vorschau hängt vom Bordcomputer ab. In einer Flotte zählt der beste.

| Computer | Vorschau |
| --- | --- |
| keiner | Risiko eines Angriffs nur in Schritten von 10 %, aufgerundet |
| Navigationscomputer | genaues Risiko und eine sicherere Route, wenn es eine gibt |
| Expeditionsrechner | zusätzlich Gefahr, Angriffsrisiko und Reiseereignisse je Abschnitt |

Das Risiko eines Abschnitts folgt aus seinem Ziel und seiner Länge. Eine sicherere Route fliegt deshalb zuerst
ein geschütztes System an und verkürzt so den gefährlichen Teil. Vorgeschlagen wird sie, wenn sie das Risiko um
mindestens ein Fünftel senkt und der Treibstoff reicht (`saferRoute` in `travel.ts`).

Ein voller Frachtraum verringert die Geschwindigkeit um ein Sechstel. Ändert sich die Beladung nach der
Vorschau, muss die Route neu berechnet werden.

## Notruf

In einem unbewohnten System füllt ein Notruf den Tank vollständig (`POST /api/navigation/emergency`). Er
kostet 100 Credits und 3 Credits je Einheit Treibstoff. Bei Crew-Schiffen zahlt vorläufig, wer sie steuert.
Wer nicht zahlen kann, erhält wie bisher kostenlos die Notreserve.

## Reiseereignisse

Beim Start jedes Abschnitts entscheidet der Server verdeckt, ob unterwegs etwas geschieht. Die
Wahrscheinlichkeit steigt mit Strecke und Dauer, die Art hängt von der Gefahr am Ziel ab. Die Ereignisse
liegen in `trip_events`, Regeln und Werte in `src/server/navigation/events.ts`.

| Ereignis | Folge |
| --- | --- |
| Händler | Ein Schiff erhält bis zu 5 Treibstoff, die Reise läuft weiter |
| Patrouille | Jedes Schiff erhält bis zu 10 Hülle, die Reise läuft weiter |
| Treibende Fracht | 1 bis 3 Metallplatten gelangen in den Frachtraum, die Reise läuft weiter |
| Trümmerfeld | Das Schiff hält an: hindurchfliegen (10 bis 25 Schaden, mit Tiefenscanner die Hälfte) oder umfliegen (restliche Reisezeit × 1,3) |
| Wrack oder Anomalie | Das Schiff hält an: untersuchen (2 Treibstoff, Fund in den Frachtraum) oder weiterfliegen. Anomalien findet nur ein Tiefenscanner |

Ein neuer Kurs gilt ebenfalls als Entscheidung und lässt das Ereignis hinter dem Schiff. Trümmer
zerstören kein Schiff.

Ein Schiff mit Tiefenscanner erfasst in der Mitte jedes Abschnitts für 1 Treibstoff das nächste noch
nicht erfasste System in 60 LE Umkreis. Die Daten entsprechen einem einfachen [Scan](exploration.md) und
lassen sich verkaufen; als entdeckt gilt das System dadurch nicht.

Das Reiseprotokoll zeigt alle Ereignisse und Angriffe eines Abschnitts.

## Benachrichtigungen

Ankünfte (`trip.completed`), [Piratenangriffe](combat.md) (`encounter.started`), automatisch beendeter Abbau (`mining.finished`) und fertige Waren
(`crafting.finished`) erscheinen im Benachrichtigungszentrum, auch wenn sie während der Abwesenheit eintreten. Selbst ausgelöste
Vorgänge wie Kursänderungen werden nicht gemeldet. Die Ereignisse liegen in `world_events` mit dem Typ
`player` und der Konto-ID; nur dieses Konto kann sie lesen. Sie entstehen in derselben Transaktion
wie die Ankunft oder das Abbauende. Der Zähler in der Kopfzeile aktualisiert sich alle 30 Sekunden.

Gemeldet wird nur, was wichtig ist. Entdeckungen anderer, fertige Waren, Forschung, Projekte und Einsätze der Crew sowie
angenommene Freundschaften (`quietEvents` in `src/server/world/service.ts`) zählen nicht und erscheinen nur mit
`GET /api/notifications?scope=all`, in der Ereignisübersicht über „Auch weniger wichtige Ereignisse“. Nach einer
Abwesenheit liefert der Server alle ungelesenen wichtigen Ereignisse auf einmal, höchstens 500.

## HTTP-Schnittstelle

| Methode und Pfad | Zweck |
| --- | --- |
| `GET /api/navigation` | Schiffe mit Standort und laufender Reise, letzte 20 Reisen, Serverzeit |
| `GET /api/navigation/preview` | Vorschau für `shipId` oder `fleetId`, Sektor `x`, `y`, `z` und `systemId`, dazu `refuel` und je Zwischenziel ein `stop=x,y,z,systemId` |
| `POST /api/navigation/start` | Reise mit `speedFactor`, `graphRevision` und `idempotencyKey` starten oder Kurs ändern, optional mit `stops` und `refuel` |
| `POST /api/navigation/event` | Entscheidung `choice` zu einem Ereignis `eventId`: `through`, `detour`, `investigate` oder `ignore` |
| `POST /api/navigation/resume` | Angehaltene Schiffe weiterfliegen lassen |
| `PUT /api/fleets/rules` | Reiseregeln einer Flotte speichern |
| `POST /api/navigation/refuel` | Schiff auftanken |
| `POST /api/navigation/emergency` | Kostenpflichtiger Notruf mit `shipId` und `idempotencyKey` |

Alle Aufrufe benötigen eine Sitzung, schreibende zusätzlich ein CSRF-Token. Wiederholt ein Client
den Start mit demselben Schlüssel, erhält er die bereits gestartete Reise.

## Vorläufige Werte

Alle Balancingwerte stehen in `travelConfig` in `src/server/navigation/space.ts`: Entfernungsmaß,
Grundgeschwindigkeit, Verbrauch, Geschwindigkeitsstufen und Notreserve. Sie sind Annahmen, bis
Abschnitt 23 der Roadmap sie festlegt. 
## Auftanken

Bewohnte Systeme verkaufen Treibstoff überall zum selben Preis: 0,20 Credits je Einheit
(`fuelPriceMinorUnits`). Private Schiffe zahlt der Spieler, Schiffe einer Crew die Crew-Kasse. Reicht das
Geld nicht, füllt die Station so viel, wie bezahlbar ist. Bis zur Notreserve ist Treibstoff überall
kostenlos, damit kein Schiff strandet. Die Vorschau nennt den Preis für das Auftanken an Zwischenzielen;
abgerechnet wird bei der Ankunft dort.

## Einschränkungen und Umgebung

- Mit beschädigtem Antrieb (Schaden am Heck) hält ein fliegendes Schiff seinen Kurs. Dasselbe gilt für alle Schiffe auf
  den letzten fünf Prozent eines Abschnitts. Wer im Raum wartet, kann immer ein neues Ziel wählen.
- Etwa 15 Prozent der Sektoren liegen in einem Nebel, der den Flug dorthin um 20 Prozent verlangsamt. In etwa 10 Prozent
  beschleunigt eine Strömung ihn um 20 Prozent. Der Heimatsektor ist immer frei. Die Vorschau nennt betroffene Ziele.
- Hohe Geschwindigkeit kostet mit schwerer Ausrüstung mehr zusätzlichen Treibstoff: Waffen- und Frachtmodule erhöhen
  ihn um je 25 Prozent, Zusatzmodule um 10 Prozent.
- Ein angehaltenes Schiff kann auch zwischen den Systemen einen Notruf absetzen. Er kostet dort das Anderthalbfache und
  füllt den Tank; danach fliegt das Schiff auf Wunsch weiter.
- Steht am Ziel inzwischen eine fremde Basis, wartet das Schiff im Orbit und der Pilot erhält eine Meldung. Auf fremd
  bebauten Landestellen kann niemand landen. Mitglieder einer Crew dürfen auf deren Basen landen.

## Fracht

Gegenstände lassen sich nur zwischen Schiffen im selben System verschieben. Das persönliche
Inventar reist mit dem ersten Schiff. Die Prüfung läuft vor dem Verschieben und nicht in derselben
Transaktion; ein genau gleichzeitig startendes Schiff kann sie knapp überholen.

## Noch nicht enthalten

- Freiwilliges Anhalten im freien Raum.
- Weitere Arten von Ereignissen und Hindernissen.
