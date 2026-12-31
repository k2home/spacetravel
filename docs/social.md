# Chat und Freunde

Alle Regeln und vorläufigen Werte stehen in `src/server/social/service.ts`.

## Kontakte

- Freundschaften entstehen durch Anfrage und Zustimmung. Fragen beide Spieler an, gilt das als Zustimmung.
- Jeder Spieler kann jedem anderen schreiben. Blockierte Spieler können weder schreiben noch anfragen;
  eine bestehende Freundschaft endet mit der Blockierung.
- Die Suche findet nur genaue Spielernamen. Zusätzlich werden bis zu 20 Spieler angezeigt, deren Schiffe
  im selben System liegen.
- Andere sehen Spielername und Avatar. Freunde sehen auch den Online-Status, sofern er nicht verborgen ist.
  Er bleibt nach der letzten Aktivität bis zu sieben Minuten stehen.

## Aufbewahrung

| Nachricht | Lebensdauer |
| --- | --- |
| Globaler Chat | 1 Stunde |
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
| `POST /api/social/profile` | Avatar und Sichtbarkeit |
| `POST /api/social/contacts` | anfragen, annehmen, entfernen, blockieren, freigeben |
| `GET /api/social/messages?with=` | Unterhaltung, `crew` für den Crew-Chat, ohne `with` der globale Chat |
| `POST /api/social/messages` | Nachricht senden |
| `POST /api/admin/chat/remove` | globale Nachricht entfernen (Administratoren) |

## Zustellung

Eigene private Nachrichten zeigen „Gesendet“ oder „Zugestellt“. Zugestellt ist eine Nachricht, sobald der Client des
Empfängers sich nach ihr meldet. Ob sie gelesen wurde, erfährt der Absender nicht. Neue Nachrichten meldet die
[sofortige Aktualisierung](live.md).
