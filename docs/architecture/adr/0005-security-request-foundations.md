# ADR-0005: Sicherheits- und Request-Grundlagen

- Status: Angenommen
- Datum: 2026-12-29

## Kontext

Phase 2 benötigt wiederverwendbare Sicherheitsbausteine, ohne eine noch nicht vorhandene
Account-, Session- oder Datenbankimplementierung vorzutäuschen.

## Entscheidung

- Bearer-Credentials werden ausschließlich an einen injizierten Authentifizierungsprovider
  übergeben. Die Middleware erzeugt daraus einen Principal.
- Autorisierung basiert auf expliziten Berechtigungskennungen; fehlende Identität ergibt 401,
  fehlende Berechtigung 403.
- Routen können Middleware komponieren; API-Routen erhalten zusätzlich einen globalen
  Token-Bucket gegen Ressourcenmissbrauch.
- JSON-Request-Bodies werden content-type-, Größen- und schema-validiert. Validierungsfehler
  geben keine internen Schema-/Implementierungsdetails preis.
- Serverseitige Uhrzeit ist maßgeblich. Clients liefern keine autoritativen Spielzeitstempel.
- Idempotenzschlüssel werden nach Scope getrennt, auf Eingabe-Fingerprints geprüft und über
  einen atomaren Store-Claim reserviert. Wiederholte abgeschlossene Requests liefern das
  gespeicherte Ergebnis; parallele Requests erhalten einen definierten In-Progress-Konflikt.
- Audit-Ereignisse sind append-only und enthalten Actor, Aktion, Ziel, Serverzeit sowie
  ausdrücklich erlaubte skalare Metadaten.
- Rate-Limit-Schlüssel verwenden Principal oder Socket-IP. Forwarded-Header werden nicht
  blind vertraut. Der In-Memory-Bucket ist begrenzt und räumt alte Einträge auf.

## Konsequenzen

Credential-Auflösung und Berechtigungszuordnung werden mit dem Account-/Rollenmodell integriert.
Idempotenz- und Audit-Schnittstellen benötigen für Produktion persistente, transaktionale und
zugriffsgeschützte Adapter. In-Memory-Implementierungen sind nicht restart- oder
mehrprozessfest und dienen nur lokalen Tests.
