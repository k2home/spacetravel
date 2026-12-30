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

## Ablauf

1. **Annahme:** Das gewählte Schiff liegt an der Station. Transportfracht wird sofort eingeladen;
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

- Eskort- und Kampfmissionen.
- Galaktisches Auftragsnetzwerk sowie Missionen aus Ereignissen und Spieleraktionen.
- Fristen und Vertragsstrafen.
