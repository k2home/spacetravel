# Missionen

NPC-Stationen vergeben Aufträge an Spieler, deren Schiff dort liegt. Alle Balancingwerte stehen in
`src/server/missions/offers.ts`.

## Angebote

Jede Station zeigt vier Angebote, bei gutem [Ruf](factions.md) ein fünftes, die alle sechs Stunden wechseln. Sie werden aus Station und
Zeitfenster berechnet, sind für alle Spieler gleich und werden erst bei der Annahme gespeichert.
Ziele liegen im selben Sektor. Ein Angebot bleibt ein weiteres Zeitfenster lang annehmbar, damit es
nicht während des Lesens verfällt.

| Art | Aufgabe |
| --- | --- |
| `collect` | Rohstoffe im Frachtraum zur Station bringen |
| `transport` | Missionsfracht zu einer Station in einem anderen System bringen |
| `explore` | Nach der Annahme mit einem Schiff in das Zielsystem reisen |
| `hunt` | Auf dem Weg in ein unbewohntes System Piraten besiegen |
| `escort` | Auf dem Weg zu einer anderen Station einen Angriff abwehren |

Das vierte Angebot ist immer gefährlich. Bei `hunt` und `escort` greifen auf der Reise zum Ziel sicher Piraten
an. Gewinnt der Spieler, auch mit Hilfe von Sicherheitskräften, lässt sich die Mission am Ziel abschließen.
Nach einer Niederlage oder Flucht ist ein neuer Versuch möglich. Der Frachter ist nicht als eigenes Schiff sichtbar.
Fehlt ein unbewohntes System im Sektor, führt die Jagd in ein bewohntes.

Läuft im Sektor ein Piratenüberfall, gibt es zusätzlich einen Jagdauftrag, bei Krieg oder Krise einen
Transport, jeweils mit höherem Lohn. Das **Auftragsnetzwerk** zeigt je Art die fünf bestbezahlten Angebote
anderer Stationen in den Sektoren der eigenen Schiffe. Sie lassen sich aus der Ferne annehmen, außer Transporte.

Jedes Angebot nennt Reisezeit und Lohn je Stunde für das gewählte oder schnellste Schiff, gefährliche auch
den [Gegner und die Siegchance](combat.md). „Annehmen und Reise planen“ öffnet die Karte mit Ziel und Schiff.

## Geschichten der Fraktionen

Jede Fraktion erzählt eine Geschichte in vier Missionen. Texte stehen in `src/shared/chains.ts`, Lohn und
nötiger Ruf in `src/server/missions/chains.ts`. Der nächste Teil erscheint nur an Stationen der Fraktion,
nicht im Netzwerk. Der Fortschritt folgt aus den abgeschlossenen Missionen, eigene Daten gibt es nicht.
Ein abgebrochener Teil kommt mit den nächsten Angeboten zurück. Der letzte bringt sicher einen Bauplan
und zusätzlichen Ruf.

## Ablauf

1. **Annahme:** Vor Ort oder über das Netzwerk, bei Transporten nur mit einem Schiff an der Station. Transportfracht wird sofort eingeladen;
   passt sie nicht vollständig, bleibt alles unverändert. Höchstens fünf Missionen sind gleichzeitig
   aktiv.
2. **Fortschritt:** Der Server leitet ihn aus Schiffsposition, Fracht und abgeschlossenen Reisen ab.
3. **Abschluss:** Entnahme der Ware, Auszahlung aus der Handelskasse und Statuswechsel geschehen in
   einer Transaktion. Wiederholungen zahlen nicht noch einmal.
4. **Abbruch:** Missionsfracht, die noch in den eigenen Lagern liegt, wird entfernt und der
   Ruf sinkt. Dasselbe Angebot
   kann nicht erneut angenommen werden.

## HTTP-Schnittstelle

| Methode und Pfad | Zweck |
| --- | --- |
| `GET /api/missions` | Angebote an den Standorten der Schiffe und eigene Missionen |
| `POST /api/missions/accept` | Angebot mit `offerKey` und `shipId` annehmen |
| `POST /api/missions/complete` | Mission mit `missionId` abschließen |
| `POST /api/missions/cancel` | Mission mit `missionId` abbrechen |

Änderungen benötigen das CSRF-Token. Ein `idempotencyKey` ist nicht nötig, weil Angebot und Mission
selbst eindeutig sind.

## Vorläufige Annahmen

Anzahl, Zeitfenster, Mengen, Belohnungen und die Höchstzahl aktiver Missionen gelten, bis Abschnitt 23
der Roadmap sie festlegt.

## Noch nicht enthalten

- Fristen und Vertragsstrafen.
