# Angriffe auf Basen und Verteidigung

Basen außerhalb gesicherter Gebiete werden gelegentlich von Piraten angegriffen. Andere Spieler greifen nie an. Alle Werte
stehen in `src/server/bases/defense.ts` und sind vorläufig (Roadmap, Abschnitt 23).

## Ablauf

1. Frühestens drei Tage nach dem Bau prüfen Piraten jede Basis einmal täglich. In teilweise gesicherten Gebieten kommt es
   in 3, in gefährlichen in 10 Prozent der Fälle zu einem Angriff.
2. Sensoren melden den Angriff sechs Stunden vorher mit seiner Stärke. Besitzer oder alle Mitglieder der Crew erhalten eine
   Benachrichtigung.
3. Zum angekündigten Zeitpunkt entscheidet der Vergleich beider Stärken mit etwas Zufall. Ab dem 1,25-Fachen der Piraten
   gewinnt die Verteidigung sicher.
4. Nach einer Niederlage fehlt ein Viertel jeder Ware im Lager der Basis. Module bleiben unversehrt.

## Was verteidigt

- **Geschütztürme** sind ein Basismodul und zählen dauerhaft je 15.
- **Wachen** werden für sieben Tage im Voraus bezahlt, höchstens fünf je Basis mit Stärke 6.
- **Schiffe** im System zählen mit ihrem Angriffswert. Bei Crew-Basen helfen auch private Schiffe der Mitglieder. Besitzer
  können also nach der Meldung Schiffe zurückrufen.
- **Flotten der Crew** aus anderen Systemen, die rechtzeitig ankommen. Sie warten auf den Angriff, kehren zurück und können
  beschädigt werden.

- **Schutzverträge** gibt es bei der Fraktion, die das Gebiet beherrscht, ab einem Ruf von 100. Für 500 Credits verstärken
  ihre Patrouillen die Verteidigung sieben Tage lang um 25 und halbieren die Gefahr von Angriffen. Ein neuer Vertrag
  ersetzt den laufenden. In gesicherten Gebieten schützen Sicherheitskräfte ohnehin.

## Alarm

Während eines angekündigten Angriffs ruft „Alarm: Schiffe zurückrufen“ alle eigenen Schiffe zurück, die frei sind und
rechtzeitig ankommen. Jedes fliegt so sparsam wie möglich, Reisekosten fallen wie gewohnt an. Bei einer Basis der
Crew braucht es dafür das Recht `defense`; alle Mitglieder erhalten beim ersten Alarm eine Benachrichtigung.

## Regeln der Crew

Mit dem Recht `defense_rules` legen Mitglieder auf der Seite „Flotten und Einsätze“ fest, welche Flotten bei einem Angriff
von selbst starten (nie, bei Bedarf oder immer), wie viele Wachen angeheuert werden und was eine einzelne Maßnahme höchstens
kosten darf. Mit dem Recht `defense` schicken sie Flotten von Hand und heuern Wachen an. Alle Kosten zahlt die Crew-Kasse.
Regeln und laufende Einsätze gehören der Crew und bleiben bestehen, wenn das Mitglied geht, das sie angelegt hat.

## Umsetzung

- `bases/raids.ts` kündigt Angriffe an und entscheidet sie, `crews/defense.ts` wendet die Regeln an. Beide laufen als
  Hintergrundaufträge und können mehrfach laufen, ohne doppelt zu buchen.
- Eine Verteidigung ist ein Einsatz der Art `defense` mit Verweis auf den Angriff. Er endet erst, wenn der Angriff
  entschieden ist.

| Methode und Pfad | Zweck |
| --- | --- |
| `POST /api/bases/guard` | Wachen für eine Basis anheuern |
| `POST /api/bases/protect` | Schutzvertrag mit `baseId` und eigener Kennung `id` schließen |
| `POST /api/bases/alarm` | Eigene Schiffe zu `baseId` zurückrufen |
| `GET /api/crew/defense` | Angriffe, Regeln und Flotten mit Kosten |
| `POST /api/crew/defense/rules` | Regeln und Verteidigungsflotten festlegen |
| `POST /api/crew/defense/send` | Flotte von Hand schicken |

## Noch nicht enthalten

- Automatische Regeln für private Basen.
- Schäden an Schiffen, die beim Angriff im System liegen.
