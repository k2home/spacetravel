# Browser-Client

## Technologie und Grenzen

Der Browserclient verwendet React und React Router. Vite stellt den Entwicklungsserver bereit
und erzeugt den statischen Client-Build unter dist/client. Die serverseitige TypeScript-Ausgabe
bleibt unter dist/server.

Der Client ist eine Präsentations- und Interaktionsschicht. Er ist niemals maßgeblich für
Spielzustände, Besitz, Inventare, Ressourcen, Preise, Reisezeiten oder Ergebnisse. Solche Daten
werden erst nach Anbindung der jeweiligen serverseitigen APIs dargestellt. Eine optimistische
Darstellung darf erst nach Implementierung eines sicheren Rollbacks und anschließenden Abgleichs
eingesetzt werden.

## Lokale Entwicklung

Voraussetzungen sind die in CONTRIBUTING.md festgelegten Node.js- und npm-Versionen.

```sh
npm ci
npm run dev
```

In einem zweiten Terminal:

```sh
npm run dev:client
```

Vite läuft standardmäßig auf http://127.0.0.1:5173. Die Systemendpunkte /health,
/ready und /time werden zum lokalen Backend auf Port 3000 weitergeleitet.

## Routing

Einladungs- und Passwort-Reset-Mails verweisen auf die Hash-Routen `#/invite/accept` und `#/password/reset`. Diese Links funktionieren ohne serverseitigen HTML-Fallback und übergeben ihre Einmal-Tokens als Routen-Queryparameter.

Die Client-Routen werden derzeit mit Hash-Routing verwaltet. Das ist eine bewusste
Übergangslösung, solange der bestehende HTTP-Server keine statische Client-Auslieferung mit
History-Fallback bereitstellt. Der Einstieg ist src/client/routing.tsx; die Shell und
Ansichten liegen unter src/client/shell und src/client/views.

## Qualitätsprüfungen und Build

- npm run typecheck prüft Client- und Server-TypeScript gemeinsam.
- npm test prüft unter anderem die registrierten Client-Routen.
- npm run build baut zuerst den Server und danach den Browserclient.
- npm run dev:client startet nur den Client-Entwicklungsserver; das Backend wird separat
  gestartet.

Die Spielbereichsseiten sind derzeit bewusst Platzhalter. Sie behaupten keine Verbindung zu
Spielsystemen, die noch nicht implementiert sind.
