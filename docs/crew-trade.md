# Gemeinsamer Handel der Crew

Wer ein Crew-Schiff steuert, handelt mit dessen Fracht für die Crew. Es gibt dafür keine eigene Seite: Auf der
Handelsseite ist der Frachtraum mit „(Crew)“ gekennzeichnet. Entscheidend ist immer das Lager, aus dem verkauft oder in
das gekauft wird. Die Regeln stecken in `src/server/market/service.ts`, `src/server/crews/trading.ts` und
`src/server/crews/rights.ts`.

## Geld und Protokoll

Käufe zahlt vollständig die Crew-Kasse, Erlöse und erstattete Reservierungen gehen dorthin. Jeder Handel läuft in einer
Transaktion, die zuerst die Crew sperrt, das Recht des Mitglieds prüft und am Ende die Veränderung der Kasse als Eintrag
`trade` ins Kassenbuch schreibt. Das gilt auch, wenn Fremde ein Angebot der Crew kaufen; dann nennt der Eintrag kein
Mitglied. Jede Aktion steht zusätzlich im Aktionsprotokoll. Große Käufe melden sich wie andere hohe Ausgaben.

## Rechte

| Recht | Erlaubt |
| --- | --- |
| `trade` | An Stationen kaufen und verkaufen, Angebote von Spielern kaufen, Kaufgesuche beliefern |
| `trade_offers` | Angebote, Kaufgesuche und Shops der Crew anlegen, ändern und zurückziehen |

Angebote und Kaufgesuche der Crew bleiben bestehen, wenn das Mitglied geht, das sie eingestellt hat.

## Schutz der Fracht

Fracht aus einem Crew-Schiff darf in andere Schiffe, Basen und das Lager derselben Crew. In persönliche Lager kommt sie
nur mit dem Recht `storage_goods`. Für persönliche Zwecke ist sie gesperrt: Direkthandel, eigene Forschung, Baupläne,
eigene Basen, Lieferungen an Ereignisse und Missionen mit gewöhnlichen Waren.

Niemand kann allein beide Seiten eines Handels bestimmen: Für die Crew lässt sich nichts aus eigenen Angeboten kaufen,
und wer das Recht `trade_offers` hat, handelt nicht privat mit seiner Crew.

## Auflösung

Offene Angebote werden geschlossen. Reserviertes Geld kommt zurück, Waren werden wie das übrige Lager verkauft.

## Vorläufige Annahmen

- Stationen rechnen bei Verkäufen der Crew an Spieler mit neutralem Ruf ab, also mit drei Prozent Gebühr. Beim Handel
  mit der Station selbst zählt der Ruf des steuernden Mitglieds.

## Noch nicht enthalten

- Handelsrouten, die ohne steuerndes Mitglied laufen.
- Eigene Stationslager der Crew; vor Ort zählt nur ein Crew-Schiff.
