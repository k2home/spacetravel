# ADR-0001: Bestehende Architekturgrundlagen festhalten

- Status: Angenommen (bestehende Roadmap-Entscheidungen)
- Datum: 2026-12-29

## Kontext

Die Roadmap legt zentrale Architekturprinzipien und Basistechnologien fest. Diese Entscheidungen
werden hier auffindbar zusammengefasst, ohne offene Details vorwegzunehmen.

## Entscheidung

- TypeScript ist die gemeinsame Programmiersprache.
- Das Backend startet als modularer Monolith mit klaren Modulgrenzen und expliziten Schnittstellen.
- React bildet die Browseroberfläche; PixiJS übernimmt spezialisierte 2D-Grafik.
- PostgreSQL ist die persistente Datenbank; Drizzle ist die Datenzugriffsschicht.
- Der Spielserver zielt auf Linux.
- Der Client ist nicht autoritativ für spielrelevante Zustände.

## Bewusst offen

Backend-Framework, Build-Systeme einzelner Laufzeitbereiche, Echtzeittransport,
Validierungsbibliothek, Scheduler, Cache und konkrete Deployment-Architektur bleiben offen, bis
die zuständigen Roadmap-Arbeitspakete sie anhand der Anforderungen entscheiden.

## Konsequenzen

Neue technische Entscheidungen müssen mit dieser ADR und der Roadmap konsistent sein. Änderungen
an Grundentscheidungen benötigen eine neue ADR; die Historie wird nicht überschrieben.
