# Leistung und Überwachung

## Annahmen und Ziele

Ausgelegt ist der Server auf 50 gleichzeitige Spieler (beschlossen am 31.12.2026). Ein Spieler öffnet alle ein bis fünf
Sekunden eine Seite mit zwei bis vier Anfragen, bei jedem zweiten Mal folgt ein Befehl.

| Messwert | Ziel |
| --- | --- |
| 95 % aller Antworten | höchstens 250 ms |
| 99 % aller Antworten | höchstens 1 s |
| Serverfehler und durch Limits abgewiesene Anfragen | keine |
| Unstimmigkeiten in den Daten danach | keine |

## Messung vom 31.12.2026

Entwicklungsrechner mit vier Kernen, auf dem Server, Datenbank und simulierte Spieler zusammen liefen:

| Spieler | Anfragen je Sekunde | Median | 95 % | 99 % |
| --- | --- | --- | --- | --- |
| 20 | 25 | 15 ms | 45 ms | 75 ms |
| 100 | 121 | 13 ms | 48 ms | 70 ms |
| 50 in zehn Crews | 67 | 15 ms | 58 ms | 108 ms |

Der Lasttest hat einen echten Engpass gezeigt: Alle Spieler hinter einer gemeinsamen Adresse, etwa einem
Reverse Proxy, teilten sich ein Limit von zwei Anfragen je Sekunde, und fast zwei Drittel der Anfragen
wurden abgewiesen. Seitdem zählt das enge Limit je Sitzung und ein weites je Adresse. Dasselbe gilt für
die Echtzeitverbindung. Für die häufigen Abfragen auf Schiffe, Reisen, Lager und Konten sind Indizes
vorhanden.

## Aktualisierung der Welt

Fast alles rechnet der Server erst aus, wenn es gebraucht wird: Er speichert Beginn und Tempo und holt die
vergangene Zeit beim nächsten Zugriff nach. Hintergrundaufgaben sorgen dafür, dass Ergebnisse auch ohne
Zugriff rechtzeitig entstehen.

| Aufgabe | Abstand |
| --- | --- |
| Ankünfte und Reiseereignisse | 5 s |
| Basen, Herstellung, Forschung, Termine und Schiffe der Crews | 15 s |
| Rohstoffabbau, Regionalwirtschaft, Politik, Ablauf des Chats | 60 s |
| Kontolöschungen | 10 min |
| Aufbewahrungsfristen, Protokolle der Crews | 60 min |

Wirtschaft und Politik rechnen in vollen Stunden und holen nach einer Pause die fehlenden Stunden nach.
Höchstens `JOB_CONCURRENCY` Aufgaben laufen gleichzeitig (Standard 2). Fehlgeschlagene werden zweimal
wiederholt.

## Überwachung

- **Verwaltung, Serverstatus** zeigt Antwortzeiten, Fehler, Hintergrundaufgaben, Datenbankgröße und den
  Rückstand von Wirtschaft und Politik, siehe [Adminbereich](administration.md).
- **`GET /health`** antwortet, solange der Prozess läuft, **`GET /ready`** nur mit erreichbarer Datenbank. Ein
  Überwachungsdienst sollte `/ready` jede Minute abfragen und nach drei Fehlversuchen Alarm geben.
- **Logs** sind JSON-Zeilen. Ein Alarm lohnt sich für `"level":"error"`.
- **Speicherplatz** für Datenbank und Backups überwacht der Betreiber, Alarm bei weniger als 20 %.

| Beobachtung | Nächster Schritt |
| --- | --- |
| `/ready` meldet 503 | `pg_lsclusters` und `journalctl -u postgresql@17-main` prüfen |
| Eine Aufgabe zählt Fehler | „Letzte Fehler“ im Serverstatus nennt Art und Stelle im Code |
| Wirtschaft oder Politik im Rückstand | Aufgabe `regional-economy` oder `faction-politics` prüfen |
| Antworten werden langsam | Lasttest auf einem Testserver, dann die auffällige Schnittstelle untersuchen |
| „Daten prüfen“ findet etwas | Kein Update einspielen, Backup sichern, Ursache klären |

## Mehr Spieler

Der Spielzustand liegt nur in der Datenbank, und Befehle sind über Sperren und Idempotenzschlüssel
gesichert. Ein einzelner Prozess hat im Test 100 Spieler bedient. Für mehrere Prozesse müssten Limits und
Messwerte gemeinsam geführt werden, denn sie liegen im Arbeitsspeicher.
