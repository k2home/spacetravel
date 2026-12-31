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

## Schiffsklassen und Plätze

| Klasse | Preis | Frachteinheiten | Tank | Hülle / Schilde | Tempo | Sparsamkeit | Abbau | Weitere Plätze |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Aufklärer | 2.000 | 20 | 100 | 100 / 100 | +15 % | +15 % | – | – |
| Kurier | 6.000 | 32 | 120 | 120 / 100 | – | – | – | – |
| Bergbauschiff | 9.000 | 48 | 110 | 140 / 90 | −10 % | – | +40 % | Zusatzplatz |
| Forschungsschiff | 12.000 | 24 | 180 | 110 / 120 | +10 % | +20 % | – | Zusatzplatz |
| Frachter | 15.000 | 100 | 160 | 180 / 110 | −20 % | −10 % | – | Zusatzplatz |
| Fregatte | 18.000 | 28 | 130 | 160 / 160 | −5 % | −15 % | – | Zusatz- und Waffenplatz |

- Die Werte stehen in `shipConfig` und sind im Adminbereich einstellbar.
- Das Forschungsschiff hat den Tiefenscanner eingebaut (`hasDeepScanner`).
- Zweite Plätze heißen `utility2` und `weapon2`. Module mit Werten dürfen doppelt eingebaut sein und
  wirken zusammen. Module ohne Werte, etwa der Bergbaulaser, gibt es je Schiff nur einmal.
- Bei zwei Waffen zählt gegen Schwächen und Widerstände der Gegner der Durchschnitt.

## Gespeicherte Ausrüstungen und Lackierung

- Ein Set merkt sich die Module eines Schiffs unter einem Namen. Derselbe Name ersetzt das ältere Set.
  Es passt auf jedes Schiff derselben Klasse; je Spieler sind 30 möglich.
- Ein Set wird vollständig eingebaut oder gar nicht. Fehlende Module müssen im Frachtraum liegen, die
  Seite nennt sie vorher. An Crew-Schiffen lassen sich Sets nur speichern.
- Farben und Muster sind kostenlos und ändern keine Werte. Der Browser zeichnet sie, ebenso die
  eingebauten Module. Die Liste steht in `src/shared/paint.ts`.

## HTTP-Schnittstelle

| Methode und Pfad | Zweck |
| --- | --- |
| `GET /api/shipyard` | Guthaben, Schiffspreise, liegende Schiffe, eingelagerte Module |
| `POST /api/shipyard/ships` | Schiff mit `deliveryShipId`, `shipClass`, `name` kaufen |
| `POST /api/shipyard/ships/sale` | Schiff `shipId` verkaufen |
| `POST /api/shipyard/modules` | Modul mit `shipId`, `moduleId` kaufen |
| `PUT /api/ships/modules` | Modul einbauen oder tauschen, auf Wunsch in `slot` |
| `GET /api/ships/loadouts` | Gespeicherte Ausrüstungen |
| `POST /api/ships/loadouts` | Module von `shipId` unter `name` speichern |
| `DELETE /api/ships/loadouts` | Set `loadoutId` löschen |
| `POST /api/ships/loadouts/apply` | Set `loadoutId` in `shipId` einbauen |
| `PUT /api/ships/paint` | Schiff mit `colour` und `pattern` lackieren |
| `DELETE /api/ships/modules` | Modul aus `slot` ausbauen |
| `GET /api/ships/configurations?shipId=` | Bisherige Ausstattungen eines eigenen Schiffs |

Jede Änderung der Module erzeugt eine neue Version in `ship_configurations`. Das übernehmen Datenbanktrigger, damit kein
Weg der Änderung fehlt. Die Schiffsseite zeigt die letzten 50 unter „Umbauten“.

## Vorläufige Annahmen

Schiffspreise stehen in `src/server/ships/shipyard.ts`,
Modulpreise in `shipModules`. Der Verkauf bringt die Hälfte des Kaufpreises (`resaleShare`). Alle
sind Annahmen, bis Abschnitt 23 der Roadmap sie festlegt. Jede Handelsstation dient bis zur
Einführung eigener Werften auch als Werft.

## Noch nicht enthalten

- Verkauf an andere Spieler und Bauzeiten.

Wartung und Betriebskosten beschreibt [Betrieb und Verlust von Schiffen](ship-care.md).
