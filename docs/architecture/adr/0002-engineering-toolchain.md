# ADR-0002: TypeScript-Engineering-Toolchain

- Status: Angenommen
- Datum: 2026-12-29

## Kontext

Das Repository benötigt eine lokal und in CI ausführbare Basis für Formatierung, statische
Analyse, Typprüfung, Tests und Build. Produktarchitektur und Backend-Framework sollen dadurch
nicht vorweggenommen werden.

## Entscheidung

- Node.js 22 oder neuer und npm 10 oder neuer dienen als Entwicklungsruntime und Paketmanager.
- TypeScript wird im strikten Modus mit NodeNext-Modulauflösung verwendet.
- ESLint mit typescript-eslint prüft TypeScript-Regeln.
- Prettier übernimmt Formatierung.
- Vitest stellt den Test-Runner bereit.
- Die Werkzeuge werden über npm-Skripte ausgeführt; `npm run check` ist der gemeinsame
  Qualitätslauf.

## Alternativen und Abgrenzung

Ein konkretes Backend-Framework, Client-Build-System oder Laufzeit-Framework wird hier nicht
festgelegt. Diese Entscheidungen bleiben in den dafür vorgesehenen Roadmap-Abschnitten offen.

## Konsequenzen

Direkte Entwicklungsabhängigkeiten sind in `package.json` exakt versioniert. Nach dem ersten
lokalen `npm install` ist die erzeugte `package-lock.json` einzuchecken; CI verwendet
anschließend `npm ci`. Änderungen an der Toolchain erfolgen bewusst und werden dokumentiert.
