# Fraktionen und Ruf

Vier Fraktionen teilen sich die bewohnten Systeme. Fraktionen, Beziehungen und alle Werte stehen in
`src/server/factions/factions.ts`.

## Gebiete

Jeder Sektor besitzt drei Machtzentren, deren Lage aus den Sektorkoordinaten folgt. Ein bewohntes System
gehört dem Besitzer des nächstgelegenen Zentrums, ebenso seine NPC-Station. Die ursprünglichen Besitzer
werden berechnet. Eroberungen stehen in `sector_politics`; `FactionService.controller` berücksichtigt sie.

## Schiffe

In bewohnten Systemen sind Händler, Bergbauschiffe, Patrouillen und Forschungsschiffe der herrschenden Fraktion
unterwegs. Sie folgen allein aus System und Uhrzeit (`npcShips.ts`), alle sehen dieselben, und nichts davon wird gespeichert oder
simuliert, solange niemand hinsieht. Sichtbar sind sie wie Schiffe anderer Spieler dort, wo ein eigenes Schiff liegt
(`npcs` in `GET /api/navigation/nearby`). Sie handeln nicht, greifen nicht an und lassen sich nicht angreifen.

## Entwicklung

`src/server/factions/politics.ts` rechnet in Stundenschritten, auch für Zeiten ohne Spieler (höchstens 30
Tage). Die Funktionen sind rein und liefern bei gleicher Eingabe immer dasselbe Ergebnis.

- **Beziehungen** liegen zwischen -100 und 100, schwanken und streben zu ihrem üblichen Wert. Missionen für
  eine Fraktion verbessern deren Verhältnis zum Verbündeten und verschlechtern das zum Rivalen.
- **Kriege** beginnen zufällig zwischen Fraktionen eines Sektors, deren Beziehung unter -60 liegt. Vertriebene
  Fraktionen versuchen gelegentlich, ihr Gebiet zurückzuholen. Gewinnt der Angreifer, wechselt das Gebiet.
- **Flotten** folgen einer Zustandsmaschine: Patrouille, Gefecht, Piratenjagd, Reparatur. Piraten verstecken
  sich, bis sie stark genug für einen Beutezug sind.

Berechnet werden nur Sektoren, in denen Spieler Schiffe haben oder gehandelt haben. Alle anderen bleiben im
Ausgangszustand. Missionen landen in `politics_impulses` und wirken in der nächsten Stunde.

## Ruf

Ruf ist persönlich und liegt zwischen -1000 und 1000. Crews besitzen keinen eigenen Ruf.

| Handlung | Wirkung |
| --- | --- |
| Mission abgeschlossen | +20 beim Auftraggeber, +5 bei dessen Verbündeten, -10 beim Rivalen |
| Mission abgebrochen | -10 beim Auftraggeber |
| Lieferung oder Bonus bei einem [Ereignis](incidents.md) | je nach Umfang, Bonus +15; im Krieg sinkt der Ruf beim Rivalen |
| Waren an die Station verkauft | +1 je 50 Credits Erlös |

Die Änderung geschieht in der Transaktion der Handlung. Wiederholte Anfragen zählen deshalb nicht doppelt.

| Stufe | Ab | Stationspreise und Missionslohn | Reparaturpreise |
| --- | --- | --- | --- |
| Verbündet | 500 | 110 % | 90 % |
| Befreundet | 100 | 105 % | 95 % |
| Neutral | -99 | 100 % | 100 % |
| Unfreundlich | -499 | 90 % | 110 % |
| Feindlich | -1000 | 80 % | 120 % |

Ab 100 Punkten bietet eine Station einen zusätzlichen Auftrag mit anderthalbfachem Lohn an. Der Lohn
steht bei der Annahme fest.

## Belohnungen

| Fraktion | Titel (ab Befreundet) | Lackierung (ab Befreundet) | Modul (ab Verbündet) |
| --- | --- | --- | --- |
| Handelsliga | Stern der Handelsliga | Ligabernstein, Ligaschärpe | Ligafrachtraum: 20 Frachtraum, für jede Klasse |
| Forschungsunion | Stimme der Forschungsunion | Unionstürkis, Unionsringe | Unionsantrieb: Tempo 26, Sparsamkeit 20 |
| Bergbaugilde | Herz der Bergbaugilde | Gildenkupfer, Gildenstreifen | Gildenreaktor: Energie 25, Abbautempo 25 |
| Grenzallianz | Schild der Grenzallianz | Grenzgrün, Grenzwinkel | Grenzschild: Schild 50 |

Die Module verkaufen nur Stationen der eigenen Fraktion, und nur an Verbündete. Eingebaute Module und Lackierungen
bleiben, wenn der Ruf später sinkt. Titel und Lackierungen stehen in `src/shared/`, die Module in
`src/server/ships/service.ts`.

## Stationsarten

Die Fraktion eines Gebiets bestimmt, worauf ihre Stationen spezialisiert sind. Mit einer Eroberung wechselt
auch die Stationsart.

| Fraktion | Stationsart | Vorteil |
| --- | --- | --- |
| Handelsliga | Handelsbörse | halbe Gebühr auf Verkäufe an andere Spieler |
| Forschungsunion | Forschungsstation | 25 % mehr Geld für Erkundungsdaten |
| Bergbaugilde | Hüttenstation | Herstellung an der Station dauert 20 % kürzer |
| Grenzallianz | Grenzfeste | Reparaturen eigener Schiffe kosten 20 % weniger |

## HTTP-Schnittstelle

`GET /api/factions` liefert Fraktionen, Beziehungen, eigenen Ruf und die bewohnten Systeme in den
Sektoren der eigenen Schiffe.

## Vorläufige Annahmen

Namen, Beziehungen, Stufen und Wirkungen gelten, bis Abschnitt 23 der Roadmap sie festlegt.

## Noch nicht enthalten

- Entwicklung der Fraktionen, Kriege und Eroberungen.
- Eigene Währungen und Steuern. Schutzverträge beschreibt die [Verteidigung von Basen](base-defense.md).
- Weitere Dienste, die vom Ruf abhängen.
