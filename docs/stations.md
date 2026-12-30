# Raumstationen und Außenposten

## Stationskern (erster Umsetzungsschritt)

Migration `0005_stations.sql` ergänzt persistente Stationsinstanzen, die genau einem bereits
materialisierten Sternensystem zugeordnet sind. Stationen besitzen einen Namen, einen Typ
(Orbitalstation, planetare Station, Außenposten oder Werft), einen Betreiber (NPC, Fraktion,
Spieler oder Crew) und einen Betriebsstatus.

Dienste werden separat und eindeutig je Station gespeichert. Der erste Katalog umfasst Handel,
Lagerung, Reparatur, Betankung, Crafting und Werftdienste. Nur aktive Dienste einer betriebsfähigen
Station werden über die Lese-API ausgegeben. Stations- und Dienständerungen erfolgen gemeinsam in
einer Datenbanktransaktion.

Die öffentliche API stellt Stationslisten je Sternensystem sowie Stationsdetails bereit:

- `GET /api/world/systems/stations?systemId=<id>`
- `GET /api/stations/detail?id=<uuid>`

Das ist bewusst nur das Persistenz- und Lesefundament. Noch nicht enthalten sind Landezonen,
Stationskarten/Visualisierung, Bau- und Platzierungsregeln, Eigentumswechsel, Gebühren,
Spieler-Shops, Produktion oder die Laufzeitverwaltung von Stationsdiensten. Diese Funktionen
bleiben offene Roadmap-Arbeit und benötigen eigene Berechtigungs-, Inventar- und
Wirtschaftstransaktionen.
