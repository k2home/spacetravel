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
- Ein Schiff lässt sich mit seinen eingebauten Modulen an einer Handelsstation verkaufen. Der
  Frachtraum muss leer sein, Abbau und Reise beendet. Das letzte Schiff bleibt immer erhalten.
- Das persönliche Inventar reist mit dem ersten Schiff. Dieses ist nur verkäuflich, wenn das nächste
  Schiff im selben System liegt und das Inventar übernehmen kann.
- Eine Bordwerkstatt lässt sich nicht ausbauen, solange sie arbeitet. Während eines Auftrags ist auch
  der Verkauf des Schiffs gesperrt.
- Umbauten sind während einer Reise nicht möglich. Laufender Abbau wird vor dem Umbau abgerechnet.
- `fitModule` in `src/server/ships/service.ts` leitet Schild, Energie und Frachtraum zentral ab.
  Antriebe und Bordcomputer wirken über die [Reiseberechnung](travel.md).

## HTTP-Schnittstelle

| Methode und Pfad | Zweck |
| --- | --- |
| `GET /api/shipyard` | Guthaben, Schiffspreise, liegende Schiffe, eingelagerte Module |
| `POST /api/shipyard/ships` | Schiff mit `deliveryShipId`, `shipClass`, `name` kaufen |
| `POST /api/shipyard/ships/sale` | Schiff `shipId` verkaufen |
| `POST /api/shipyard/modules` | Modul mit `shipId`, `moduleId` kaufen |
| `PUT /api/ships/modules` | Modul einbauen oder tauschen |
| `DELETE /api/ships/modules` | Modul aus `slot` ausbauen |
| `GET /api/ships/configurations?shipId=` | Bisherige Ausstattungen eines eigenen Schiffs |

Jede Änderung der Module erzeugt eine neue Version in `ship_configurations`. Das übernehmen Datenbanktrigger, damit kein
Weg der Änderung fehlt. Die Schiffsseite zeigt die letzten 50 unter „Umbauten“.

## Vorläufige Annahmen

Schiffspreise (2.000, 6.000 und 18.000 Credits) stehen in `src/server/ships/shipyard.ts`,
Modulpreise in `shipModules`. Der Verkauf bringt die Hälfte des Kaufpreises (`resaleShare`). Alle
sind Annahmen, bis Abschnitt 23 der Roadmap sie festlegt. Jede Handelsstation dient bis zur
Einführung eigener Werften auch als Werft.

## Noch nicht enthalten

- Verkauf an andere Spieler und Bauzeiten.

Wartung und Betriebskosten beschreibt [Betrieb und Verlust von Schiffen](ship-care.md).
