# Regionale Wirtschaft

Jeder Sektor ist eine Region mit eigenen Vorräten. Preise folgen daraus, wie knapp eine Ware dort ist. Die
Simulation steht in `src/server/economy/simulation.ts`, alle Werte in `economyConfig` und `goods`.

## Preisbildung

Der Preis einer Ware ist ihr Grundpreis mal einem Knappheitsfaktor. Der Faktor ist eins beim üblichen
Vorrat, steigt bis zwei bei Mangel und sinkt bis einhalb bei Überfluss (`src/shared/pricing.ts`). Dazu
kommen die Abweichung der einzelnen Station (bis 25 %) und der Ruf des Spielers.

Stationen verkaufen für mindestens 30 % mehr, als sie zahlen, bei bestem Ruf für 17 % mehr. Es zählt der Vorrat nach
dem Geschäft. Hin- und Herhandeln an einem Ort bringt deshalb nie Gewinn, auch nicht in kleinen Schritten
oder mit mehreren Spielern. Ein Test prüft das. Gewinn entsteht durch Transport und durch Herstellung.

Der Client zeigt den erwarteten Preis und sendet ihn mit. Hat sich der Markt zum Nachteil des Spielers
bewegt, bricht das Geschäft mit `PRICE_CHANGED` ab. Den gebuchten Preis berechnet immer der Server.

## Ablauf einer Stunde

Die Wirtschaft rechnet in Stundenschritten:

1. Lieferungen treffen ein.
2. Minen fördern, Fabriken verarbeiten Rohstoffe der Region nach denselben Rezepten wie Spieler.
3. Die Bevölkerung verbraucht. Die Nachfrage schwankt mit der Konjunktur, hohe Preise dämpfen sie.
4. Ferne Lieferanten gleichen einen kleinen Teil der Abweichung vom üblichen Vorrat aus.
5. NPC-Händler bringen Ware in Nachbarregionen, die mindestens 25 % mehr zahlen. Das dauert sechs Stunden.
6. Krisen beginnen oder enden.

Produktion und Verbrauch unterscheiden sich je Region. Fraktionen, die dort Gebiete halten, fördern ihre
Spezialität: die Bergbaugilde Erze, die Forschungsunion Kristalle und Schaltkreise, die Handelsliga
Metallplatten und Legierungen, die Grenzallianz Wasser und Treibstoffe.

## Krisen

| Krise           | Wirkung                                                                  |
| --------------- | ------------------------------------------------------------------------ |
| Streik          | Kaum Erze                                                                |
| Energiekrise    | Weniger Treibstoffe bei höherem Verbrauch, Fabriken und Minen gedrosselt |
| Wasserkrise     | Weniger Wasser bei höherem Verbrauch                                     |
| Handelsblockade | Keine NPC-Händler, kaum ferne Lieferungen                                |
| Seuche          | Minen und Fabriken arbeiten weniger, mehr Wasserverbrauch                |

Knappe Waren, laufende Krisen und Krisen in Nachbarregionen erhöhen die Gefahr einer weiteren Krise. Bis
zu drei überlagern sich, ihre Wirkungen multiplizieren sich. Eine Krise dauert ein bis vier Tage.

## Speicherung und Offline-Fortschritt

Eine Region wird mit dem ersten angelegten Schiff in `market_regions` gespeichert. Davor berechnet der
Server sie aus dem Seed der Galaxie. `economy_clock` hält die letzte gerechnete Stunde fest. Ein Hintergrundjob holt fehlende
Stunden nach, auch nach einem Serverstillstand, dann bis zu 30 Tage. Mehrere Prozesse rechnen jede Stunde
nur einmal.

Geschäfte von Spielern ändern den Vorrat sofort und in derselben Transaktion wie Ware und Geld.

Alle `economyConfig.history.ticks` Stunden hält `market_price_history` die Bestände der Region fest, sieben Tage lang.
Daraus entsteht der Preisverlauf einer Station.

## Preisvorschläge

Für eigene Angebote schlägt der Server Preise vor (`src/server/market/advice.ts`). Sie berücksichtigen
den regionalen Markt, Verkäufe zwischen Spielern der letzten sieben Tage, Konkurrenzangebote und
Kaufgesuche an der Station. Den Preis legt immer der Spieler fest.

## Testökonomien

Die Simulation hängt nur von Seed, Region und Stunde ab. `tests/regions.test.ts` baut daraus neun
Nachbarregionen und prüft Wiederholbarkeit, Grenzen über drei Monate und die Wirkung von Krisen.

## Noch nicht enthalten

- Regionale Währungen und Wechselkurse im Spiel.
- NPC-Handelsschiffe, die auf der Karte sichtbar sind.
- Einfluss von Kriegen und Gebietswechseln der Fraktionen.
