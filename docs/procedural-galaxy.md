# Prozedurale Galaxie und Weltgenerierung (Phase 5)

## Modell

Die Welt ist hierarchisch organisiert: Galaxie → 3D-Sektoren → Sternensysteme → Sterne und Planeten. Die Sternkarte ist eine Projektion der drei Raumkoordinaten. Sektoren enthalten 24–96 Systeme; Systeme besitzen 1–10 Planeten. Die Dichte folgt einer deterministischen Spiralstruktur mit Kern, Armen, Clustern und dünn besiedelten Regionen.

## Seeds und Determinismus

Der Betreiber konfiguriert GALAXY_SEED (16–256 Zeichen, case-sensitive). Der Wert muss über alle Deployments und Backups hinweg stabil bleiben; ein Wechsel erzeugt eine andere Welt und wird nicht automatisch migriert. Sektor-Seeds werden als SHA-256 aus Root-Seed, Generatorversion und kanonischen 3D-Koordinaten abgeleitet. Hashbasierte Zufallsfolgen sind lokal je Sektor/System; Reihenfolge und parallele Aufrufe verändern keine Ergebnisse. IDs sind stabile SHA-256-basierte Identitäten mit Typpräfix. Generatorversionen werden in einem additiven Registry geführt. Version 1 bleibt als eigene Implementierung erhalten; bei einem Update wird eine neue Generatorfunktion ergänzt, statt die bestehende zu verändern. Bereits materialisierte Sektoren werden mit ihrer gespeicherten Version rekonstruiert, neue Sektoren verwenden die aktuelle Version. Versionsmetadaten stehen auf Sektor-, System-, Stern-, Planeten- und Ortsebene.

## Materialisierung und Erstentdeckungen

Nicht entdeckte Sektoren/Systeme werden nur berechnet. Bei der ersten Entdeckung werden Sektor, System, Entdeckungsdatensatz und idempotentes Weltereignis in einer PostgreSQL-Transaktion materialisiert. Eindeutige Schlüssel und Fremdschlüssel verhindern Duplikate und verwaiste Daten. Vorhandene Sektoren werden nicht überschrieben; abweichender Seed oder Generatorversion führt zu einem Konflikt.

Erstentdecker-Auszeichnungen werden ausschließlich für Systeme ohne generierte dauerhafte NPC-Präsenz vergeben. Eindeutige Entdeckungszeilen lösen konkurrierende Erstentdeckungen auf; spätere Entdecker ändern den Datensatz nicht. Entdeckung und Eigentum sind getrennt.

## Betrieb

Migration: npm run db:migrate; Diagnose: npm run db:diagnose; Gesamtprüfung: npm run check. Der Service wird als world.galaxy bereitgestellt und verwendet die bestehende PostgreSQL-Verbindung.

## Öffentliche Entdeckungsansicht und API

Authentifizierte Spieler entdecken Systeme über `POST /api/world/systems/discover` mit `x`, `y`, `z` und `systemId`. Der Server prüft die Systemzugehörigkeit und verwendet die Account-ID der Session. `GET /api/world/systems/discovery?systemId=...` gibt ausschließlich den öffentlichen Entdeckungsstatus, Zeitpunkt, optional den Spielernamen und die Erstentdecker-Auszeichnung zurück; Seed, NPC-Status und interne Generatorwerte werden nicht offengelegt. Die Schreibroute verlangt die Berechtigung `world:discover`. Ungültige System-IDs werden als Validierungsfehler abgewiesen; Systeme außerhalb des angegebenen Sektors und Seed-/Versionskonflikte erhalten konflikt- bzw. ressourcenbezogene HTTP-Fehler.
