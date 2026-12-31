# Flotten und Einsätze der Crew

Crews stellen aus gemeinsamen Schiffen dauerhafte Flotten zusammen und schicken sie auf Expeditionen oder gegen Piraten.
Die Seite „Flotten und Einsätze“ (`#/crew/operations`) ist von der Crew-Seite aus verlinkt.

## Flotten

Mit dem Recht `fleets` legen Mitglieder Flotten an und wählen Schiffe sowie die Ränge und Rollen der Besatzung. Ein Schiff
gehört höchstens zu einer Flotte. Flotten bleiben bestehen, bis jemand sie ändert. Während eines Einsatzes sind Flotte und
Schiffe gesperrt. Davor kann ein Mitglied ein Schiff weiterhin einzeln übernehmen, etwa um es zum Sammelpunkt zu fliegen.

## Einsätze

1. Mit dem Recht `operations` wird ein Einsatz mit Flotte, Art und Ziel geplant. Das kostet nichts. Alle Mitglieder erhalten
   eine Benachrichtigung.
2. Bis zum Start nehmen alle teil, die zur Besatzung passen und verfügbar sind. Jedes andere Mitglied kann freiwillig
   beitreten, und jeder kann absagen.
3. Der Start setzt voraus, dass alle Schiffe frei sind und im selben System liegen. Die Crew-Kasse zahlt Treibstoff,
   Betriebskosten und Vorräte vollständig im Voraus.
4. Nach Hin- und Rückflug im Tempo des langsamsten Schiffs und der Zeit am Ziel endet der Einsatz von selbst, auch wenn
   niemand online ist oder beteiligte Mitglieder die Crew verlassen haben.
5. Funde kommen in das Crew-Lager. Was nicht hineinpasst, wird sofort verkauft. Dieser Erlös und Kopfgelder gehen in die
   Crew-Kasse.

Expeditionen bringen Rohstoffe und an gefährlichen Orten manchmal ein Artefakt. Angriffe auf Piraten bringen Bauteile und
Kopfgeld, sind aber nur außerhalb gesicherter Gebiete möglich und beschädigen die Schiffe stärker.

## Umsetzung

`src/server/crews/operations.ts` enthält Rechte, Ablauf und Abrechnung, `operationRules.ts` alle Werte und die Berechnung
des Ergebnisses. Der Einsatz ist ein Zeitablauf und keine Reise auf der Sternkarte: Die Schiffe behalten ihren Standort,
und `crew_ships.operation_id` sperrt sie. Ein Hintergrundauftrag beendet fällige Einsätze genau einmal.

| Methode und Pfad | Zweck |
| --- | --- |
| `GET /api/crew/operations` | Flotten, freie Schiffe, Ziele und Einsätze mit Kosten und Erfolgsaussicht |
| `POST /api/crew/operations/fleet` | Flotte anlegen oder ändern |
| `POST /api/crew/operations/remove-fleet` | Flotte auflösen |
| `POST /api/crew/operations/plan` | Einsatz planen |
| `POST /api/crew/operations/answer` | Teilnehmen oder absagen |
| `POST /api/crew/operations/start` | Einsatz bis zu einem Höchstpreis starten |
| `POST /api/crew/operations/cancel` | Geplanten Einsatz absagen |

## Vorläufige Annahmen

Diese Werte sind noch zu bestätigen:

- Höchstens 10 Flotten mit je 10 Schiffen, höchstens 48 Stunden Flugzeit, 4 Stunden vor Ort bei Expeditionen und 2 bei
  Angriffen.
- Verfügbar ist, wer in den letzten 24 Stunden aktiv war und an keinem anderen Einsatz teilnimmt.
- Jeder Teilnehmer erhöht die Stärke um 5 Prozent, höchstens um 50 Prozent. Die Erfolgsaussicht liegt zwischen 10 und 95
  Prozent.
- Ein Fehlschlag bringt ein Viertel der Funde. Schiffe werden beschädigt, gehen bei Einsätzen aber nie verloren.
- Ein gestarteter Einsatz lässt sich nicht abbrechen. Bei Auflösung der Crew werden die Kosten nicht erstattet.

## Noch nicht enthalten

- Anzeige laufender Einsätze auf der Sternkarte.

Verteidigungsflotten beschreibt [Angriffe auf Basen und Verteidigung](base-defense.md).
