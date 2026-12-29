# ADR 0008: Deterministische prozedurale Galaxie

- Status: Angenommen
- Datum: 2026-12-29

## Kontext

Die Galaxie ist räumlich dreidimensional, sehr groß und wird bei Bedarf erzeugt. Generierte Inhalte müssen reproduzierbar bleiben, auch wenn Sektoren parallel oder in anderer Reihenfolge angefordert werden. Bereits entdeckte Systeme dürfen durch spätere Generatorupdates nicht unbemerkt verändert werden.

## Entscheidung

- SHA-256 leitet kanonische Sektor- und System-Seeds sowie stabile IDs aus Root-Seed, Generatorversion und Koordinaten ab.
- Generatoren sind explizit versioniert; die aktive Version wird bei neuen Sektoren gespeichert.
- Nicht persistierte Sektoren werden deterministisch on-demand berechnet. Entdeckungen materialisieren Sektor-Metadaten, System, Entdeckungsdatensatz und Ereignis atomar.
- PostgreSQL-Unique-Constraints und Transaktionen sichern parallele Erstentdeckungen.
- Erstentdecker werden nur für Systeme ohne generierte dauerhafte NPC-Präsenz vergeben; Entdeckung und Eigentum bleiben getrennt.

## Konsequenzen

Der Betreiber muss einen stabilen Root-Seed konfigurieren. Generatorversionen dürfen nach Veröffentlichung nicht verändert werden; neue Versionen werden additiv registriert. Eine explizite Migration vorhandener Weltinhalte bleibt ein eigener, geprüfter Vorgang.
