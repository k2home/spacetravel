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
- Vitest 5 stellt den Test-Runner bereit.
- Die Werkzeuge werden über npm-Skripte ausgeführt; `npm run check` ist der gemeinsame
  Qualitätslauf.
- `package-lock.json` wird versioniert; Installationen erfolgen reproduzierbar mit
  `npm ci`.
- Dependabot überwacht npm-Abhängigkeiten und GitHub-Actions-Versionen wöchentlich.
- CI installiert ausschließlich aus dem versionierten Lockfile (`npm ci`) und verändert keine
  Abhängigkeiten oder Repository-Dateien während des Prüf-Laufs.
- `npm audit --audit-level=high` blockiert CI bei High-/Critical-Schwachstellen; Dependabot
  schlägt Updates separat per Pull Request vor.

## Alternativen und Abgrenzung

Ein konkretes Backend-Framework, Client-Build-System oder Laufzeit-Framework wird hier nicht
festgelegt. Diese Entscheidungen bleiben in den dafür vorgesehenen Roadmap-Abschnitten offen.

## Konsequenzen

Toolchain-Versionen werden in `package.json` durch kompatible Versionsbereiche und im
`package-lock.json` durch exakte aufgelöste Versionen festgelegt. Änderungen an der Toolchain
erfolgen bewusst, werden dokumentiert und müssen den vollständigen Qualitätslauf bestehen.
