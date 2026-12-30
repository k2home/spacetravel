# Stationsmärkte und Verkaufsangebote

## Stationsgebundene Shops

Ein Shop gehört genau einer Station und einem Spieler oder einer Crew. Er kann nur an einer
betriebsfähigen Station mit aktiviertem Handelsdienst angelegt werden. Angebote werden immer
einer solchen Station zugeordnet; die Abfrage liefert nur offene Angebote dieses Stationsmarkts.
Es gibt keine zentrale galaktische Handelssuche.

## Verkaufsangebote und Waren-Escrow

Ein Verkaufsangebot enthält genau eine Warenart, eine frei wählbare Menge und einen vom Verkäufer
festgelegten Preis in kleinsten Einheiten einer Währung. Beim Einstellen werden die angebotenen
Gegenstände atomar aus dem Verkäuferinventar entfernt und in einem unveränderlichen
Angebots-Escrow reserviert. Sie können damit nicht parallel anderweitig ausgegeben werden.

Ein Kauf sperrt das Angebot, das Käuferinventar und beide Geldkonten. In derselben PostgreSQL-
Transaktion werden Kapazität geprüft, Gegenstände dem Käuferinventar hinzugefügt, Geld belastet
und gutgeschrieben, unveränderliche doppelte Ledger-Buchungen geschrieben und die Restmenge
aktualisiert. Idempotenzschlüssel schützen vor doppelten Käufen. Ein Abbruch gibt die verbliebenen
Escrow-Gegenstände atomar an ein berechtigtes Inventar zurück.

Der Preis wird beim Kauf ausschließlich aus dem gespeicherten Angebot gelesen; ein vom Client
übermittelter Preis wird nicht akzeptiert. Mengen, Kontostände, Inventarzugriff und Stationsstatus
werden serverseitig geprüft.

## Noch nicht enthalten

- Kaufgesuche (Buy Offers) und deren Geld-Escrow.
- Shop-Miete, Standgebühren, Steuern und stationsabhängige Gebühren.
- Öffentliche HTTP-Endpunkte und Marktoberflächen im Client.
- Entfernung, dynamische Preisempfehlungen, regionale Nachfrage und Konkurrenzpreise.
- NPC-/Fraktionsmärkte, Marktproduktion und Offline-Zeitfortschritt.
- Direkthandel zwischen Spielern außerhalb von Stationsangeboten.
