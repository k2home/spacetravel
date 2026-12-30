# ADR-0009: Browser-Client-Grundstruktur und Routing

- Status: Angenommen
- Datum: 2026-12-29

## Kontext

Phase 6 benötigt einen eigenständigen Browserclient. Das Backend besitzt bereits einen eigenen
HTTP-Router und liefert API-/Systemantworten als JSON. Eine statische Client-Auslieferung mit
SPA-Fallback ist dort noch nicht implementiert. Die Client-Grundlage soll deshalb ohne Änderung
der bestehenden Server-Routen startbar und baubar sein.

## Entscheidung

- React bildet die interaktive Browseroberfläche.
- Vite übernimmt den Entwicklungsserver und den produktiven Client-Build.
- React Router verwaltet die Client-Routen.
- PixiJS 8 übernimmt spezialisiertes 2D-Rendering; semantische SVG-Overlays halten zentrale Auswahlaktionen tastaturbedienbar.
- In der ersten Ausbaustufe wird Hash-Routing verwendet. Damit funktionieren direkte Navigation,
  Reloads und unbekannte Client-Routen auch dann, wenn der bestehende Server noch keinen
  HTML-Fallback für Client-Routen anbietet.
- Der Client-Build wird nach dist/client geschrieben. Der TypeScript-Serverbuild bleibt davon
  getrennt und erzeugt weiterhin dist/server.
- Die lokale Vite-Entwicklung proxyt die bestehenden Systemendpunkte zum lokalen Backend.
- Der Client zeigt keine erfundenen Spielzustände. Ressourcen, Besitz, Preise, Reise- und
  Aktionsresultate müssen später aus serverautoritativ bereitgestellten Daten stammen.

## Konsequenzen

- Die sichtbaren Spielbereiche können früh als Navigationsziele angelegt werden; nicht
  implementierte Ansichten werden ausdrücklich als solche gekennzeichnet.
- Hash-URLs sind zunächst Teil der Client-Navigation. Ein späterer Wechsel auf History-Routing
  setzt eine abgestimmte statische Auslieferung bzw. einen sicheren SPA-Fallback voraus.
- PixiJS wurde mit der ersten spezialisierten 2D-Ansicht (Sternenkarte) ergänzt und wird dort
  tatsächlich für die Szenendarstellung verwendet.
- Die Client- und Serverbuilds können unabhängig voneinander geprüft und ausgeliefert werden.
