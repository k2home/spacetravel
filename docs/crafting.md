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

## Warteschlange und fehlende Teile

Ein Schiff nimmt bis zu `craftingConfig.maxJobs` Aufträge an. Jeder beginnt, wenn der vorige fertig ist, und nimmt seine
Materialien sofort aus dem Frachtraum. Auf Wunsch stellt ein Auftrag fehlende Teile zuerst aus deren Materialien her;
was dabei übrig bleibt, landet mit im Frachtraum. Client und Server rechnen mit `src/shared/crafting.ts`.

Ein wartender Auftrag gibt beim Abbruch alles zurück, ein laufender den Anteil der restlichen Zeit, abgerundet. Spätere
Aufträge rücken vor. Dafür gibt es `POST /api/crafting/cancel`.

## Qualität

Acht Module gibt es zusätzlich in feiner (+25 %) und meisterhafter Qualität (+50 %). Nur die Vorteile
wachsen, Nachteile bleiben gleich. Jede Stufe ist ein eigener Gegenstand (`module.ion-drive.fine`) und
lässt sich normal einbauen und handeln. Werften verkaufen nur normale Module.

Bei gewöhnlichen Rezepten entscheidet der Zufall je Stück: 8 % fein, 1 % meisterhaft. Der Server legt
das Ergebnis beim Start fest und zeigt es erst nach der Fertigstellung. Eigene Forschung erhöht die
Chancen. Baupläne führen sicher zur gewünschten Qualität, siehe [Forschung und Baupläne](research.md).

## HTTP-Schnittstelle

| Methode und Pfad           | Zweck                                                     |
| -------------------------- | --------------------------------------------------------- |
| `GET /api/crafting`        | Rezepte, Werkstätten, Materialien und Auftrag je Schiff   |
| `POST /api/crafting/start` | Auftrag mit `shipId`, `recipeId`, `place`, `runs` starten |

Der Start benötigt CSRF-Token und `idempotencyKey`. `place` ist `station` oder `ship`.

## Vorläufige Annahmen

Rezepte, Mengen, Zeiten und der Preis der Bordwerkstatt (600 Credits) sind Annahmen, bis Abschnitt 23
der Roadmap sie festlegt. Ein Test stellt sicher, dass die Rohstoffe eines Moduls mindestens so viel
wert sind wie der Erlös beim Wiederverkauf. Alle NPC-Stationen besitzen eine Werkstatt.

## Noch nicht enthalten

- Fabriken in Basen liefern immer normale Qualität und kennen keine Baupläne.
- Nutzungsgebühren der Stationen.

Fabriken in eigenen Basen beschreibt [Planeten und Basen](bases.md).
