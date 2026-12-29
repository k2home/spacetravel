# ADR-0003: Minimale Backend-Laufzeit

- Status: Angenommen
- Datum: 2026-12-29

## Kontext

Phase 2 benötigt einen ausführbaren HTTP-Server, kontrollierten Lebenszyklus, Healthchecks,
Modulregistrierung und eine Grundlage für API-Middleware und Hintergrundjobs. Die Roadmap lässt
das Backend-Framework bewusst offen. Der aktuelle Umfang enthält noch keine fachlichen
Domänenendpunkte und soll keine unnötige Laufzeitabhängigkeit erzwingen.

## Entscheidung

- Der stabile HTTP-Server aus Node.js (`node:http`) wird statt eines zusätzlichen Webframeworks
  verwendet.
- Die Anwendung startet als modularer Monolith mit expliziter Modulregistrierung und
  Service-Kontext. Module werden in umgekehrter Reihenfolge geschlossen.
- Konfiguration wird zentral aus Umgebungsvariablen geladen und beim Start validiert.
- Ein kleiner Router unterstützt exakte HTTP-Routen und komponierbare Middleware.
- `/health`, `/ready` und `/time` sind getrennte Endpunkte. Der Server liefert die maßgebliche
  Uhrzeit; Client-Zeitstempel sind keine Autorität für Spielzustände.
- Authentifizierung wird über einen injizierten Credential-Resolver angebunden; Autorisierung
  prüft explizite Berechtigungen. Das Backend erfindet kein eigenes Account-/Tokenformat.
- JSON-Payloads werden mit injizierten Schemas validiert und auf eine maximale Größe begrenzt.
- Ein pro IP/Principal begrenzter Token-Bucket schützt API-Routen. Forwarded-IP-Header werden
  ohne explizite Proxy-Vertrauenskonfiguration nicht ausgewertet.
- Kritische Commands erhalten einen Idempotenzvertrag mit Fingerprint, TTL und atomarem Claim.
  Die mitgelieferte In-Memory-Implementierung ist nur für Entwicklung und Tests gedacht;
  produktive Mehrprozesssysteme müssen einen gemeinsamen transaktionalen Store bereitstellen.
- Audit-Ereignisse werden über eine Append-only-Schnittstelle geschrieben. Die
  In-Memory-Senke ist nur für Entwicklung und Tests gedacht; produktive Systeme benötigen
  persistente, zugriffsgeschützte Speicherung.
- Hintergrundjobs erhalten begrenzte Parallelität, Abbruchsignal und begrenzte Wiederholungen.
- Fehler werden als einheitliches JSON-Format ausgegeben; interne Fehlerdetails gelangen nicht
  in HTTP-Antworten.
- Strukturierte JSON-Logs verwenden ausschließlich explizit übergebene Kontextfelder.

## Konsequenzen

Keine zusätzliche Produktionsabhängigkeit für den Serverstart. Routing und Middleware bleiben
bewusst klein. Authentifizierungsprovider, persistente Idempotenz-/Audit-Adapter und fachliche
Domänenmodule werden an den späteren Account- und Persistenzgrenzen angeschlossen. Die
In-Memory-Adapter dürfen nicht als produktionsfähige verteilte Absicherung missverstanden werden.
