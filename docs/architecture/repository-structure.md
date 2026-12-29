# Repository-Struktur

Die folgende Struktur definiert Verantwortlichkeiten. Verzeichnisse für noch nicht implementierte
Fachmodule werden erst angelegt, wenn sie konkreten Inhalt erhalten.

```text
.
├── .github/workflows/       # CI und GitHub-Pages-Deployment
├── docs/architecture/       # Architekturübersicht und ADRs
├── src/
│   ├── client/              # Browserclient (später React/PixiJS)
│   ├── server/              # Serverlaufzeit und Anwendungsfälle
│   │   └── accounts/        # Konten, Einladungen, Sessions und Identitätsadapter
│   └── shared/              # bewusst geteilte, plattformneutrale Verträge
├── tests/                   # automatisierte Tests
├── .env.example             # nicht geheime Konfigurationsvorlage
├── package.json             # Skripte und Entwicklungswerkzeuge
└── roadmap.md               # verbindliche Produkt- und Technik-Roadmap
```

## Verantwortlichkeiten

- `client` enthält Darstellung und clientseitige Interaktion; niemals Autorität über Spielzustände.
- `server` enthält Anwendungsfälle und serverautoritatives Verhalten.
- `shared` enthält nur tatsächlich gemeinsam benötigte, plattformneutrale Typen und Verträge.
- `tests` enthält Tests, die mehrere Module oder die Toolchain als Ganzes prüfen.
- `docs/architecture/adr` enthält nummerierte Architekturentscheidungen.

Die Verzeichnisse sind Zielgrenzen, keine Aufforderung zu leeren Modulen oder vorzeitigen
Abstraktionen. Fachmodule werden nach fachlicher Verantwortung geschnitten.

## Qualitätsgrenzen

TypeScript läuft im strikten Modus. Prettier übernimmt Formatierung, ESLint statische Regeln und
Vitest die Tests. `npm run check` führt Formatprüfung, Linting, Typecheck, Tests und Build aus.
Secrets gehören ausschließlich in lokale Umgebungsvariablen oder einen geeigneten Secret Store.
