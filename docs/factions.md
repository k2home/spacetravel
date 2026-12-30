# Fraktionen und Ruf

Vier Fraktionen teilen sich die bewohnten Systeme. Fraktionen, Beziehungen und alle Werte stehen in
`src/server/factions/factions.ts`.

## Gebiete

Jeder Sektor besitzt drei Machtzentren, deren Lage aus den Sektorkoordinaten folgt. Ein bewohntes System
gehört zur Fraktion mit dem nächstgelegenen Zentrum, ebenso seine NPC-Station. Die Zuordnung wird
berechnet und nicht gespeichert.

## Ruf

Ruf ist persönlich und liegt zwischen -1000 und 1000. Crews besitzen keinen eigenen Ruf.

| Handlung | Wirkung |
| --- | --- |
| Mission abgeschlossen | +20 beim Auftraggeber, +5 bei dessen Verbündeten, -10 beim Rivalen |
| Mission abgebrochen | -10 beim Auftraggeber |
| Waren an die Station verkauft | +1 je 50 Credits Erlös |

Die Änderung geschieht in der Transaktion der Handlung. Wiederholte Anfragen zählen deshalb nicht doppelt.

| Stufe | Ab | Stationspreise und Missionslohn |
| --- | --- | --- |
| Verbündet | 500 | 110 % |
| Befreundet | 100 | 105 % |
| Neutral | -99 | 100 % |
| Unfreundlich | -499 | 90 % |
| Feindlich | -1000 | 80 % |

Ab 100 Punkten bietet eine Station einen zusätzlichen Auftrag mit anderthalbfachem Lohn an. Der Lohn
steht bei der Annahme fest.

## HTTP-Schnittstelle

`GET /api/factions` liefert Fraktionen, Beziehungen, eigenen Ruf und die bewohnten Systeme in den
Sektoren der eigenen Schiffe.

## Vorläufige Annahmen

Namen, Beziehungen, Stufen und Wirkungen gelten, bis Abschnitt 23 der Roadmap sie festlegt.

## Noch nicht enthalten

- Entwicklung der Fraktionen, Kriege und Eroberungen.
- Eigene Währungen, Steuern und Schutzverträge.
- Weitere Dienste, die vom Ruf abhängen.
