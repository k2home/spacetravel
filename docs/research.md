# Forschung und Baupläne

Spieler erforschen eigene Themen und lernen besondere Rezepte. Alle Werte stehen in
`src/server/research/network.ts` und `src/server/crafting/blueprints.ts`.

## Eigene Forschung

| Thema | Bereich | Voraussetzung | Wirkung je Stufe |
| --- | --- | --- | --- |
| Werkstoffkunde | Produktion | keine | Herstellung 5 % schneller |
| Präzisionsfertigung | Produktion | Werkstoffkunde 1 | +3 % fein, +1 % meisterhaft |
| Bautechnik | Produktion | Werkstoffkunde 2 | Basen 5 % schneller fertig |
| Geologie | Rohstoffe | keine | Förderanlagen +5 % |
| Abbautechnik | Rohstoffe | Geologie 1 | Schiffe bauen 5 % mehr ab |
| Kartografie | Erkundung | keine | Erkundungsdaten +5 % |

- Eine letzte Stufe gibt es nicht. Kosten und Dauer steigen mit jeder Stufe.
- Je Spieler läuft ein Thema. Credits kommen vom Konto, Material aus dem Frachtraum eines Schiffs.
- Ein Schwerpunkt verkürzt die Forschung im gewählten Bereich um 25 % und verlängert sie in den
  anderen um 25 %. Er lässt sich ändern, solange nichts läuft.
- Eigene Stufen kommen zu denen der [Crew](crew-development.md) hinzu und bleiben beim Austritt erhalten.

### Meilensteine

Jede fünfte Stufe schaltet etwas frei. Die Wirkungen addieren sich mit jedem weiteren Meilenstein.

| Thema | Je Meilenstein |
| --- | --- |
| Werkstoffkunde | ein weiterer Auftrag in der Warteschlange je Schiff |
| Präzisionsfertigung | fünf weitere Durchläufe je Auftrag im Schiff |
| Bautechnik | ein weiteres Modul je eigener Basis |
| Geologie | ein weiterer Bauplatz im Orbit je eigenem Planeten |
| Abbautechnik | Abbau ohne passendes Modul mit 50 % Tempo, ab dem zweiten mit vollem Tempo |
| Kartografie | Tiefenscans ohne Tiefenscanner, nur der erste Meilenstein zählt |

Es zählt die eigene Forschung, nicht die der Crew. Für Crew-Basen zählen Bautechnik und Geologie der Crew. Die
Werte stehen in `researchConfig.milestones` und sind im Adminbereich einstellbar.

## Baupläne

| Seltenheit | Rezept | Herkunft |
| --- | --- | --- |
| selten | feine Module | Stationen, gefährliche Missionen, Anomalien |
| sehr selten | meisterhafte Module | Stationen ab Ruf 100, gefährliche Missionen, Anomalien |
| einzigartige Variante | Phantomantrieb, Ägis-Schild | gefährliche Missionen, Anomalien |

Baupläne sind normale Gegenstände und damit handelbar. Beim Lernen wird einer verbraucht, das Rezept
bleibt dauerhaft bekannt. Die Angebote einer Station folgen aus ihrem System. Eine gefährliche Mission
bringt mit 15 % einen Bauplan, eine Anomalie mit 10 %. Meisterhafte und einzigartige Module brauchen
zusätzlich unbekannte Artefakte.

## HTTP-Schnittstelle

| Methode und Pfad | Zweck |
| --- | --- |
| `GET /api/research` | Forschung, Baupläne und Angebote |
| `POST /api/research/start` | Thema mit `technology` und `shipId` erforschen |
| `POST /api/research/focus` | Schwerpunkt mit `branch` wählen |
| `POST /api/research/blueprints/learn` | Bauplan mit `shipId` und `recipeId` lernen |
| `POST /api/research/blueprints/purchase` | Bauplan an der Station kaufen |

Alle Befehle benötigen ein CSRF-Token, Forschung und Kauf zusätzlich einen `idempotencyKey`.

**Vorläufige Annahme (noch zu bestätigen):** Themen, Kosten, Chancen, Preise und nötiger Ruf.
