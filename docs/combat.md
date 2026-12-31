# Kampf und Piraten

Piraten greifen reisende Schiffe an. Kämpfe gibt es nur gegen NPCs. Alle Balancingwerte stehen in
`src/server/combat/rules.ts`.

## Gefahr

Sicherheitskräfte schützen die Zentren der [Fraktionsgebiete](factions.md). Je weiter ein bewohntes
System vom nächsten Zentrum entfernt liegt, desto gefährlicher ist es: gesichert, teilweise gesichert,
gefährlich. Unbewohnte Systeme sind immer gefährlich. Für eine Reise zählt die Gefahr am Ziel.

Die Wahrscheinlichkeit eines Angriffs steigt mit Gefahr, Entfernung und beladenem Frachtraum. In
gesicherten Gebieten beträgt sie null. Starke Bewaffnung schreckt Piraten ab, bei Flotten zählen alle
Schiffe zusammen. Die Reisevorschau nennt Gefahr und Wahrscheinlichkeit.

## Sicherheitskräfte

In teilweise gesicherten Gebieten können Sicherheitskräfte ab der zweiten Kampfrunde eingreifen und die
Angreifer vertreiben (`rescued`, ohne Beute). Nach einem Angriff verfolgen sie dort sechs Stunden lang
Piraten. Für diese Zeit halbiert sich das Risiko im ganzen Sektor, und die Reisevorschau weist darauf hin.
Grundlage sind die gespeicherten Angriffe aller Spieler, deshalb gilt das auch nach einer Abwesenheit.

## Kampfdrohnen

In gefährlichen Gebieten greift statt Piraten manchmal eine Kampfdrohne an. Sie trifft härter,
nimmt keine Fracht als Lösegeld und hinterlässt Schaltkreise.

## Ablauf

1. Der Server entscheidet beim Start der Reise über einen Angriff und dessen Zeitpunkt. Beides wird
   vorher nicht angezeigt.
2. Zum Zeitpunkt des Angriffs hält das Schiff an (`paused`). Es wartet ohne Frist auf eine
   Entscheidung, auch während der Besitzer offline ist, und eine Benachrichtigung erscheint.
3. Jede Entscheidung löst eine Runde aus:
   - **Angreifen**, wahlweise auf Hülle, Waffen oder Antrieb. Gezielte Treffer schaden weniger, können
     aber das System ausschalten.
   - **Schilde verstärken**, einmal je Angriff.
   - **Rückzug**. Er gelingt sicher, wenn der Antrieb der Piraten ausgefallen ist.
   - **Automatisch kämpfen** bis zum Ende, mit Rückzug bei stark beschädigter Hülle.
   - **Gesamte Fracht abgeben**, sofern der Frachtraum nicht leer ist.
4. Danach setzt das Schiff die Reise an derselben Stelle fort.

| Ergebnis | Folge |
| --- | --- |
| Gewonnen | Beute gelangt in den Frachtraum, soweit Platz ist |
| Entkommen | Keine weitere Folge |
| Fracht abgegeben | Frachtraum leer, Schiff unbeschädigt |
| Besiegt | Fracht verloren, Schiff und Module bleiben. Es wird für 150 Credits im zuletzt besuchten System geborgen, bei zu wenig Guthaben kostenlos |

Das persönliche Inventar ist nicht betroffen.

## Schaden und Reparatur

Schilde fangen Treffer zuerst ab und sind nach dem Kampf wieder voll. Hüllenschaden bleibt und kann
Schiffsteile beschädigen. Bis zur Reparatur fallen Systeme aus (`src/server/ships/failures.ts`):

| Schaden | Wirkung |
| --- | --- |
| Bug (Waffen) | halber Angriff |
| Heck (Antrieb) | langsamere Reisen, schwieriger Rückzug, keine Kursänderung im Flug |
| Backbord (Schilde) | halbe Schilde |
| Steuerbord (Sensoren) | kein Tiefenscan, gezielte Treffer schalten Systeme halb so oft aus |
| Hülle unter 35 % (Lebenserhaltung) | keine Reisen mit erhöhter Geschwindigkeit |

Stationen mit dem Dienst `repair` stellen alles gegen Bezahlung wieder her. Offene Reparaturen mindern den
Verkaufswert.

## Waffen

Jedes Schiff besitzt eine schwache Grundbewaffnung und einen Waffenplatz für Impulslaser, Ionenkanone
oder Railgun. Waffen lassen sich kaufen oder [herstellen](crafting.md).

## Verlust des Schiffs

In gefährlichen Gebieten kann eine Niederlage das ganze Schiff zerstören. Regeln und Wiederherstellung
stehen unter [Betrieb und Verlust von Schiffen](ship-care.md).

## Verlorene Fracht

Nach einer Niederlage treibt ein Teil der Ladung im Zielsystem. Wer sie bergen darf, steht unter
[Bergung verlorener Fracht](salvage.md).

## HTTP-Schnittstelle

| Methode und Pfad | Zweck |
| --- | --- |
| `GET /api/encounters` | Wartende und letzte Angriffe |
| `POST /api/encounters/action` | Entscheidung mit `encounterId`, `round`, `action` und `target` |
| `POST /api/shipyard/ships/repair` | Schiff mit `shipId` reparieren |

`round` ist die zuletzt gesehene Runde. Eine wiederholte oder verspätete Anfrage ändert deshalb nichts.

## Vorläufige Annahmen

Alle Werte, die Gefahrenzonen und die Bergungsgebühr gelten, bis Abschnitt 23 der Roadmap sie festlegt.

## Noch nicht enthalten

- Angriffe auf NPCs, Basen und Lager.
- Flottenkämpfe und weitere Waffenarten.
