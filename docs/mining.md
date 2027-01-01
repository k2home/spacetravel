# Rohstoffabbau

Schiffe mit passendem Modul bauen Rohstoffe automatisch über Zeit ab. Der Server berechnet den
Ertrag aus gespeicherten Zeitpunkten. Der Abbau läuft daher auch nach Logout oder Neustart weiter.

## Vorkommen

`src/server/resources/deposits.ts` leitet Vorkommen deterministisch aus Planet, Rohstoff und
galaktischer Region ab. Die Datenbank speichert nur den verbleibenden Bestand genutzter Vorkommen.
Alle Spieler teilen sich denselben Bestand. Er regeneriert sich gleichmäßig bis zur Kapazität.

| Rohstoff         | Planeten        | Modul        | Schwerpunkt             |
| ---------------- | --------------- | ------------ | ----------------------- |
| Eisenerz         | Gestein         | Bergbaulaser | Kern                    |
| Titanerz         | Gestein         | Bergbaulaser | Sternhaufen             |
| Wassereis        | Eis             | Bergbaulaser | dünn besiedelte Gebiete |
| Resonanzkristall | Eis, Gestein    | Bergbaulaser | dünn besiedelte Gebiete |
| Deuterium        | Gasriese, Ozean | Gassammler   | Spiralarm               |
| Helium-3         | Gasriese        | Gassammler   | dünn besiedelte Gebiete |

## Ablauf

Das Schiff muss sich im System befinden und darf nicht reisen. Der Ertrag geht direkt in den
Frachtraum. Der Abbau endet, wenn der Spieler ihn beendet, der Frachtraum voll ist, das Vorkommen
erschöpft ist oder das Modul fehlt. Während des Abbaus kann das Schiff keine Reise starten.
Mit Abbautechnik ab Stufe 5 geht der Abbau auch ohne Modul, zunächst mit halbem Tempo (siehe [Forschung](research.md)).
Abgerechnet wird minütlich im Hintergrund und bei jedem Abruf; angefangene Einheiten gehen dabei
nicht verloren.

Vor dem Start und während des Abbaus zeigt das Spiel, wann er von selbst endet, wie viel bis dahin zusammenkommt und was
Stationen der Region dafür im Schnitt zahlen.

## HTTP-Schnittstelle

| Methode und Pfad         | Zweck                                                                    |
| ------------------------ | ------------------------------------------------------------------------ |
| `GET /api/mining`        | Je Schiff laufender oder letzter Abbau und Vorkommen im aktuellen System |
| `POST /api/mining/start` | Abbau mit `shipId`, `planetId`, `resourceId`, `idempotencyKey` starten   |
| `POST /api/mining/stop`  | Ertrag gutschreiben und Abbau beenden                                    |
| `PUT /api/ships/modules` | Abbaumodul einbauen, siehe [Werft](shipyard.md)                          |

## Vorläufige Annahmen

Häufigkeiten, Bestände, Abbauraten und 72 Stunden bis zur vollen Regeneration sind Annahmen, bis
Abschnitt 23 der Roadmap sie festlegt. Bergbaulaser und Gassammler sind kostenlose
Grundausstattung. Beide belegen den Utility-Platz und schließen sich aus.

## Noch nicht enthalten

- Bessere Abbaumodule, Einfluss von Energie, Ausrüstung und Gefahren.
- Meldung im Benachrichtigungszentrum am Ende eines Abbaus.
- Besitzrechte an Planeten und Abbau durch Basen.
