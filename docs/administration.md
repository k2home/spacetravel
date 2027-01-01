# Adminbereich

Der Bereich „Verwaltung“ erscheint in der Navigation nur für Moderatoren und Administratoren. Der Server
prüft jedes Recht bei jeder Anfrage erneut, die Oberfläche blendet nur aus, was ohnehin nicht ginge.

## Rechte

| Bereich | Moderator | Administrator |
| --- | --- | --- |
| Spieler suchen und ansehen | nach Name | auch nach vollständiger E-Mail-Adresse |
| Spieler sperren, entsperren, deaktivieren | nur Konten ohne Sonderrolle | alle außer dem eigenen Konto |
| Meldungen bearbeiten | ja | ja |
| Protokoll lesen | ja | ja |
| Rollen ändern, Einladungen | nein | ja |
| Wirtschaft, Welt, Spielwerte, Serverstatus, Updates | nein | ja |

- Niemand ändert die eigene Rolle, das eigene Guthaben oder sperrt sich selbst.
- Das letzte aktive Administratorkonto bleibt immer erhalten, auch bei gleichzeitigen Änderungen.
- Eine geänderte Rolle gilt sofort.

## Begründung und Protokoll

Jede Änderung an Spielern, Guthaben, Meldungen, Stationen, Fraktionen, Ereignissen und Spielwerten verlangt eine
Begründung mit mindestens drei Zeichen. Eintrag und Änderung entstehen in derselben Transaktion. Es gibt
also keine Änderung ohne Eintrag. Einträge lassen sich weder ändern noch löschen.
Begründungen bleiben auch nach einer Kontolöschung erhalten und sollten deshalb keine persönlichen Daten
enthalten.

## Bereiche

- **Spieler:** Kontostatus, Rolle, letzte Anmeldung, Crew, Schiffe, Guthaben, Buchungen und Protokoll. Eine
  Korrektur des Guthabens bucht zwischen Staatskasse und Spieler, höchstens eine Milliarde Credits auf
  einmal. Ein doppelt gesendeter Auftrag bucht nur einmal.
- **Meldungen:** Spieler melden andere Spieler im Bereich Chat mit Grund und kurzer Beschreibung, höchstens
  fünfmal am Tag und je Spieler nur einmal, solange die Meldung offen ist. Die Moderation sieht keine
  privaten Nachrichten. Wer selbst gemeldet wurde, entscheidet nicht über die eigene Meldung.
- **Rückmeldungen:** Was Spieler über den Knopf „Rückmeldung“ schreiben, mit Art, Spielername und der Seite, auf
  der sie gerade waren. Die Antwort schließt den Eintrag ab, steht im Protokoll und erscheint beim Spieler im
  selben Formular; er bekommt eine Benachrichtigung.
- **Einladungen:** Erstellen, Liste und Widerruf. Der Link selbst ist nicht einsehbar.
- **Wirtschaft:** Geld im Umlauf, Umsatz des letzten Tages, höchste Guthaben und letzte Buchungen.
- **Balance:** Kennzahlen für 7, 30 oder 90 Tage: Einnahmen und Ausgaben nach Tätigkeit, Veränderung der
  Geldmenge je Tag, Verteilung der Guthaben, Fortschritt nach Dauer der Mitgliedschaft, Missionen, Kämpfe, Waren und
  Preise. Gezählt wird Geld, das Spieler und Crews vom Spiel bekommen oder an das Spiel zahlen; Geschäfte unter
  Spielern ändern die Geldmenge nicht. Namen kommen nicht vor. Berechnet wird bei jedem Aufruf aus dem Geldbuch
  (`src/server/admin/balance.ts`). Neue Buchungsarten brauchen dort eine Zuordnung, sonst stehen sie unter „Sonstiges“.
- **Welt:** Laufende Ereignisse auslösen und beenden, Beziehungen der Fraktionen setzen, Stationen
  umbenennen, schließen und öffnen. Ausgelöste Kriege, Überfälle und Krisen bringen ihre Zusatzaufträge
  an den Stationen mit. Sterne, Systeme und Planeten bleiben unverändert, weil sie aus dem Startwert der
  Galaxie entstehen.
- **Spielwerte:** Preise, Dauern, Chancen, Grenzen und Werte des Spiels, geordnet in 15 Kategorien als Kacheln
  und über eine Suche auffindbar. Jedes Feld zeigt nach einer Änderung den Standardwert und lässt sich darauf
  zurücksetzen. Der Server prüft erlaubte Grenzen und Widersprüche und speichert mehrere Änderungen nur gemeinsam.
  Sie gelten sofort und ohne Neustart. In der Datenbank (`game_settings`) stehen nur Abweichungen vom Standard,
  sie überstehen Updates und Neustarts. Laufende Vorgänge behalten, was bei ihrem Start vereinbart wurde.
  Nicht einstellbar sind Werte, deren Änderung die bestehende Welt oder den Betrieb beschädigen würde: Aufbau der
  Galaxie, Gebiete der Fraktionen, Taktlängen der Weltsimulation, Nachkommastellen der Währung, Anmeldefristen und
  Anfragegrenzen. Gewicht und Frachtraumbedarf der Gegenstände stehen noch fest in der Datenbank.
- **Serverstatus:** Laufzeit, Anfragen, Antwortzeiten, Datenbank, Hintergrundaufgaben, letzte Fehler und
  der Rückstand von Politik und Wirtschaft. „Daten prüfen“ startet dieselbe Prüfung wie
  `npm run db:diagnose`. Werte und Fehler gelten seit dem letzten Start und liegen nur im Arbeitsspeicher.
  „Zurückgestellte Arbeit“ zeigt fällige Einträge, die mehrfach unerwartet gescheitert sind. Der Server versucht
  es bis zu zehnmal selbst, danach startet ein Administrator den nächsten Versuch mit einer Begründung.

**Beschlossen (2026-12-31):** Gemeldet werden Spieler, nicht einzelne Chatnachrichten. Die
Moderatorenrolle betrifft Konten und Meldungen, den globalen Chat verwalten weiterhin nur Administratoren.

## HTTP-Schnittstelle

Alle Änderungen verlangen Sitzung, CSRF-Token und das genannte Recht.

| Aufruf | Recht |
| --- | --- |
| `GET /api/admin/players?search=`, `GET /api/admin/player?id=` | `player:read` |
| `PATCH /api/admin/accounts/status` | `account:suspend` |
| `POST /api/admin/accounts/role` | `account:manage` |
| `GET` und `POST /api/admin/invites`, `POST /api/admin/invites/revoke` | `invite:create` |
| `POST /api/social/report` | jeder Spieler |
| `GET /api/admin/reports`, `POST /api/admin/reports/close` | `report:handle` |
| `GET` und `POST /api/feedback` | jeder Spieler |
| `GET /api/admin/feedback`, `POST /api/admin/feedback/answer` | `report:handle` |
| `GET /api/admin/balance?days=7`, `30` oder `90` | `economy:manage` |
| `GET /api/admin/economy`, `POST /api/admin/economy/correct` | `economy:manage` |
| `GET /api/admin/world`, `POST /api/admin/world/station`, `/trigger`, `/stop`, `/relation` | `world:manage` |
| `GET` und `POST /api/admin/settings` | `settings:manage` |
| `GET /api/rules` (Werte, die die Oberfläche anzeigt) | jeder Spieler |
| `GET /api/admin/status`, `GET /api/admin/diagnostics` | `server:read` |
| `POST /api/admin/work/retry` | `server:update` |
| `GET /api/admin/mail`, `POST /api/admin/mail/test` | `server:update` |
| `GET /api/admin/audit?before=&playerId=` | `audit:read` |

## Neue Spielwerte ergänzen

Ein neuer Zahlenwert in einem `…Config`-Objekt gehört mit Bezeichnung, Einheit und Grenzen in
`src/server/settings/catalog.ts`. `tests/settings.test.ts` schlägt fehl, solange ein Wert weder dort noch mit
Begründung in der Liste der festen Werte steht.
