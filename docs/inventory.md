# Spielerinventar und Schiffslager

Jeder Spieler besitzt ein persönliches Inventar und je Schiff einen Frachtraum. Der Server legt
beide beim ersten Abruf an. Welche Schiffe berücksichtigt werden, bestimmt ausschließlich der
serverseitige Schiffszustand. Zugriff auf Frachträume erhält nur der Eigentümer des Schiffs.

## HTTP-Schnittstelle

| Methode und Pfad                | Zweck                                                              |
| ------------------------------- | ------------------------------------------------------------------ |
| `GET /api/inventory`            | Eigene Lager mit Beständen und Kapazitäten                         |
| `POST /api/inventory/transfer`  | Menge aus einem Stapel in ein anderes eigenes Lager verschieben    |
| `POST /api/inventory/split`     | Stapel innerhalb eines Lagers teilen                               |
| `POST /api/inventory/expansion` | Persönliches Inventar erweitern; `units` nennt die bisherige Größe |

Schreibende Aufrufe benötigen Sitzung, CSRF-Token und einen `idempotencyKey` mit 8 bis 64 Zeichen. Die Erweiterung kommt ohne
Schlüssel aus, weil die genannte Größe eine Wiederholung erkennt.
Schlüssel gelten je Spieler. Eine Wiederholung mit demselben Schlüssel führt die Aktion nicht
erneut aus. Kapazität, Besitz und Menge prüft immer der Server.

## Kapazitäten

Die Werte stehen zentral in `src/server/inventory/storage.ts` und sind vorläufig, bis Abschnitt 23
der Roadmap die Lagerkapazitäten festlegt: Eine Frachteinheit fasst 1 t und 1 m³, das persönliche
Inventar 10 Einheiten. `cargoUsed` in `GET /api/ships` wird aus dem tatsächlichen Bestand berechnet.

Zwischen zwei Schiffen lässt sich nur verschieben, wenn beide im selben System liegen. Näheres steht
in [Reisen](travel.md).

Lager an Stationen beschreibt [Stationsmärkte](market.md), Lager in eigenen Basen
[Planeten und Basen](bases.md) und das gemeinsame Lager [Crews](crews.md).

Eine Frachteinheit fasst 1.000 kg und 1.000 Liter, der knappere Wert zählt. Teure Waren brauchen mehr Platz als billige.
Gewicht und Rauminhalt stehen in `src/server/inventory/sizes.ts` und sind im Adminbereich einstellbar. Ein Lager, das
dadurch zu voll ist, behält alles, nimmt aber nichts Neues auf.

## Persönliches Inventar erweitern

Liegt ein Schiff an einer Station, lässt sich das persönliche Inventar bis zu sechsmal um je 5 Einheiten erweitern. Die
erste Erweiterung kostet 500 Credits, jede weitere 500 Credits mehr als die vorige.

## Bedienung

Gegenstände lassen sich einzeln mit frei wählbarer Menge verschieben, auf ein anderes Lager ziehen oder gesammelt
auswählen. Mit einem Kategoriefilter wählt „Alle angezeigten auswählen“ eine ganze Kategorie. Passt nicht alles, wandert
so viel wie möglich ins Ziel, der Rest bleibt liegen.
