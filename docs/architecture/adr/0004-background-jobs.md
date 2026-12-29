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
