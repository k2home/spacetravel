# Planeten und Basen

Alles hier gilt auch für [Monde](local-places.md), dort mit halber Gebühr und halber Förderung.

Spieler beanspruchen freie Planeten und bauen dort Basen, die auch während ihrer Abwesenheit Rohstoffe fördern.
Regeln und Werte stehen zentral in `src/server/bases/rules.ts` und sind vorläufig (Roadmap, Abschnitt 23).

## Planet beanspruchen

1. Ein Schiff steht im System. Unbewohnte Systeme müssen vorher gescannt sein.
2. Im Frachtraum liegt eine Besitzbake. Sie wird in der Werkstatt hergestellt.
3. Der Start verbraucht die Bake und kostet eine Gebühr, die vom Planetentyp abhängt.
4. Der Planet ist zehn Minuten **reserviert**. So lange muss das Schiff im System bleiben.
5. Danach gehört er dem Spieler dauerhaft. Es gibt keine Besitzgebühr und keinen Verfall.

Verlässt das Schiff das System vorher, endet die Reservierung. Die Gebühr kommt zurück, die Bake ist verloren.
Jeder Spieler hat höchstens eine Reservierung gleichzeitig, damit niemand Planeten blockiert.

## Bauen

- Ein Planet hat je Landezone einen Bauplatz am Boden und dazu einen im Orbit.
- Material kommt aus dem Frachtraum eines Schiffs im System, die Baukosten vom Konto.
- Jede Basis beginnt mit dem Kernmodul und trägt bis zu sechs weitere Module, die nacheinander gebaut werden.

| Modul        | Wirkung                                         |
| ------------ | ----------------------------------------------- |
| Kernmodul    | kleines Lager                                   |
| Lagermodul   | mehr Kapazität                                  |
| Förderanlage | fördert stündlich den Rohstoff des Planetentyps |
| Fabrik       | stellt Waren aus dem Lager der Basis her        |
| Labor        | erforscht Technologien, nur in Basen einer Crew |

Ab der fünften Stufe der eigenen [Forschung](research.md) trägt jede Basis weitere Module (Bautechnik), und Planeten
bekommen weitere Bauplätze im Orbit (Geologie). Bei Crew-Basen zählt nur die Forschung der Crew.

Eine Checkliste auf der Seite der Basen führt zur ersten eigenen Basis, bis ihre Förderanlage fertig ist. Die
Planetenoberfläche zeigt alle Basen als Zeichnung mit Besitzer und Modulen, auch fremde.

### Besondere Planeten

| Planet                | Wirkung auf Basen                            |
| --------------------- | -------------------------------------------- |
| Vulkanwelt            | Förderanlagen liefern das 1,5-Fache          |
| Ringplanet            | 1,5-facher Lagerplatz                        |
| Kristallwelt          | Fabriken brauchen 75 % der Zeit              |
| Lebenswelt mit Ruinen | halbe Betriebskosten für Anlagen und Fabriken |

Die Werte stehen in `src/server/world/traits.ts`. Ändert sich der Lagerplatz, gilt das für bestehende Basen ab dem
nächsten fertigen oder abgerissenen Modul.

Fertige Module außer dem Kernmodul lassen sich abreißen. Ihr Material ist verloren. Ein Lagermodul bleibt, solange
sein Platz gebraucht wird, eine Fabrik, solange sie arbeitet, und ein Labor,
solange dort geforscht wird. [Forschung und Personal](crew-development.md) der Crew beschleunigen Bau und Fabriken
und erhöhen die Förderung.

## Betrieb

Gefördert wird in vollen Stunden. Eine neue Anlage zählt ab der ersten vollen Stunde nach ihrer Fertigstellung.
Betriebskosten für Energie, Personal und Verbrauchsmaterial fallen nur an, während eine Anlage fördert. Bei
leerem Konto oder vollem Lager ruht sie, ausgefallene Stunden werden nicht nachgeholt. Der Besitz bleibt in
jedem Fall erhalten. Spieler können die Förderung auch selbst anhalten.

Waren lassen sich nur ein- und ausladen, wenn ein Schiff im System steht. Die allgemeine Inventar-API lehnt
Zugriffe auf Basislager ab.

## Herstellung

Eine Fabrik nutzt dieselben Rezepte wie eine Station (siehe [Herstellung](crafting.md)). Material kommt aus dem
Lager der Basis, fertige Waren gehen dorthin zurück. Ein Schiff muss nicht vor Ort sein. Jede Fabrik bearbeitet
einen Auftrag. Die Betriebskosten richten sich nach der Dauer und werden beim Start bezahlt. Ist das Lager voll,
wartet der Rest, bis Platz ist.

## Basen einer Crew

Mitglieder mit dem Recht `bases_build` beanspruchen Planeten für die Crew und bauen dort. Die Crew-Kasse bezahlt
Gebühr, Bau und Betrieb. Besitzbake und Material kommen aus dem Schiff des Mitglieds und gehen an die Crew über.

| Recht           | Erlaubt                                             |
| --------------- | --------------------------------------------------- |
| `bases_build`   | beanspruchen, bauen, ausbauen, abreißen, umbenennen |
| `bases_operate` | Förderung steuern, Waren herstellen                 |
| `storage_goods` | Waren ein- und ausladen, wie im Crew-Lager          |
| `storage_log`   | Lagerbewegungen sehen, auch die der Basen           |

Alle Mitglieder sehen Standorte, Bestand und Betriebskosten und erhalten die Mitteilungen. Austritt und
Ausschluss ändern nichts am Besitz. Eine Crew hat ebenfalls höchstens eine Reservierung gleichzeitig, unabhängig
von denen ihrer Mitglieder.

Bei der Auflösung verkauft das Spiel alle Planeten und Basen unter ihrem Aufwand, dazu die eingelagerten Waren.
Der Erlös wird mit der Kasse verteilt, die Planeten sind wieder frei. Offene Reservierungen erstatten die volle
Gebühr, laufende Aufträge der Fabriken den Wert ihres Materials. Die Bewertung steht in `src/server/bases/sale.ts`.

## Handelsmodul

Jede Basis kann ein Handelsmodul erhalten. Sobald es fertig ist, öffnet ein Markt mit dem Namen der Basis.
Alle Spieler mit einem Schiff im System handeln dort untereinander mit Verkaufs- und Kaufangeboten. Der
Markt kauft und verkauft selbst nichts und bietet weder Lager noch Reparatur.

Der Besitzer behält von Verkäufen anderer eine Gebühr, zu Beginn 3 %. Er stellt sie zwischen 0 und 10 %
ein und zahlt sie bei eigenen Verkäufen nicht. Bei einer Crew geht sie in die Crew-Kasse; ändern darf sie,
wer Basen betreiben darf. Fällt das Modul weg, schließt der Markt. Verkäufer holen offene Waren dann
weiterhin ab.

## Schnittstellen

| Route                                 | Zweck                                                   |
| ------------------------------------- | ------------------------------------------------------- |
| `GET /api/bases`                      | eigene Planeten und Basen, Planeten in der Nähe, Kosten |
| `POST /api/bases/claim`               | Planet reservieren, mit `forCrew` für die Crew          |
| `POST /api/bases/build`, `extend`     | Basis oder Modul bauen                                  |
| `POST /api/bases/operate`, `rename`   | Förderung schalten, Basis umbenennen                    |
| `POST /api/bases/produce`, `demolish` | Waren herstellen, Modul abreißen                        |
| `GET /api/bases/on-planet`            | Alle Basen auf einem Planeten, Parameter `planetId`     |
| `POST /api/bases/store`, `take`       | Waren ein- und ausladen                                 |
| `POST /api/bases/market`              | Marktgebühr festlegen, in Hundertstel Prozent           |

## Konsistenz

- Eindeutige Schlüssel je Planet und Bauplatz lassen bei gleichzeitigen Anfragen genau eine gewinnen.
- Wiederholte Anfragen kosten nichts zusätzlich.
- Zeitpunkte liegen in der Datenbank. Ein Hintergrundjob und jeder Aufruf der Übersicht rechnen ab, auch nach
  einem Neustart und ohne doppelte Buchung.

Geschütztürme und Wachen beschreibt [Angriffe auf Basen und Verteidigung](base-defense.md).

## Offen

- Abriss ganzer Basen und Übertragung.
- Laufende Betriebskosten erscheinen auf der Seite der Basen, aber nicht einzeln im Kassenbuch der Crew.
