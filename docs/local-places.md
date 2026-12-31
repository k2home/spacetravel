# Monde, lokale Orte und Landestellen

## Navigationsmodell

Die Navigation hat drei Ebenen. Jede führt zur nächsten und wieder zurück.

| Ebene | Ansicht | Bewegung |
| --- | --- | --- |
| Galaxie | Sternkarte | [Reise](travel.md) zwischen Systemen mit Zeit, Treibstoff und Risiko |
| System | Systemkarte und Listen | Flug zwischen Orten, sofort und kostenlos |
| Ort | Oberfläche eines Planeten oder Monds | Landen, Umgebung erkunden, bauen |

Ein **Ort** ist die Handelsstation, der Orbit eines Planeten oder Monds, eine Landestelle oder ein besonderer
Ort wie ein Wrack. Orte haben feste Kennungen (`src/server/world/places.ts`). Außer der Station sind sie erst
bekannt, wenn das System erkundet ist.

- Jede Reise kann im Zielsystem an einem bestimmten Ort enden. Das gilt für Schiffe und Flotten, auch bei Routen
  mit Zwischenzielen und nach einer Kursänderung.
- Mit der Abreise verlässt das Schiff seinen Ort. Ohne gewählten Ort ist es nur „im System“.
- Während Abbau oder Herstellung an der Station bleibt ein Schiff, wo es ist.
- Handel, Abbau und Bau verlangen weiterhin nur ein Schiff im System, nicht an einem bestimmten Ort.

`ship_positions.place` hält den Ort, `heading` das Ziel der laufenden Reise. Zwei Trigger setzen beides bei
Abreise und Ankunft, damit alle Reisewege dieselbe Regel verwenden.

## Monde

Monde entstehen in `src/server/world/moons.ts` allein aus der Kennung ihres Planeten. Der Sektorgenerator und
bereits gespeicherte Sektoren bleiben unverändert. Eine veröffentlichte Mondversion darf sich nie ändern, weil
Besitz und Basen auf die Kennungen verweisen.

- Gasriesen haben ein bis drei Monde, andere Planeten bis zu zwei. Monde bestehen aus Gestein oder Eis.
- Sie werden wie Planeten [beansprucht](bases.md), jeder Mond hat genau einen eigenen Besitzer.
- Gebühr, Förderung und Größe der [Vorkommen](mining.md) sind halb so groß wie bei einem Planeten.
- Ein Mond hat höchstens zwei Landestellen und einen Bauplatz im Orbit.

## Landestellen

Auf der Oberfläche wählt man eine Landestelle, landet mit einem Schiff aus dem System und erkundet die Umgebung.
Dafür muss das System selbst gescannt sein. Jeder Spieler findet an jeder Landestelle einmal etwas, abhängig vom
Gelände und selten ein Artefakt. Jede Landestelle ist zugleich ein Bauplatz. Besitzer kommen von dort direkt zum
Bau einer Basis.

## HTTP-Schnittstelle

| Aufruf | Zweck |
| --- | --- |
| `POST /api/navigation/start` | nimmt zusätzlich `placeId` für den Ort im Zielsystem |
| `POST /api/navigation/place` | Schiff oder Flotte im System zu `placeId` bewegen |
| `GET /api/exploration/ground` | eigene Schiffe, Besitz, Landestellen und Funde eines Planeten oder Monds |
| `POST /api/exploration/zone` | Umgebung einer Landestelle erkunden |

## Vorläufige Annahmen

Anzahl und Werte der Monde, kostenlose sofortige Flüge im System sowie die Funde gelten, bis Abschnitt 23 der
Roadmap sie festlegt.
