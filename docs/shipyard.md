# Schiffe, Module und Werft

Spieler kaufen Schiffe und Module mit Credits, sobald ein eigenes Schiff an einer Handelsstation
liegt. Ein neues Schiff erscheint in diesem System. Module werden in den Frachtraum des gewählten
Schiffs geliefert und lassen sich von dort ein- und ausbauen.

## Regeln

- Kauf, Lieferung und Buchung laufen in einer Transaktion. Der `idempotencyKey` verhindert doppelte
  Käufe; das Geld geht an das Treasury-Konto.
- Ein ausgebautes oder ersetztes Modul landet im Frachtraum. Fehlt dort Platz, bleibt alles
  unverändert.
- Bergbaulaser und Gassammler sind kostenlose Grundausstattung. Sie werden nicht eingelagert und
  können deshalb nicht verkauft werden.
- Umbauten sind während einer Reise nicht möglich. Laufender Abbau wird vor dem Umbau abgerechnet.
- `fitModule` in `src/server/ships/service.ts` leitet Schild, Energie und Frachtraum zentral ab.
  Antriebe wirken über die [Reiseberechnung](travel.md).

## HTTP-Schnittstelle

| Methode und Pfad | Zweck |
| --- | --- |
| `GET /api/shipyard` | Guthaben, Schiffspreise, liegende Schiffe, eingelagerte Module |
| `POST /api/shipyard/ships` | Schiff mit `deliveryShipId`, `shipClass`, `name` kaufen |
| `POST /api/shipyard/modules` | Modul mit `shipId`, `moduleId` kaufen |
| `PUT /api/ships/modules` | Modul einbauen oder tauschen |
| `DELETE /api/ships/modules` | Modul aus `slot` ausbauen |

## Vorläufige Annahmen

Schiffspreise (2.000, 6.000 und 18.000 Credits) stehen in `src/server/ships/shipyard.ts`,
Modulpreise in `shipModules`. Beide sind Annahmen, bis Abschnitt 23 der Roadmap sie festlegt. Jede
Handelsstation dient bis zur Einführung eigener Werften auch als Werft.

## Noch nicht enthalten

- Verkauf von Schiffen, Betriebskosten, Reparatur und Bauzeiten.
- Waffenmodule, Modulqualität, Herstellung und Forschung.
