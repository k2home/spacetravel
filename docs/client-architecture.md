# Browser-Client

## Technologie und Grenzen

Der Browserclient verwendet React und React Router. Vite stellt den Entwicklungsserver bereit
und erzeugt den statischen Client-Build unter dist/client. Die serverseitige TypeScript-Ausgabe
bleibt unter dist/server.

PixiJS 8 übernimmt die spezialisierte 2D-Szenendarstellung der Sternenkarte
(Gasnebel, ferne Sterne, Sternenleuchten, Sektorrahmen und Zoom-/Pan-Transformation). Alle Bilder
entstehen im Browser aus den Sektorkoordinaten, siehe `starMapVisuals.ts`; es gibt keine
Bilddateien. Die Szene steht still und wird nur nach einer Änderung neu gezeichnet. Eine
semantische SVG-Interaktion mit Markierungen, Namen und Schiffen liegt darüber, damit Systemauswahl und Tastaturbedienung auch bei
nicht verfügbarem WebGL-Renderer erhalten bleiben.

Ohne Koordinaten in der Adresse öffnet die Karte am eigenen Schiff, bei laufender Reise an seiner
momentanen Position. Links mit einem System öffnen dort. Danach steht der Kartenausschnitt in der
Adresse, damit Neuladen und Zurück ihn wiederherstellen.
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
/ready und /time sowie /api (einschließlich WebSocket) werden zum lokalen Backend auf Port 3000 weitergeleitet.

## Routing und Kontozugang

Einladungs- und Passwort-Reset-Mails verweisen auf die Hash-Routen `#/invite/accept` und
`#/password/reset`. Ihre Einmal-Tokens werden als Queryparameter innerhalb des URL-Fragments
übergeben und nicht in dauerhaften Browser-Speichern abgelegt.

Der Client stellt Login inklusive optionalem TOTP-Code, Registrierung mit und ohne Einladung,
Passwortanforderung und Passwortzurücksetzung bereit. Die Kontoseite zeigt das öffentliche
Profil und aktive Sitzungen. Einladungen und alle weiteren Werkzeuge für Moderatoren und
Administratoren liegen unter `#/admin` (siehe [Adminbereich](administration.md)). Alle Berechtigungen und Aktionen werden weiterhin serverseitig
geprüft.

Der Session-Cookie bleibt HttpOnly. Der vom Server bei Login/Registrierung ausgegebene
CSRF-Token liegt ausschließlich im Arbeitsspeicher. Nach einem vollständigen Neuladen kann
`GET /api/account/me` das Konto über das Cookie wiederherstellen, aber den CSRF-Token nicht
erneut ausgeben. Schreibende Kontoaktionen bleiben deshalb deaktiviert, bis sich der Spieler
erneut anmeldet. Der Client speichert den Token ausdrücklich nicht in localStorage oder
sessionStorage.

Die Client-Routen werden derzeit mit Hash-Routing verwaltet. Das ist eine bewusste
Übergangslösung, solange der bestehende HTTP-Server keine statische Client-Auslieferung mit
History-Fallback bereitstellt. Der Einstieg ist src/client/routing.tsx; die Shell und
Ansichten liegen unter src/client/shell und src/client/views. API-Transport und Authentifizierung
liegen unter src/client/api und src/client/auth.

## Qualitätsprüfungen und Build

- npm run typecheck prüft Client- und Server-TypeScript gemeinsam.
- npm test prüft Client-Routen und den sicheren API-Transport.
- npm run build baut zuerst den Server und danach den Browserclient.
- npm run dev:client startet nur den Client-Entwicklungsserver; das Backend wird separat
  gestartet.

Das Nachschlagewerk besitzt eine sprachabhängige Volltextsuche über Titel, Kurzbeschreibungen und Detailtexte.
Die Oberfläche und die automatisierten Übersetzungstests verwenden denselben reinen Lookup für Sprachtexte.
Die Übersetzungsprüfungen decken die Einführungstexte sowie zentrale Konto-, Welt-, System- und Oberflächenbeschriftungen in Deutsch und Englisch ab.
Planetenkugeln und Oberflächen berechnet `planetVisuals.ts` Pixel für Pixel aus Kennung, Art und Besonderheit des Planeten, ohne Bilddateien und ohne WebGL. Die lokale Planetenansicht zeichnet so das serverseitig generierte 48×32-Terrainraster und stellt generierte Landestellen als auswählbare Orte dar. Darunter folgen die [Aktionen vor Ort](local-places.md).
In der Systemansicht kreisen Planeten und Monde um ihren Stern, die äußeren langsamer. Der Schalter „Bewegung“ und die Einstellungen halten sie an; ohne eigene Wahl gilt die Einstellung des Geräts (`prefers-reduced-motion`).
Die Systemdetailseite lädt ein ausgewähltes System erneut über Sektorkoordinaten und System-ID. Sie bietet getrennte Tabs für Übersicht, Planeten und generierte Orte; das API-DTO lässt interne NPC-Präsenzdaten aus.
Die Ereignisübersicht konsumiert das öffentliche Ereignisjournal und zeigt aktuell
Systementdeckungen mit Systemname, Sektorkoordinaten, Zeit und Entdecker an. Die Sternenkarte
markiert diese Entdeckungen direkt an den betroffenen Systempositionen.
Die optionale Einführung deckt die neun beschlossenen Themenbereiche ab und kann jederzeit
übersprungen oder erneut geöffnet werden. Das Nachschlagewerk stellt dieselben Grundlagen
dauerhaft bereit. Die persönliche Aufgabenliste enthält empfohlene Einstiegsschritte; ihr
lokaler Hakenstatus ist ausdrücklich kein serverseitiger Spielfortschritt.
Die Einstellungsansicht bietet Deutsch/Englisch, eine einstellbare Schriftgröße sowie
grundlegende Soundsteuerung mit Lautstärke und Testton. Diese nicht sensiblen Präferenzen werden
lokal im Browser gespeichert; Authentifizierungs- und Sitzungstokens gehören ausdrücklich nicht
zu diesen Einstellungen.
Die Sternenkarte ist die erste angebundene Spielansicht. Sie lädt Sektorvorschauen
über die öffentliche Welt-API, rendert generierte Sternensysteme als interaktive 2D-Karte und
zeigt Stern-, Planeten- und Ortsdaten in der Systemdetailansicht. Eine Entdeckung wird nur über
die authentifizierte Serverroute ausgelöst; die Karte kann den Zustand nicht selbst festlegen.
Kartenobjekte unterscheiden sich durch Form und Farbe (`MapSymbols.tsx`). Dicht beieinanderliegende
Marker rücken auseinander, bis der Zoom sie trennt (`mapLayout.ts`). Die Karte lässt sich mit
Mausrad, zwei Fingern oder Schaltflächen vergrößern. Die Systemkarte ist verschiebbar und drehbar;
Planeten und Orte sind dort direkt auswählbar, Landestellen auf der Oberflächenkarte.

Die Schiffsverwaltung ist an die serverseitige, versionierte Spielerzustandspersistenz
angebunden. Sie zeigt eigene Schiffe und manuell zusammengestellte Flotten mit Status- und
Ressourcendaten, Schiffsdetails, Modulkompatibilität und Führungsschiff an. Änderungen an
Flottenzuordnungen und Schiffsbenennungen werden authentifiziert und CSRF-geschützt auf dem
Server gespeichert. Schiffserwerb sowie Modulinstallation und -ausbau bleiben deaktiviert,
bis Kauf-/Wirtschafts- und Inventartransaktionen implementiert sind; die UI zeigt solche
Vorschauaktionen nicht als bestätigt an.

Die übrigen noch nicht angebundenen Spielbereichsseiten sind bewusst Platzhalter. Sie behaupten
keine Verbindung zu Spielsystemen, die noch nicht implementiert sind.

## Wiederherstellung nach Verbindungs- und Tab-Wechseln

Servergestützte Leseansichten werden nach Rückkehr der Netzwerkverbindung (online), erneutem
Fensterfokus (focus), Wiederherstellung einer Seite aus dem Back-forward-Cache (pageshow)
und Sichtbarwerden eines zuvor versteckten Tabs (visibilitychange) erneut geladen. Im
Hintergrund werden keine unnötigen Aktualisierungen ausgelöst. Die gemeinsame Subscription
liegt in src/client/api/subscribeToResumeEvents.ts; API-Ressourcen und die Sternenkarte
verwenden sie. Jede Ansicht behält ihre eigene Abbruch- und Generationserkennung, sodass eine
veraltete Antwort keine neueren Daten überschreiben kann. Die Ereignis- und Cleanup-Semantik
wird durch tests/client-resume-events.test.ts regressionsgeprüft.

## Bestätigte Zustände und fehlgeschlagene Änderungen

Der Browserclient zeigt serverautoritative Spieländerungen erst nach einer erfolgreichen
Serverantwort als bestätigt an. Es werden derzeit keine optimistischen Änderungen an Besitz,
Inventar, Ressourcen, Reisen oder anderen Spielzuständen vorgenommen. Lade- und Fehlerzustände
bleiben sichtbar; bei fehlgeschlagenen Lesevorgängen kann die Ansicht erneut laden. Wenn später
optimistische Mutationen eingeführt werden, müssen sie den letzten bestätigten Zustand sichern,
bei Fehlern vollständig zurückrollen und anschließend den autoritativen Serverzustand erneut
einlesen. Ressourcen- oder Besitzaktionen dürfen nicht automatisch wiederholt werden.

## Lade-, Leer- und Fehlerzustände

API-Leseansichten verwenden den gemeinsamen Ressourcenlebenszyklus: initiales Laden wird als
Status angekündigt, gültige Daten bleiben bei einer Aktualisierung derselben Ressource sichtbar,
und ein Wechsel des Ressourcenpfads verwirft nicht mehr passende Daten. Leere Ergebnisse werden
als eigener Zustand statt als Fehler dargestellt. Fehler erscheinen im betroffenen Inhaltsbereich.
Ein erneuter Versuch wird nur bei transienten Transport-, Timeout-, Rate-Limit- und Serverfehlern
angeboten; fachliche 4xx-Fehler werden nicht mit einem sinnlosen Retry versehen. Die Sternenkarte
wendet dieselbe Regel an und behält bei einem fehlgeschlagenen Refresh des gleichen Sektors die
zuletzt bestätigte Sektordarstellung und Entdeckungen bei.

Die Inventaransicht verwendet derzeit die serverautoritativen Frachtkapazitätswerte aus der
Schiffsübersicht. Sie fasst belegte und freie Kapazität zusammen und stellt die Kapazität jedes
Schiffs in Listen- oder Rasterdarstellung dar. Einzelne Gegenstände, Stapel, persönliche oder
Stationslager und Transferaktionen werden ausdrücklich nicht simuliert: Dafür fehlen noch das
serverseitige Inventarmodell und transaktionsgesicherte Inventaroperationen. Die Oberfläche
kennzeichnet diese Grenze sichtbar, statt leere oder erfundene Bestände als echte Daten auszugeben.

## Verträge mit dem Server

`src/shared/contracts.ts` ordnet jeder Adresse, die der Client liest, den Typ ihrer Antwort zu. Die Datei enthält
nur Typen und leitet sie direkt aus den Diensten des Servers ab. `useApiResource` und `readApi`
nehmen nur Adressen an, deren Antwort zum erwarteten Typ passt; Ansichten dürfen dabei weniger
Felder beschreiben, als der Server sendet. Adressen mit Parametern werden als Template-Literal
geschrieben, damit die Typprüfung den Pfad erkennt. Ausgenommen ist nur der
Status der Aktualisierung im Adminbereich, den ein eigener Dienst liefert. Schreibende Anfragen laufen weiter über
`apiRequest`; ihre Eingaben prüft der Server zur Laufzeit.

Client und Server werden immer gemeinsam ausgeliefert, die Version der Verträge ist deshalb die
Version der Installation. Der Server sendet sie als `x-client-version`. Ändert sie sich, während
eine Seite offen ist, bietet die Shell an, die Seite neu zu laden (`src/client/api/release.ts`).

## Fehlermeldungen

Der Server antwortet auf Englisch. `src/client/preferences/serverMessages.ts` enthält die deutschen
Texte, `apiRequest` setzt sie passend zur gewählten Sprache ein. Wer im Server einen neuen
`AppError` anlegt, ergänzt dort die Übersetzung; `tests/server-messages.test.ts` prüft das.

## Startseite, Menü und Einführung

`#/` zeigt über `GET /api/overview` Schiffe, laufende Vorgänge und den nächsten sinnvollen Schritt. Die Reihenfolge der
Vorschläge steht in `src/client/views/overviewModel.ts`. Die Kopfzeile lädt `GET /api/overview/summary` und aktualisiert
sich nach jedem eigenen Befehl. Auf schmalen Bildschirmen stehen vier Einträge und „Mehr“ am unteren Rand.

Die Einführung besteht aus fünf Schritten. `src/server/guide/service.ts` erkennt sie an gespeicherten Spielvorgängen,
nicht an Angaben des Browsers. `POST /api/guide/claim` mit `step` zahlt die Belohnung genau einmal. Das Nachschlagewerk
erklärt in `src/client/content/guide.ts` die Regeln und lädt die Zahlen dazu aus `GET /api/codex`, damit sie immer den
geltenden Werten entsprechen.
