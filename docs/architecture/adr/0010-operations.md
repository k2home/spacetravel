# ADR-0010: Betrieb, Testwerkzeuge und Verzicht auf Redis

- Status: Angenommen
- Datum: 2026-12-31

## Kontext

Das Spiel läuft auf einem einzelnen Linux-Server für mindestens 20 gleichzeitige Spieler und wird von
einer Person betrieben. Update, Wiederherstellung und Tests müssen ohne Spezialwissen gelingen.

## Entscheidung

- Docker Compose startet Anwendung und PostgreSQL. HTTPS übernimmt ein vorgeschalteter Reverse Proxy.
- `install.sh` erzeugt alle Geheimnisse und fragt nichts ab. Adresse, Port, Mail und HTTPS stehen in `.env`,
  eine vorhandene `.env` bleibt unverändert.
- `update.sh` sichert vor jedem Update. `restore.sh` spielt Daten und auf Wunsch die passende Version zurück.
- Ein Serverprozess genügt. Redis und eine Nachrichteninfrastruktur entfallen: Der Lasttest erreicht mit
  100 simulierten Spielern alle Ziele, und Limits sowie Echtzeithinweise liegen im Arbeitsspeicher.
- Playwright prüft die gebaute Anwendung in Chromium, ein eigenes Skript simuliert viele Spieler.
- Klänge entstehen im Browser, Klangdateien gibt es nicht.

## Konsequenzen

- Während eines Updates ist das Spiel kurz nicht erreichbar.
- Eine Rückkehr zur vorherigen Version verwirft alles, was seit dem Backup geschehen ist.
- Mehrere Prozesse brauchen zuerst gemeinsam geführte Limits und Hinweise. Dann ist Redis neu zu bewerten.
