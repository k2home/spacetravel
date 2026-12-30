# Aufgaben, Termine und Abstimmungen für Crews

Die Seite „Planung der Crew“ (`#/crew/plan`) ergänzt die [Crews](crews.md). Der Server steckt in
`src/server/crews/planning.ts`, alle Grenzwerte stehen dort in `planningConfig` und sind vorläufig.

## Aufgaben

Mitglieder legen Aufgaben für sich selbst oder für andere an. Eine Aufgabe für ein anderes Mitglied gilt erst,
wenn es zustimmt. Sehen können sie nur die beiden Beteiligten. Ist ein Zeitpunkt gesetzt, erinnert das Spiel das
zuständige Mitglied einmal daran. Verlässt jemand die Crew, verschwinden die Aufgaben, die er erledigen oder
kontrollieren wollte.

## Kalender

Termine sehen alle Mitglieder. Anlegen, ändern und absagen darf sie nur, wer das Recht `calendar` hat. Zu- und
Absagen sind freiwillig. Eine Stunde vorher erhalten alle eine Benachrichtigung, außer sie haben abgesagt. Ein
verschobener Termin erinnert erneut.

Beanspruchte Planeten, Bauten und Herstellung der Crew erscheinen automatisch mit ihrem Ende. Für diese Einträge
gibt es keine Zusagen, weil niemand anwesend sein muss.

## Abstimmungen

Wer das Recht `polls` hat, stellt eine Frage mit zwei bis sechs Antworten. Er wählt, welche Ränge und Rollen
abstimmen, und eine von drei Regeln:

| Regel        | Entschieden ist die Antwort mit …                |
| ------------ | ------------------------------------------------ |
| `relative`   | den meisten Stimmen                              |
| `absolute`   | mehr als der Hälfte aller Wahlberechtigten       |
| `two_thirds` | mindestens zwei Dritteln der abgegebenen Stimmen |

Bei Gleichstand gibt es keine Entscheidung. Eine Stimme lässt sich bis zum Ende ändern. Es zählen nur Stimmen
von Mitgliedern, die am Ende noch wahlberechtigt sind. Auf Wunsch bleibt der Zwischenstand bis zum Ende verborgen.
Wer wie gestimmt hat, zeigt das Spiel nie. Das Ergebnis steht im Entscheidungsprotokoll, löst aber selbst nichts aus.

## Stellvertretung auf Zeit

Die Leitung verleiht einem Mitglied zusätzliche Rechte für höchstens 30 Tage. Ausgenommen sind Auszahlungen aus
der Kasse und das Recht, selbst Stellvertretung zu sein. Geliehene Rechte kann niemand weitergeben oder dauerhaft
machen. Die Leitung und die Stellvertretung selbst können sie jederzeit beenden.

## HTTP-Schnittstelle

`GET /api/crew/planning` liefert den Stand. Aktionen laufen über `POST /api/crew/planning/<aktion>`: `task`,
`task-status`, `remove-task`, `event`, `remove-event`, `answer`, `poll`, `vote`, `deputy`, `dismiss-deputy`.
Neue Einträge tragen eine Kennung des Clients, daher legt eine Wiederholung nichts doppelt an.
