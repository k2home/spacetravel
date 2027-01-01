# Stationsmärkte und Verkaufsangebote

## Stationsgebundene Shops

Ein Shop gehört genau einer Station und einem Spieler oder einer Crew. Er kann nur an einer
betriebsfähigen Station mit aktiviertem Handelsdienst angelegt werden. Angebote werden immer
einer solchen Station zugeordnet; die Abfrage liefert nur offene Angebote dieses Stationsmarkts.
Es gibt keine zentrale galaktische Handelssuche.

## Verkaufsangebote und Waren-Escrow

Ein Verkaufsangebot enthält genau eine Warenart, eine frei wählbare Menge und einen vom Verkäufer
festgelegten Preis in kleinsten Einheiten einer Währung. Beim Einstellen werden die angebotenen
Gegenstände atomar aus dem Verkäuferinventar entfernt und in einem separaten
Angebots-Escrow reserviert. Sie können damit nicht parallel anderweitig ausgegeben werden.

Ein Kauf sperrt das Angebot, das Käuferinventar und beide Geldkonten. In derselben PostgreSQL-
Transaktion werden Kapazität geprüft, Gegenstände dem Käuferinventar hinzugefügt, Geld belastet
und gutgeschrieben, unveränderliche doppelte Ledger-Buchungen geschrieben und die Restmenge
aktualisiert. Idempotenzschlüssel schützen vor doppelten Käufen. Ein Abbruch gibt die verbliebenen
Escrow-Gegenstände atomar an ein berechtigtes Inventar zurück.

Der Preis wird beim Kauf ausschließlich aus dem gespeicherten Angebot gelesen; ein vom Client
übermittelter Preis wird nicht akzeptiert. Mengen, Kontostände, Inventarzugriff und Stationsstatus
werden serverseitig geprüft.

## Kaufgesuche und Geld-Escrow

Ein Kaufgesuch nennt Ware, Menge und Preis je Einheit. Beim Einstellen wird der Gesamtbetrag vom
Käuferkonto auf das Escrow-Konto `market-escrow` gebucht. Jede Lieferung wird dadurch sicher und
sofort bezahlt. Teillieferungen sind möglich. Die gelieferte Ware wartet an der Station, bis der
Käufer sie dort mit einem Schiff abholt, auch wenn das Gesuch schon geschlossen ist.

Zurückziehen geht von überall und erstattet das Geld für die noch nicht gelieferte Menge.
Gegenstände mit individuellen Eigenschaften lassen sich nur über Verkaufsangebote handeln, weil sie
nicht austauschbar sind.

## Handel im Spiel

`src/server/market/trade.ts` verbindet Markt, Reisen und Lager. Kaufen, liefern und an die Station
verkaufen kann nur, wer mit einem Schiff im System der Station liegt. Beteiligt sind die Frachträume der dort liegenden Schiffe und,
falls das erste Schiff dabei ist, das persönliche Inventar. Bewohnte Systeme erhalten beim ersten
Anlegen eine NPC-Handelsstation. Das zählt nicht als Entdeckung des Systems.

| Methode und Pfad                    | Zweck                                                                      |
| ----------------------------------- | -------------------------------------------------------------------------- |
| `GET /api/market`                   | Guthaben, erreichbare Stationen mit Preisen und Angeboten, eigene Angebote |
| `POST /api/market/station-sale`     | Ware an die NPC-Station verkaufen                                          |
| `POST /api/market/station-purchase` | Ware bei der NPC-Station kaufen                                            |
| `POST /api/market/offers`           | Ware anderen Spielern zum eigenen Preis anbieten                           |
| `POST /api/market/purchase`         | Angebot ganz oder teilweise kaufen                                         |
| `POST /api/market/offers/cancel`    | Angebot vor Ort zurückziehen                                               |
| `POST /api/market/requests`         | Kaufgesuch einstellen und Betrag reservieren                               |
| `POST /api/market/requests/fulfil`  | Ware an ein Kaufgesuch liefern                                             |
| `POST /api/market/requests/collect` | Gelieferte Ware vor Ort abholen                                            |
| `POST /api/market/requests/cancel`  | Kaufgesuch zurückziehen                                                    |
| `POST /api/market/offers/price`     | Preis eines eigenen Angebots ändern                                        |
| `POST /api/market/shops/rename`     | Eigenen Shop umbenennen                                                    |
| `POST /api/market/storage/open`     | Eigenes Stationslager eröffnen                                             |
| `POST /api/market/storage/expand`   | Stationslager erweitern, `expansions` nennt den bisherigen Ausbau          |
| `POST /api/market/storage/move`     | Ware vor Ort zwischen Schiff und Stationslager umlagern                    |
| `GET /api/market/remote`            | Markt eines entfernten Systems mit `systemId`, `x`, `y`, `z` ansehen       |
| `GET /api/trades`                   | Mögliche Handelspartner und eigene Tauschvorschläge                        |
| `POST /api/trades`                  | Tausch vorschlagen                                                         |
| `POST /api/trades/accept`           | Vorschlag annehmen                                                         |
| `POST /api/trades/refuse`           | Vorschlag ablehnen oder zurückziehen                                       |

Alle Aufrufe benötigen eine Sitzung, schreibende zusätzlich CSRF-Token und `idempotencyKey` mit
höchstens 36 Zeichen. Beträge werden als Text in kleinsten Einheiten übertragen.

## Eigene Shops und Stationslager

Ein Shop entsteht mit dem ersten Angebot, Kaufgesuch oder Lager an einer Station. Die Handelsseite zeigt
alle Shops eines Spielers mit Entfernung, Angeboten und Kaufgesuchen.

An NPC-Stationen kann jeder Spieler ein eigenes Lager eröffnen (`stores.ts`, Tabelle `station_storages`).
Eröffnung und Ausbau kosten einmalig Geld, eine laufende Miete gibt es nicht. Mit Lager lässt sich der Shop
von überall verwalten: anbieten, zurückziehen, Kaufgesuche einstellen und Lieferungen einlagern. Ware
zwischen Schiff und Lager bewegt nur, wer vor Ort ist.

Beim Kauf sendet der Client den angezeigten Preis mit. Hat der Verkäufer ihn inzwischen geändert, bricht
der Kauf mit `PRICE_CHANGED` ab. Der gebuchte Preis stammt immer aus dem gespeicherten Angebot.

## Stationsgebühr

NPC-Stationen behalten von Verkäufen zwischen Spielern einen Anteil, den der Verkäufer trägt. Er hängt
vom Ruf des Verkäufers bei der Fraktion des Gebiets ab: 1 % verbündet, 2 % freundlich, 3 % neutral, 5 %
unfreundlich, 8 % feindlich. Direkthandel ist gebührenfrei. `market_transactions` hält die Gebühr fest.

## Direkthandel

`direct.ts` tauscht zwischen zwei Spielern, deren Schiffe im selben System liegen. Jede Seite gibt höchstens
eine Warenart, dazu zahlt höchstens eine Seite Geld. Ein Vorschlag gilt eine Stunde und reserviert nichts.
Bei der Annahme sperrt der Server beide Spieler, prüft Ort, Ware, Platz und Guthaben erneut und bucht
alles in einer Transaktion. Blockierte Spieler können einander nichts vorschlagen.

## Benachrichtigungen

Spieler erfahren von verkauften Angeboten (`market.sold`), Lieferungen (`market.delivered`) und von neuen,
angenommenen oder abgelehnten Tauschvorschlägen (`trade.*`).

## Märkte in Basen

Ein [Handelsmodul](bases.md) öffnet einen weiteren Markt im System. Dort legt der Betreiber die Gebühr fest
und erhält sie. An Stationen der Handelsliga gilt die halbe Gebühr, siehe [Fraktionen](factions.md).

## Markt in der Ferne

Von der Systemansicht führt „Markt ansehen“ zum Markt dieses einen Systems, mit Preisen, Angeboten,
Standort und Entfernung. Eine Suche über mehrere Systeme gibt es bewusst nicht.

## Vorläufige Annahmen

Startguthaben (1.000 Credits), Ankaufspreise und Preisspanne je Station stehen zentral in
`tradeConfig`, Lagergröße und Lagerpreise in `stationStorageConfig`, die Grenzen des Direkthandels in
`directTradeConfig`. Sie sind keine Entscheidung aus Abschnitt 23 der Roadmap und dort weiterhin offen.
Das Geld stammt aus einem Treasury-Konto mit fester Geldmenge. Jede Auszahlung ist eine doppelte
Buchung, sodass die Gesamtmenge konstant bleibt. Preise und Vorräte der
Stationen beschreibt [Regionale Wirtschaft](regional-economy.md).

## Ganze Ladung, Gewinn und Handelsbuch

„Alles verkaufen“ gibt alle Waren ab, die die Station ankauft, Stapel für Stapel mit fallendem Preis
(`POST /api/market/station-sale/all`). Ware der Crew bleibt an Bord. Ändert sich der Preis dazwischen, endet der Verkauf
an dieser Stelle.

`goods_costs` hält je Besitzer und Ware den durchschnittlichen Einkaufspreis. Verbrauchte Ware zählt nicht mehr mit,
selbst abgebaute und hergestellte hat keinen Einkaufspreis und damit keinen Gewinn. Das Handelsbuch
(`GET /api/market/book`) zeigt die Preise besuchter Stationen vom Stand des letzten Besuchs und die eigenen Geschäfte.
`GET /api/market/history` liefert den Preisverlauf der Station, an der ein Schiff liegt.

## Transporte für Mitspieler

Auf der Seite „Missionen“ schicken Spieler Ware an eine Station, die sie schon besucht haben. Ware und Lohn verwahrt die
Station. Wer den Transport annimmt, hinterlegt das Pfand und lädt versiegelte Fracht (`contract.cargo`), die sich weder
öffnen noch verkaufen lässt.

- **Lieferung:** Der Bote bekommt Lohn und Pfand, die Ware wartet am Ziel auf den Absender. Das gilt auch verspätet.
- **Rückgabe:** An der Startstation kann der Bote die Fracht zurückgeben, der Transport ist dann wieder offen.
- **Verlust:** Der Bote kann ihn jederzeit melden, der Absender nach Ablauf der Frist. Lohn und Pfand gehen an den
  Absender, die Ware ist weg.
- **Rücknahme:** Solange niemand angenommen hat, holt der Absender Ware und Lohn an der Startstation zurück.

Beim Löschen eines Kontos bekommt ein Bote, der unterwegs ist, sofort Lohn und Pfand. Fracht, die der Gelöschte fuhr,
wartet wieder an der Startstation. Die Grenzen stehen in `contractConfig`.

## Noch nicht enthalten

- Shops und Stationslager für Crews.
