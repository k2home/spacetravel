# Chat und Freunde

Alle Regeln und vorläufigen Werte stehen in `src/server/social/service.ts`.

## Kontakte

- Freundschaften entstehen durch Anfrage und Zustimmung. Fragen beide Spieler an, gilt das als Zustimmung.
- Jeder Spieler kann jedem anderen schreiben. Blockierte Spieler können weder schreiben noch anfragen;
  eine bestehende Freundschaft endet mit der Blockierung.
- Die Suche findet nur genaue Spielernamen. Zusätzlich werden bis zu 20 Spieler angezeigt, deren Schiffe
  im selben System liegen.
- Die Liste der Mitspieler (`/players`) zeigt alle aktiven Spieler mit Crew und Beitrittsdatum, 25 je Seite. Wer das
  im Profil abschaltet, fehlt in der Liste und in den Bestenlisten und bleibt in den Galaxienachrichten ohne
  Namen. Über den genauen Namen ist die Person weiter zu finden. Blockierte Spieler sehen einander nicht in der Liste.
- Andere sehen Spielername, Avatar und den gewählten Titel. Titel vergeben die [Fraktionen](factions.md) an Freunde;
  sinkt der Ruf, verschwindet der Titel von selbst.
- Freunde sehen auch den Online-Status, sofern er nicht verborgen ist.
  Er bleibt nach der letzten Aktivität bis zu sieben Minuten stehen.

## Erfolge und Bestenlisten

`src/server/social/achievements.ts` zählt neun Arten von Taten aus den Büchern des Spiels: Scans, Erstentdeckungen,
Reisen, Missionen, gewonnene Kämpfe, Förderung, Herstellung, Verkäufe und Hilfe bei Ereignissen. Zurückgezahltes
Geld zählt nicht als Verkauf, Schiffe auf Routen einer Crew zählen für niemanden.

- Jeder Erfolg hat drei Stufen (Bronze, Silber, Gold). Jede Minute prüft der Server die Spieler, die gerade spielen.
  Eine erreichte Stufe bleibt, auch wenn sich die Grenzwerte ändern, und erzeugt eine Benachrichtigung.
- Bestenlisten zeigen die ersten zehn Plätze und den eigenen Platz, für sieben Tage oder seit Beginn, unter allen oder
  unter Freunden. Erfolge und Plätze bringen keine Vorteile im Spiel.

## Galaxienachrichten

`src/server/world/news.ts` stellt Meldungen der letzten sieben Tage zusammen: Kriege, Eroberungen, Überfälle,
Hilfsaktionen, Anomalien, neue Namen von Systemen, einzigartige Funde, neue Crews und die Zahl der Erstentdeckungen je
Tag. Nichts davon wird zusätzlich gespeichert. Meldungen zu Taten einzelner Spieler nennen höchstens den Namen.

## Aufbewahrung

| Nachricht | Lebensdauer |
| --- | --- |
| Globaler Chat | 7 Tage |
| Crew-Chat | 24 Stunden, angeheftet bis zum Lösen |
| Privat, ungelesen | 7 Tage |
| Privat, gelesen | 24 Stunden ab dem Lesen |

Abgelaufene Nachrichten werden nicht mehr ausgeliefert und jede Minute gelöscht. In Datenbanksicherungen
können sie bis zu deren Löschung enthalten sein. Benachrichtigungen nennen nur den Absender.

## Schutz

- Höchstens 10 Nachrichten in 30 Sekunden je Spieler, höchstens 500 Zeichen je Nachricht.
- Der Client zeigt Nachrichten ausschließlich als Text an.
- Eine wiederholte Anfrage mit derselben Nachrichtenkennung erzeugt keine zweite Nachricht.

Für den globalen Chat sind die Administratoren zuständig. Sie können dort Nachrichten entfernen, was im
Audit-Protokoll ohne den Text festgehalten wird. Für private Nachrichten gibt es keinen Verwaltungszugriff
über das Spiel. Spieler können andere Spieler melden, das beschreibt der [Adminbereich](administration.md).

## HTTP-Schnittstelle

| Aufruf | Zweck |
| --- | --- |
| `GET /api/social` | Profil, Freunde, Anfragen, Unterhaltungen |
| `GET /api/social/player?name=` | Spieler suchen, mit `id` statt `name` ein bekannter Spieler |
| `GET /api/social/players?search=&page=` | Liste der Mitspieler |
| `GET /api/social/achievements` | eigene Erfolge |
| `GET /api/social/leaderboards?period=&scope=` | Bestenlisten, `week` oder `all`, `all` oder `friends` |
| `GET /api/news` | Galaxienachrichten |
| `POST /api/social/profile` | Avatar, Titel und Sichtbarkeit |
| `POST /api/social/contacts` | anfragen, annehmen, entfernen, blockieren, freigeben |
| `GET /api/social/messages?with=` | Unterhaltung, `crew` für den Crew-Chat, ohne `with` der globale Chat |
| `POST /api/social/messages` | Nachricht senden |
| `POST /api/admin/chat/remove` | globale Nachricht entfernen (Administratoren) |

## Zustellung

Eigene private Nachrichten zeigen „Gesendet“ oder „Zugestellt“. Zugestellt ist eine Nachricht, sobald der Client des
Empfängers sich nach ihr meldet. Ob sie gelesen wurde, erfährt der Absender nicht. Neue Nachrichten meldet die
[sofortige Aktualisierung](live.md).
