# Crews

Regeln und vorläufige Werte stehen in `src/server/crews/service.ts`, der Crew-Chat in
`src/server/social/service.ts` (siehe [Chat und Freunde](social.md)).

## Mitgliedschaft

- Jeder Spieler kann kostenlos eine Crew gründen und gehört vorläufig höchstens einer Crew an.
- Aufgenommen wird, wer eingeladen ist und zustimmt oder wessen Bewerbung angenommen wird. Neue Mitglieder
  erhalten den untersten Rang.
- Eine Crew kann Bewerbungen abschalten. Einladungen gelten weiter.
- Abgelehnte Bewerbungen werden sofort gelöscht. Bewerber können der Leitung vorher schreiben.
- Ein Ausschluss braucht einen Grund und wirkt sofort. Danach ist ein Einspruch möglich, über den die
  Leitung endgültig entscheidet. Ein angenommener Einspruch führt zu einer neuen Einladung.

## Ränge, Rollen und Rechte

Jedes Mitglied hat einen Rang und beliebig viele Rollen. Beide bündeln Einzelrechte. Die Struktur ändert
nur die Leitung. Sie hat immer alle Rechte.

| Recht | Erlaubt |
| --- | --- |
| `members` | einladen, Bewerbungen entscheiden |
| `exclude` | Mitglieder ausschließen |
| `assign` | Ränge und Rollen vergeben |
| `deputy` | bei Ausfall oder Austritt der Leitung nachrücken |
| `treasury_withdraw` | bis zum Tageslimit auszahlen |
| `treasury_view` | Kassenbuch und fremde Einzahlungen sehen |
| `storage_goods` | Waren ein- und auslagern |
| `storage_capacity` | Lager auf Kosten der Kasse erweitern |
| `storage_log` | einzelne Lagerbewegungen sehen |
| `bases_build` | Planeten für die Crew beanspruchen, Basen bauen |
| `bases_operate` | Betrieb der Basen steuern, Waren herstellen |
| `rules` | interne Regeln ändern, Bewerbungen öffnen und schließen |
| `description`, `announce`, `pin`, `log` | Beschreibung, Mitteilungen, Anheften, Aktionsprotokoll |

Ohne Leitung zu sein, verwaltet ein Mitglied nur niedrigere Ränge und vergibt oder entzieht nur Rechte und
Limits, die es selbst besitzt. Rechte werden bei jeder Anfrage unter einer Sperre der Crew neu geprüft und
gelten deshalb sofort.

## Leitung

Die Leitung kann jederzeit übergeben werden. Tritt sie aus oder wird ihr Konto dauerhaft deaktiviert,
übernimmt das ranghöchste Mitglied mit dem Recht `deputy`. Ohne ein solches Mitglied ist ein Austritt erst
nach einer Übergabe oder Auflösung möglich.

## Kasse

Alle Mitglieder zahlen ein und sehen den Kontostand. Es zählt das höchste Limit aus Rang und Rollen,
gerechnet über die letzten 24 Stunden. Jede Buchung trägt eine Kennung, daher bucht eine Wiederholung nicht
doppelt.

## Lager

Jede Crew hat ein zentrales Lager, das von überall erreichbar ist. Den Bestand sehen alle Mitglieder.
Eingelagertes gehört sofort der Crew, Entnommenes dem Mitglied. Als Gegenstelle zählen nur das eigene
Inventar und die Frachträume eigener Schiffe. Aus einem laufenden Kampf lässt sich nichts verschieben.

Größe, Schrittweite, Obergrenze und Kosten stehen in `crewConfig.storage`. Eine Erweiterung zahlt die
Kasse. Sie zählt nicht gegen das persönliche Tageslimit und erscheint in Kassenbuch und Protokoll.

## Planung

Kalender, Aufgaben, Abstimmungen und Stellvertretungen auf Zeit beschreibt [Aufgaben, Termine und
Abstimmungen](crew-planning.md).

## Auflösung

Nur die Leitung löst auf und bestätigt mit dem Namen der Crew. Das Lager wird zu Preisen aus
`src/server/crews/salvage.ts` verkauft, die nie über dem niedrigsten Stationspreis liegen. Erlös und
Guthaben werden nach den Anteilen der Ränge verteilt, der unteilbare Rest geht an die Leitung. Ehemalige
Mitglieder sehen die Abrechnung weiterhin.

## Protokoll

Entscheidungen und Mitteilungen sehen alle Mitglieder. Aktionen sehen nur Berechtigte, und zwar 30 Tage lang.
Einträge lassen sich nicht ändern. Die Datenbank verhindert auch das Löschen, außer bei Aktionen nach 30 Tagen
und bei der Auflösung der Crew. Die Ereignisübersicht zeigt die letzten Einträge; sie lösen keine Benachrichtigungen aus.

Interne Regeln sehen nur Mitglieder. Jede Änderung steht ohne den Text im Entscheidungsprotokoll.

## HTTP-Schnittstelle

`GET /api/crew` liefert den eigenen Stand, `GET /api/crews?name=` das öffentliche Verzeichnis. Alle Aktionen
laufen über `POST /api/crew/<aktion>` und antworten mit dem neuen Stand: `found`, `edit`, `invite`, `reject`,
`apply`, `decline`, `exclude`, `appeal`, `decide`, `leave`, `lead`, `assign`, `position`, `raise`,
`remove-position`, `status`, `announce`, `pin`, `deposit`, `withdraw`, `store`, `take`,
`extend-storage`, `dissolve`.

## Noch nicht enthalten

- Gemeinsame Flotten, Expeditionen und Verteidigung. [Gemeinsamer Handel](crew-trade.md) hat eine eigene Seite.
  Gemeinsame Standorte beschreibt
  [Planeten und Basen](bases.md), gemeinsame Schiffe [Schiffe der Crew](crew-ships.md), alles Weitere
  [Forschung, Personal und Projekte](crew-development.md).
