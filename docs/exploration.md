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
| Tief | Modul Tiefenscanner | alle Orte und Rohstoffvorkommen je Planet |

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

## Vorläufige Annahmen

Alle Werte und Funde gelten, bis Abschnitt 23 der Roadmap sie festlegt.

## Noch nicht enthalten

- Sonden, Teilen von Daten und bewusstes Veröffentlichen.
- Baupläne, Technologien und galaxisweit einzigartige Entdeckungen.
- Übernahme des Fortschritts bei einem Wechsel der Generatorversion.
- Der Rohstoffabbau zeigt Vorkommen am Standort weiterhin ohne Tiefenscan.
