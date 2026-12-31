# Autonome Schiffsaufträge

Ein Schiff mit Navigationscomputer arbeitet eine Liste von bis zu zehn Schritten selbst ab, auf Wunsch immer wieder.
Jeder Schritt nennt ein System und eine Aufgabe:

- nur anfliegen,
- verkaufen: eine Ware oder alle Handelswaren, mit freiwilligem Mindestpreis,
- einkaufen: eine Ware mit Menge und freiwilligem Höchstpreis, höchstens so viel, wie in den Frachtraum passt,
- abbauen, bis der Frachtraum voll ist.

Das Schiff tankt, wo es möglich ist, und plant fehlende Tankstopps selbst ein. Reisen kosten wie sonst
[Betriebskosten](ship-care.md). Ausrüstung und Verbrauchsgüter bleiben beim Verkauf aller Waren an Bord.

## Ablauf auf dem Server

Die Hintergrundaufgabe `ship-orders` führt alle 15 Sekunden fällige Aufträge aus der Tabelle `ship_orders` aus, auch
wenn der Spieler nicht angemeldet ist. Sie benutzt dieselben Befehle wie der Spieler, es gelten also alle Prüfungen.
Feste Schlüssel je Schritt verhindern doppelte Käufe und Verkäufe, auch bei mehreren Prozessen.

- Vorübergehende Hindernisse wie ein ungünstiger Preis: neuer Versuch nach 1, 5, 15, 30 und 60 Minuten, danach Pause.
- Andere Hindernisse wie fehlender Treibstoff: sofortige Pause. Beides meldet eine Benachrichtigung mit Grund.
- Während ein Auftrag läuft, entfallen die Meldungen zu Ankunft und beendetem Abbau.
- Bei Angriffen wartet das Schiff auf den Spieler oder kämpft, wenn das eingestellt ist, selbst.
- Eigene Reisebefehle bleiben möglich. Danach kehrt das Schiff zum aktuellen Schritt zurück.
- Verkauf, Verlust oder Rückgabe des Schiffs beenden den Auftrag.

## HTTP-Schnittstelle

| Methode und Pfad | Zweck |
| --- | --- |
| `GET /api/ships/orders` | Aufträge, mögliche Ziele, Waren und Rohstoffe |
| `PUT /api/ships/orders` | Auftrag mit `shipId`, `steps`, `repeating` und `autoCombat` starten oder ersetzen |
| `POST /api/ships/orders` | `action`: `pause`, `resume` oder `cancel` |

## Vorläufige Annahmen

Voraussetzung, Zahl der Schritte und Wartezeiten stehen in `orderConfig` (`src/server/ships/orders.ts`) und gelten, bis
Abschnitt 23 der Roadmap sie festlegt. Aufträge haben außer den Betriebskosten keinen Aufpreis.

## Noch nicht enthalten

- Umladen in Lager und Basen, Missionen und Herstellung als Schritte.
- Aufträge für ganze Flotten und gemeinsame Handelsrouten der Crew.
