# Backend-Laufzeit (Phase 2)

## Starten

Voraussetzungen: Node.js 22+ und npm 10+.

```sh
npm ci
cp .env.example .env
npm run dev
```

Für den Produktionsbuild:

```sh
npm run check
npm run build
npm start
```

Die Laufzeit liest die Umgebungsvariablen direkt aus der Prozessumgebung. Das Kopieren von
`.env.example` ist eine Dokumentationshilfe; ein automatisches Laden einer lokalen `.env`
Datei ist absichtlich nicht Bestandteil der Serverlaufzeit.

| Variable | Standard | Bedeutung |
| --- | --- | --- |
| `NODE_ENV` | `development` | `development`, `test` oder `production` |
| `HOST` | `127.0.0.1` | Bind-Adresse |
| `PORT` | `3000` | TCP-Port (positive Ganzzahl) |
| `SHUTDOWN_TIMEOUT_MS` | `10000` | Zeitbudget für kontrolliertes Herunterfahren |
| `TRUST_PROXY` | `false` | `true` nur, wenn der Server ausschließlich über einen Reverse Proxy erreichbar ist, der `X-Forwarded-For` selbst setzt |
| `JOB_CONCURRENCY` | `2` | Maximale Zahl paralleler Hintergrundjobs |

## Systemendpunkte

- `GET /health`: Prozess-Liveness; liefert `200` bei erreichbarem HTTP-Server.
- `GET /ready`: Readiness; liefert `200` nach erfolgreichem Modulstart, solange die Datenbank antwortet, sonst `503`.
- `GET /time`: maßgebliche Serverzeit als ISO-8601-String und Unix-Millisekunden.

Alle Antworten verwenden JSON und `Cache-Control: no-store`. Unbekannte Routen liefern
`404`. Unerwartete Fehler werden nicht mit Stacktraces oder internen Meldungen an Clients
weitergegeben.

## API-Routen und Middleware

Fachmodule registrieren Routen über `app.router.add(method, path, handler, middleware)`.
Middleware wird in der angegebenen Reihenfolge ausgeführt. Die bereitgestellten Bausteine sind:

- `authentication(resolver)`: löst ein Bearer-Credential über einen injizierten Provider auf.
- `authorization(...permissions)`: erzwingt explizite Berechtigungen.
- `readJsonBody(request, schema, maxBytes)`: prüft Content-Type, Payload-Größe, JSON und
  ein injiziertes Schema.
- Ein globaler Token-Bucket schützt API-Routen standardmäßig vor Request-Fluten.

Die Account-Routen verwenden persistente HttpOnly-Sitzungscookies und Session-gebundene CSRF-Tokens. Der bestehende Bearer-Resolver bleibt für andere interne/Service-Routen injizierbar. Eine Route muss Authentifizierung und Autorisierung explizit aktivieren. Systemendpunkte bleiben ohne Account-Anmeldung erreichbar.

Lesende Routen antworten mit `reply(response, pfad, daten)`. Welche Daten zu einem Pfad gehören,
steht in `src/shared/contracts.ts`; eine neue Leseroute wird dort eingetragen. Eingaben prüfen die
Funktionen in `src/server/http.ts` (`objectSchema`, `stringField`, `uuidField` und weitere). Eine
zusätzliche Validierungsbibliothek ist bewusst nicht vorgesehen.

## Benutzerkonten und Sitzungen

Die Account-API ist in `docs/accounts-and-sessions.md` beschrieben. Sie wird beim Start nach dem PostgreSQL-Modul registriert, wenn `DATABASE_URL` gesetzt ist. Spieler registrieren sich selbst oder über eine Einladung; das erste Administratorkonto wird einmalig mit `npm run accounts:bootstrap` angelegt. In Produktion sind Mail-Webhook, öffentliche App-URL und TOTP-Verschlüsselungsschlüssel verpflichtend.

## Kritische Commands

`IdempotencyService` erwartet einen Scope, einen vom Client wiederverwendeten
`Idempotency-Key`, die Command-Eingabe und die Operation. Abgeschlossene identische Requests
liefern das gespeicherte Ergebnis; derselbe Schlüssel mit anderer Eingabe wird abgelehnt.
Gleichzeitig laufende Duplikate erhalten `409 IDEMPOTENCY_IN_PROGRESS`.

`AuditLogger` schreibt append-only Ereignisse mit Actor, Aktion, Ziel, Serverzeit und
ausdrücklich erlaubten skalaren Metadaten. Keine Passwörter, Tokens, Nachrichtentexte oder
sonstigen Geheimnisse in Audit-Metadaten aufnehmen.

## Produktionsgrenzen

Die mitgelieferten Idempotenz- und Audit-Senken im Arbeitsspeicher sind ausschließlich für
lokale Entwicklung und Tests gedacht. Sie überstehen weder Prozessneustarts noch koordinieren
sie mehrere Serverprozesse. Vor produktiven kritischen Commands müssen transaktionale,
gemeinsam genutzte PostgreSQL-Adapter implementiert und getestet werden. Ebenso muss der
Credential-Resolver an das spätere Account-/Sessionmodell angebunden werden.

Der Jobrunner und Scheduler sind ebenfalls prozesslokal. Fälligkeiten und fehlgeschlagene Arbeit liegen
deshalb in der Datenbank. Siehe ADR-0004.
