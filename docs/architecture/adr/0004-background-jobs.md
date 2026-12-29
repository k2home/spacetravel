# ADR-0004: Hintergrundjobs und Scheduler-Grundlage

- Status: Angenommen
- Datum: 2026-12-29

Die erste Laufzeit stellt einen In-Process-Jobrunner mit begrenzter Parallelität, Abbruchsignal und begrenzten Wiederholungen mit wachsender Verzögerung bereit. Ein Intervall-Scheduler löst registrierte Jobs aus. Jobs sind bis zur Einführung persistenter Infrastruktur nicht dauerhaft und werden beim Prozessende abgebrochen. Fachliche Offline-Aufträge benötigen persistente Speicherung und Wiederaufnahme; sie dürfen nicht als reine In-Memory-Timer umgesetzt werden.
