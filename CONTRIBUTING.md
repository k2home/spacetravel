# Mitwirken

## Voraussetzungen

- Node.js 22 oder neuer
- npm 10 oder neuer

## Lokaler Ablauf

```bash
npm ci
npm run check
```

`npm run dev` startet derzeit nur den TypeScript-Watch-Modus für den Platzhalter-Einstiegspunkt.
Da die Anwendungs- und Serverlaufzeit noch nicht implementiert ist, startet damit noch kein Spiel
oder Server. Ein ausführbarer Entwicklungs- und Startablauf folgt mit Phase 2.

`npm run check` muss vor einem Pull Request erfolgreich sein. Neue Logik benötigt passende
automatisierte Tests. Tests dürfen keine Secrets oder Produktionsdaten enthalten.

## Branches und Commits

- Änderungen erfolgen auf einem kurzlebigen Branch, nicht direkt auf `main`.
- Branch-Namen beschreiben Bereich und Zweck, z. B. `phase-1/engineering-foundations`.
- Commits verwenden kurze, imperative Nachrichten.
- Ein Arbeitspaket wird erst nach erfolgreicher Prüfung und Review als umgesetzt markiert.

## Pull Requests

Jeder Pull Request beschreibt Zweck, Umfang, relevante Roadmap-Punkte, Testnachweise und bekannte
Einschränkungen. Änderungen an Anforderungen oder Architekturentscheidungen müssen in Roadmap
und/oder ADR nachvollziehbar sein.
