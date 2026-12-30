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

`src/server/market/trade.ts` verbindet Markt, Reisen und Lager. Handeln kann nur, wer mit einem
Schiff im System der Station liegt. Beteiligt sind die Frachträume der dort liegenden Schiffe und,
falls das erste Schiff dabei ist, das persönliche Inventar. Bewohnte Systeme erhalten beim ersten
Anlegen eine NPC-Handelsstation. Das zählt nicht als Entdeckung des Systems.

| Methode und Pfad | Zweck |
| --- | --- |
| `GET /api/market` | Guthaben, erreichbare Stationen mit Preisen und Angeboten, eigene Angebote |
| `POST /api/market/station-sale` | Ware an die NPC-Station verkaufen |
| `POST /api/market/offers` | Ware anderen Spielern zum eigenen Preis anbieten |
| `POST /api/market/purchase` | Angebot ganz oder teilweise kaufen |
| `POST /api/market/offers/cancel` | Angebot vor Ort zurückziehen |
| `POST /api/market/requests` | Kaufgesuch einstellen und Betrag reservieren |
| `POST /api/market/requests/fulfil` | Ware an ein Kaufgesuch liefern |
| `POST /api/market/requests/collect` | Gelieferte Ware vor Ort abholen |
| `POST /api/market/requests/cancel` | Kaufgesuch zurückziehen |

Alle Aufrufe benötigen eine Sitzung, schreibende zusätzlich CSRF-Token und `idempotencyKey` mit
höchstens 36 Zeichen. Beträge werden als Text in kleinsten Einheiten übertragen.

## Vorläufige Annahmen

Startguthaben (1.000 Credits), Ankaufspreise und Preisspanne je Station stehen zentral in
`tradeConfig`. Sie sind keine Entscheidung aus Abschnitt 23 der Roadmap und dort weiterhin offen.
Das Geld stammt aus einem Treasury-Konto mit fester Geldmenge. Jede Auszahlung ist eine doppelte
Buchung, sodass die Gesamtmenge konstant bleibt. Stationen kaufen unbegrenzt zu festen Preisen.

## Noch nicht enthalten

- Benachrichtigung über Lieferungen und verkaufte Angebote.
- Shop-Miete, Standgebühren, Steuern und stationsabhängige Gebühren.
- Dynamische Preise und Preisempfehlungen aus regionaler Nachfrage und Konkurrenz.
- Verkauf von Waren durch NPC-Stationen, Fraktionsmärkte und Marktproduktion.
- Direkthandel zwischen Spielern außerhalb von Stationsangeboten.
