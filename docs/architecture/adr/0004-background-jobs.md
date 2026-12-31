# ADR-0004: Hintergrundjobs und Scheduler-Grundlage

- Status: Angenommen
- Datum: 2026-12-29

## Entscheidung

Die erste Laufzeit stellt einen In-Process-Jobrunner mit begrenzter Parallelität, Abbruchsignal
und begrenzten Wiederholungen mit wachsender Verzögerung bereit. Ein Intervall-Scheduler löst
registrierte Jobs aus. Jobs werden beim Prozessende abgebrochen; sie sind nicht dauerhaft und
werden nach einem Neustart nicht automatisch wieder aufgenommen.

## Konsequenzen und Grenzen

Fachliche Offline-Aufträge müssen gemäß Roadmap unbegrenzt weiterlaufen, solange ihre
Spielvoraussetzungen erfüllt sind. Ein Intervall-Timer allein erfüllt diese Anforderung nicht.
Dafür ist später ein persistentes, transaktionales Job-/Fortschrittsmodell mit Wiederaufnahme,
serverseitiger Zeitberechnung und Schutz vor doppelter Ausführung erforderlich. Bis dahin darf
der Scheduler nur kurzlebige technische Hintergrundaufgaben und keine maßgebliche
Spielzeit-/Wirtschaftslogik ausführen.

## Ergänzung vom 2026-12-31: fällige Arbeit

Dieses Modell gibt es jetzt, ohne eine eigene Warteschlange. Jedes Spielsystem speichert in seinen Tabellen, was wann
fällig ist. Die Hintergrundaufgaben suchen nur danach und erledigen jeden Eintrag in einer eigenen Transaktion.

- **Neustart und Absturz:** Eine abgebrochene Transaktion hinterlässt nichts, der Eintrag bleibt fällig.
- **Mehrere Prozesse:** Zeilensperren und eine erneute Prüfung unter der Sperre sorgen dafür, dass jeder Eintrag
  genau einmal wirkt. Buchungen haben zusätzlich feste Schlüssel.
- **Fehler:** `eachDue` (`src/server/dueWork.ts`) stellt einen Eintrag mit unerwartetem Fehler in `failed_work`
  zurück und macht mit den anderen weiter. Die Pausen wachsen von 30 Sekunden bis zu einer Stunde. Nach zehn Versuchen
  wartet der Eintrag auf einen Administrator. Gespeichert werden Fehlerart und Stelle im Code, nie der Text.
- Kontolöschungen und Schiffsaufträge haben eigene Wiederholungen und nutzen `failed_work` nicht.

Belegt durch `tests/due-work.test.ts` mit zwei Servern auf derselben Datenbank und einem Abbruch mitten in der Arbeit.
