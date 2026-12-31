# Handelsrouten der Crew

Ein freies Crew-Schiff mit Navigationscomputer kann einer Route folgen, ohne dass ein Mitglied es steuert. Die Route ist
ein [Schiffsauftrag](ship-orders.md) mit denselben Schritten: anfliegen, einkaufen, verkaufen und abbauen. Eingestellt
wird sie auf der Seite „Schiffe der Crew“ (`#/crew/ships`) mit dem Recht `trade_routes`.

- Käufe, Betriebskosten und eine Bergung zahlt die Crew-Kasse, Erlöse gehen dorthin. Im Kassenbuch steht dabei kein
  Mitglied.
- Die Route gehört der Crew. Sie läuft unverändert weiter, wenn das Mitglied geht, das sie angelegt hat.
- Bei Angriffen kämpft das Schiff selbst. Gefahren unterwegs umfliegt es, Funde lässt es liegen.
- Solange die Route besteht, kann niemand das Schiff übernehmen oder verkaufen. Endet sie, ist es wieder frei. Eine
  laufende Reise geht weiter.
- Endet eine Route, pausiert sie oder geht das Schiff verloren, erhalten alle Mitglieder eine Benachrichtigung.

## Umsetzung

`src/server/crews/routes.ts` prüft Mitgliedschaft und Recht. Während der Route ist `crew_ships.autopilot` gesetzt, und der
Zustand des Schiffs liegt in einem Spielerzustand, dessen Kennung die der Crew ist. Reisen, Abbau, Handel und Kampf
arbeiten dadurch mit denselben Befehlen wie bei Spielern. Ein Konto, ein Startguthaben oder ein erstes Schiff erhält die
Crew dabei nicht. Kehrt das letzte Schiff zurück, wird der Zustand gelöscht.

| Methode und Pfad | Zweck |
| --- | --- |
| `GET /api/crew/ships/orders` | Freie Schiffe und Schiffe auf Routen, mögliche Ziele und Waren |
| `PUT /api/crew/ships/orders` | Route mit `shipId`, `steps` und `repeating` starten oder ersetzen |
| `POST /api/crew/ships/orders` | `action`: `pause`, `resume` oder `cancel` |

## Vorläufige Annahmen

Es gelten die Werte aus `orderConfig`. Beim Handel auf Routen zählt neutraler Ruf, weil kein Mitglied handelt.
