# Herstellung

Aus Rohstoffen entstehen Bauteile und daraus Module. Rezepte sind fest und stehen mit allen Zeiten in
`src/server/crafting/recipes.ts`.

## Ablauf

1. Das Schiff liegt an einer Station mit dem Dienst `crafting` oder besitzt eine Bordwerkstatt.
2. Beim Start werden die Materialien aus dem Frachtraum entnommen und der Auftrag angelegt. Beides
   geschieht in einer Transaktion. Fehlt ein Material, bleibt alles unverändert.
3. Der Auftrag läuft nach gespeicherten Zeiten weiter, auch offline und nach einem Neustart.
4. Fertige Waren gelangen in den Frachtraum. Was nicht passt, wartet, bis Platz ist.

Je Schiff läuft ein Auftrag. Ein Auftrag an der Station hält das Schiff dort fest, bis alles
ausgeliefert ist. Die Bordwerkstatt braucht doppelt so lange, dafür kann das Schiff reisen. Sie passt
in Kurier und Fregatte und belegt denselben Modulplatz wie Bergbaulaser und Schildverstärker.

## HTTP-Schnittstelle

| Methode und Pfad | Zweck |
| --- | --- |
| `GET /api/crafting` | Rezepte, Werkstätten, Materialien und Auftrag je Schiff |
| `POST /api/crafting/start` | Auftrag mit `shipId`, `recipeId`, `place`, `runs` starten |

Der Start benötigt CSRF-Token und `idempotencyKey`. `place` ist `station` oder `ship`.

## Vorläufige Annahmen

Rezepte, Mengen, Zeiten und der Preis der Bordwerkstatt (600 Credits) sind Annahmen, bis Abschnitt 23
der Roadmap sie festlegt. Ein Test stellt sicher, dass die Rohstoffe eines Moduls mindestens so viel
wert sind wie der Erlös beim Wiederverkauf. Alle NPC-Stationen besitzen eine Werkstatt.

## Noch nicht enthalten

- Qualitätsstufen, zufällige Attribute, Baupläne und Forschung.
- Abbruch laufender Aufträge und Warteschlangen.
- Nutzungsgebühren der Stationen.

Fabriken in eigenen Basen beschreibt [Planeten und Basen](bases.md).
