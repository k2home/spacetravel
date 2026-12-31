# Bergung verlorener Fracht

Verliert ein Schiff einen Kampf, treibt die Hälfte seiner Ladung im Zielsystem der Reise. Der Rest ist
zerstört oder geraubt. Wer sich ergibt, gibt die Ladung ab; dann bleibt nichts zurück. Fracht aus
Missionen und das persönliche Inventar treiben nicht. Rettet ein Sicherungstresor Waren, treiben diese
ebenfalls nicht, damit nichts doppelt entsteht.

## Fristen

| Gebiet | Nur Besitzer und Crew | Fracht verfällt nach |
| --- | --- | --- |
| Gesichert | 48 Stunden | 120 Stunden |
| Überwacht | 24 Stunden | 96 Stunden |
| Gefährlich | 12 Stunden | 60 Stunden |

Enthält die Fracht Ausrüstung, Bauteile oder Handelswaren, gelten anderthalbfache Zeiten.

## Ablauf

1. **Bergen:** Besitzer und Mitglieder derselben Crew nehmen die Fracht direkt an Bord. Fracht eines
   Crew-Schiffs gehört der Crew; dafür ist das Recht „Waren entnehmen“ nötig.
2. **Sichern:** Nach der Schutzfrist kann ein fremder Spieler die Fracht sichern. Der Besitzer erhält
   eine Benachrichtigung.
3. **Zurückkaufen:** 24 Stunden lang kann der Besitzer sie für 30 % des üblichen Werts zurückkaufen. Das
   Geld erhält der Finder. Bei einer Crew zahlt die Crew-Kasse.
4. **Abholen:** Danach gehört die Fracht dem Finder. Er hat sieben Tage, um sie abzuholen.

Bergen und Sichern brauchen das Modul „Bergungsarm“. Für alle Schritte muss ein eigenes Schiff im System
sein. Passt beim Bergen nicht alles an Bord, bleibt der Rest zurück.

Die Schiffsseite zeigt eigene Fracht, Fracht der Crew und freie Funde bei den eigenen Schiffen.

## HTTP-Schnittstelle

| Methode und Pfad | Zweck |
| --- | --- |
| `GET /api/salvage` | sichtbare Fracht mit möglicher Aktion und passenden Schiffen |
| `POST /api/salvage` | `id`, `shipId` und `action`: `recover`, `secure`, `buyback` oder `collect` |

Der Server prüft die gesehene Aktion erneut. Hat sich die Lage geändert, passiert nichts. Eine Sperre je
Fund sorgt dafür, dass nur einer von mehreren Bergenden ihn erhält.

## Vorläufige Annahmen

Alle Werte stehen in `src/server/salvage/rules.ts` und gelten, bis Abschnitt 23 der Roadmap sie festlegt.
