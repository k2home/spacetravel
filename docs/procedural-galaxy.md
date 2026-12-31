# Prozedurale Galaxie und Weltgenerierung (Phase 5)

## Modell

Die Welt ist hierarchisch organisiert: Galaxie → 3D-Sektoren → Sternensysteme → Sterne und Planeten. Die Sternkarte ist eine Projektion der drei Raumkoordinaten. Sektoren enthalten 24–96 Systeme; Systeme besitzen 1–10 Planeten. Die Dichte folgt einer deterministischen Spiralstruktur mit Kern, Armen, Clustern und dünn besiedelten Regionen. Generatorversion 2 berücksichtigt zusätzlich die vertikale Ausdehnung der Scheibe.

## Seeds und Determinismus

Der aktuelle Generator ist Version 2. Der Betreiber konfiguriert GALAXY_SEED (16–256 Zeichen, case-sensitive). Der Wert muss über alle Deployments und Backups hinweg stabil bleiben; ein Wechsel erzeugt eine andere Welt und wird nicht automatisch migriert. Sektor-Seeds werden als SHA-256 aus Root-Seed, Generatorversion und kanonischen 3D-Koordinaten abgeleitet. Hashbasierte Zufallsfolgen sind lokal je Sektor/System; Reihenfolge und parallele Aufrufe verändern keine Ergebnisse. IDs sind stabile SHA-256-basierte Identitäten mit Typpräfix. Generatorversionen werden in einem additiven Registry geführt. Version 1 bleibt unverändert für bereits materialisierte Welten erhalten. Version 2 ist die aktuelle Version und ergänzt eine vertikale Dichteabnahme der galaktischen Scheibe; dadurch werden weit ober- und unterhalb der Scheibe liegende Sektoren als dünn besiedelt klassifiziert. Bei jedem Update wird eine neue Generatorfunktion ergänzt, statt veröffentlichte Implementierungen zu verändern. Bereits materialisierte Sektoren werden mit ihrer gespeicherten Version rekonstruiert, neue Sektoren verwenden die aktuelle Version. Versionsmetadaten stehen auf Sektor-, System-, Stern-, Planeten- und Ortsebene. Die Tests sichern die Reproduzierbarkeit beider Versionen, die unveränderte Verfügbarkeit von Version 1, die vertikale Verteilung in Version 2 sowie parallele Generierungsaufrufe ab.

## Materialisierung und Erstentdeckungen

Nicht entdeckte Sektoren/Systeme werden nur berechnet. Bei der ersten Entdeckung werden Sektor, System, Entdeckungsdatensatz und idempotentes Weltereignis in einer PostgreSQL-Transaktion materialisiert. Eindeutige Schlüssel und Fremdschlüssel verhindern Duplikate und verwaiste Daten. Vorhandene Sektoren werden nicht überschrieben; abweichender Seed oder Generatorversion führt zu einem Konflikt.

Erstentdecker-Auszeichnungen werden ausschließlich für Systeme ohne generierte dauerhafte NPC-Präsenz vergeben. Eindeutige Entdeckungszeilen lösen konkurrierende Erstentdeckungen auf; spätere Entdecker ändern den Datensatz nicht. Entdeckung und Eigentum sind getrennt.

## Betrieb

Migration: npm run db:migrate; Diagnose: npm run db:diagnose; Gesamtprüfung: npm run check. Der Service wird als world.galaxy bereitgestellt und verwendet die bestehende PostgreSQL-Verbindung.

## Öffentliche Entdeckungsansicht und API

Der Browserclient lädt die nicht persistierte Sektorvorschau über
`GET /api/world/sectors/preview?x=…&y=…&z=…`. Die Antwort enthält nur die für die
Darstellung benötigten öffentlichen System-, Stern-, Planeten- und Ortsdaten; interne
Sektor-/System-Seeds werden nicht ausgegeben. Koordinaten müssen ganzzahlig und innerhalb
des festgelegten Koordinatenbereichs liegen. Eine Vorschau materialisiert keine Daten und
erzeugt keine Entdeckung.

Authentifizierte Spieler entdecken Systeme über `POST /api/world/systems/discover` mit `x`, `y`, `z` und `systemId`. Der Server prüft die Systemzugehörigkeit und verwendet die Account-ID der Session. `GET /api/world/systems/detail?x=…&y=…&z=…&systemId=…` liefert ein einzelnes generiertes System als öffentliches DTO mit Stern, Planeten und Orten, aber ohne interne NPC-Präsenzdaten.
`GET /api/world/events/recent?limit=…` liefert die jüngsten öffentlichen Systementdeckungen (maximal 50) aus dem Ereignisjournal, einschließlich Systemname, Sektorkoordinaten und Entdeckeranzeige. Der Endpunkt gibt keine internen Seeds oder Kontokennungen aus.
`GET /api/world/systems/discoveries?ids=...` liefert die öffentlichen Entdeckungsmarkierungen für bis zu 96 System-IDs in einer gebündelten Abfrage.
`GET /api/world/systems/discovery?systemId=...` gibt ausschließlich den öffentlichen Entdeckungsstatus, Zeitpunkt, optional den Spielernamen und die Erstentdecker-Auszeichnung zurück; Seed, NPC-Status und interne Generatorwerte werden nicht offengelegt. Die Schreibroute verlangt die Berechtigung `world:discover`. Ungültige System-IDs werden als Validierungsfehler abgewiesen; Systeme außerhalb des angegebenen Sektors und Seed-/Versionskonflikte erhalten konflikt- bzw. ressourcenbezogene HTTP-Fehler.

Die Integrationstests prüfen die Ereignisprojektion gegen tatsächlich registrierte Entdeckungen und validieren die Begrenzung der Abfragegröße.

Die lokale Planetenoberfläche wird mit Generatorversion 1 deterministisch aus der Planeten-ID
abgeleitet. Sie liefert ein 48×32-Geländeraster und bis zu vier geeignete Landestellen;
Gasriesen erhalten keine Landestellen. Der interne Seed wird nicht ausgegeben. Der Endpunkt
`GET /api/world/planets/surface?x=…&y=…&z=…&systemId=…&planetId=…` prüft die Zugehörigkeit
des Planeten zum generierten System und liefert nur das öffentliche Oberflächenmodell.
Landung, Gebäude und Besitz sind nicht Teil dieses Datensatzes. Monde und Landungen beschreibt
[Monde, lokale Orte und Landestellen](local-places.md).
