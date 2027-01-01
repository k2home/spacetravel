# Erkundung

Spieler scannen Systeme mit einem Schiff vor Ort, untersuchen gefundene Orte und verkaufen die Daten.
Regeln und Werte stehen in `src/server/exploration/rules.ts`, der Ablauf in `service.ts` daneben.

## Sichtbarkeit

| System | Für alle sichtbar |
| --- | --- |
| Bewohnt | Name, Stern, Planeten und Orte |
| Unbewohnt, noch nicht entdeckt | Name, Position und Stern |
| Unbewohnt, entdeckt | wie bewohnt, dazu Entdecker und Zeitpunkt |

Der persönliche Status ist „unbekannt“, „bekannt“ (öffentlich verzeichnet oder selbst gescannt) oder
„vollständig erkundet“ (Tiefenscan und alle Orte untersucht).

## Scans

| Stufe | Voraussetzung | Ergebnis |
| --- | --- | --- |
| Einfach | Schiff im System | Orte ohne Anomalien, Zahl unklarer Signale |
| Tief | Modul Tiefenscanner oder Kartografie ab Stufe 5 | alle Orte und Rohstoffvorkommen je Planet |

Ein erneuter Scan aktualisiert die Daten. Ein einfacher Scan ersetzt keinen Tiefenscan. Der erste Scan
trägt das System als entdeckt ein. In unbewohnten Systemen erhält der Erstentdecker 100 Credits.

## Funde

Jeder Spieler kann jeden Ort einmal untersuchen. Der Fund folgt aus der Kennung des Ortes. Reicht der
Frachtraum nicht, bleibt der Ort unberührt.

| Ort | Fund |
| --- | --- |
| Orbitale Einrichtung | 3 bis 8 Titanerz |
| Wrack | 2 bis 6 Metallplatten und ein Schaltkreis |
| Anomalie | 1 bis 3 Kristalle, in jedem fünften Fall ein Artefakt |
| Siedlung | 5 Ruf bei der örtlichen Fraktion |

## Sonden

Eine Erkundungssonde aus der Werkstatt untersucht ein System, ohne dass ein Schiff hinfliegt. Sie startet aus dem
Frachtraum eines Schiffs, das höchstens 40 Entfernungseinheiten entfernt liegt, und liefert einen einfachen Scan. Als
entdeckt gilt ein System erst, wenn ein Schiff vor Ort scannt. Orte lassen sich ebenfalls nur vor Ort untersuchen.

## Daten weitergeben

Im Logbuch lassen sich die Daten eines Systems mit Freunden teilen oder für alle veröffentlichen. Veröffentlichte Daten
erscheinen in der Systemansicht aller Spieler, die weniger wissen, und lassen sich ins eigene Logbuch übernehmen. Bessere
Daten ersetzen dort schlechtere, nie umgekehrt. Das Logbuch nennt die Quelle. Stationen bezahlen nur eigene Scans.

## Einzigartige Entdeckungen

Etwa jede hundertste Anomalie birgt ein Geheimnis. Es zeigt sich nach der Untersuchung. Zum Lösen braucht das Schiff vor
Ort einen Tiefenscanner und drei unbekannte Artefakte im Frachtraum. Wer es zuerst löst, erhält ein Relikt und 2.500
Credits. Jedes der sechs Relikte gibt es nur einmal in der ganzen Galaxie; der Ort nennt danach den Finder. Ein Relikt
ist ein normaler Gegenstand und lässt sich handeln oder verlieren.

## Datenverkauf

Eine Station zahlt für einfache Daten 5 und für Tiefendaten 25 Credits, bei unbewohnten Systemen das
Sechsfache. Innerhalb von 30 Tagen sinkt der Wert auf die Hälfte. Jede Stufe wird je Spieler einmal
bezahlt; ein späterer Tiefenscan bringt nur die Differenz.

## HTTP-Schnittstelle

| Aufruf | Zweck |
| --- | --- |
| `GET /api/exploration/system` | eigener Stand zu einem System |
| `POST /api/exploration/scan` | System scannen |
| `POST /api/exploration/investigate` | Ort untersuchen |
| `GET /api/exploration/log` | Logbuch |
| `POST /api/exploration/sale` | Daten verkaufen |
| `POST /api/exploration/probe` | Sonde von einem Schiff starten |
| `POST /api/exploration/share` | Daten mit `friendId` teilen |
| `POST /api/exploration/publication` | Daten veröffentlichen |
| `POST /api/exploration/adopt` | Veröffentlichte Daten übernehmen |
| `POST /api/exploration/solve` | Geheimnis eines Ortes lösen |

## Vorläufige Annahmen

Alle Werte und Funde gelten, bis Abschnitt 23 der Roadmap sie festlegt.

## Noch nicht enthalten

- Übernahme des Fortschritts bei einem Wechsel der Generatorversion.
- Der Rohstoffabbau zeigt Vorkommen am Standort weiterhin ohne Tiefenscan.
