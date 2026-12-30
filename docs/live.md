# Sofortige Aktualisierung

Browser halten eine WebSocket-Verbindung zu `/api/live`. Der Server meldet darüber nur, **dass** sich etwas
geändert hat. Die Daten holt der Client weiter über REST, wo jedes Recht neu geprüft wird. Eine verlorene
Meldung kostet deshalb nur Zeit und führt nie zu falschen Daten.

## Meldungen des Servers

| Meldung | Bedeutung |
| --- | --- |
| `{"type":"changed","topic":"…"}` | Bereich neu laden: `events`, `chat`, `social` oder `crew` |
| `{"type":"resync"}` | alles neu laden, nach jedem Verbindungsaufbau oder einem Datenbankabbruch |
| `{"type":"beat"}` | Lebenszeichen alle 30 Sekunden |

Der Client sendet nichts. Jede Nachricht von ihm beendet die Verbindung.

## Woher die Meldungen kommen

Datenbank-Trigger aus Migration `0020_live` melden Änderungen beim Commit über den PostgreSQL-Kanal `live`.
Das funktioniert auch mit mehreren Serverprozessen. Empfänger einer Crew-Meldung bestimmt
`src/server/live/hub.ts` beim Zustellen anhand der aktuellen Mitglieder. Dass eine Nachricht gelesen wurde,
erfährt der Absender nicht.

## Schutz

- Gültige Sitzung über das Cookie. Alle 30 Sekunden wird geprüft, ob sie noch besteht (Code 4401 beim Ende).
  Eine offene Verbindung verlängert die Sitzung nicht.
- Der `Origin` muss zum aufgerufenen Host oder zu `PUBLIC_APP_URL` passen.
- Grenzen für Verbindungsversuche je Adresse, Verbindungen je Konto, Nachrichtengröße und gestaute Daten.

## Client

`src/client/api/live.ts` verbindet sich nach einem Abbruch mit wachsendem, zufällig gestreutem Abstand neu.
Meldungen in schneller Folge führen höchstens alle zwei Sekunden zu einem Abruf je Bereich. Ohne Verbindung
fragt der Client wie bisher regelmäßig nach. Verborgene Seiten holen Änderungen beim Anzeigen nach.

## Betrieb hinter einem Reverse Proxy

Der Proxy muss für `/api/live` die Kopfzeilen `Upgrade` und `Connection` weitergeben und darf eine Verbindung
erst nach mehr als 30 Sekunden Stille trennen. Fehlt das, funktioniert das Spiel mit regelmäßigen Abrufen.
