# Space Travel – Entwicklungs-Roadmap

> Verbindliche Produkt- und technische Roadmap für das browserbasierte Multiplayer-Space-Exploration-Spiel.
> Diese Datei ist die zentrale Arbeitsgrundlage für Entwickler und KI-Agenten. Änderungen an Anforderungen müssen nachvollziehbar dokumentiert werden.

## 0. So wird diese Roadmap verwendet

### 0.1 Statusmodell

Für Aufgaben gelten folgende eindeutige Markierungen:

- `[ ]` **Offen** – noch nicht vollständig umgesetzt oder noch nicht geprüft.
- `[x]` **Umgesetzt** – vollständig implementiert, getestet und dokumentiert.
- **Überarbeiten** – existiert teilweise, ist fehlerhaft oder muss korrigiert werden; das Wort wird direkt an der weiterhin ungekreuzten Aufgabe ergänzt.

Eine Aufgabe darf nur dann mit `[x]` markiert werden, wenn die Definition of Done in Abschnitt 0.3 erfüllt ist. Teilumsetzungen bleiben offen bzw. werden ausdrücklich mit **Überarbeiten** gekennzeichnet.

### 0.2 Regeln für KI-Agenten

1. Lies vor jeder Änderung diesen Abschnitt sowie den betroffenen Roadmap-Abschnitt vollständig.
2. Lies alle unter **Vorher verstehen** genannten Abschnitte und die tatsächlich betroffenen Implementierungen, Tests und Dokumentationen.
3. Untersuche zuerst den aktuellen Repository-Zustand. Erfinde keine vorhandenen Module, APIs, Datenmodelle, Dateien oder technischen Entscheidungen.
4. Respektiere bestehende Architektur- und Namenskonventionen. Führe keine parallele Infrastruktur ein, wenn eine vorhandene Lösung erweitert werden kann.
5. Ändere nur den Umfang, der für die angeforderte Aufgabe erforderlich ist. Keine eigenmächtigen Zusatzfeatures oder grundlegenden Architekturwechsel.
6. Serverseitige Autorität ist verbindlich: Der Client darf keine vertrauenswürdigen Spielzustände, Preise, Ressourcen, Bewegungen, Kampfergebnisse oder Berechtigungen selbst festlegen.
7. Berücksichtige bei jeder Änderung Sicherheit, Datenkonsistenz, Transaktionsgrenzen, Persistenz, Mehrspieler-Synchronisierung und Fehlerfälle.
8. Ergänze oder aktualisiere automatisierte Tests und technische Dokumentation. Bei Änderungen an APIs oder Datenformaten müssen Kompatibilität und Migration berücksichtigt werden.
9. Markiere Aufgaben erst nach erfolgreicher Prüfung als umgesetzt. Halbfertige Arbeit wird nicht als abgeschlossen ausgegeben.
10. Wenn Roadmap, bestehender Code und konkrete Anweisung im Konflikt stehen, beschreibe den Konflikt und frage nach, statt stillschweigend eine Produktentscheidung zu treffen.
11. Teile größere Aufgaben in kleine, überprüfbare Schritte. Vermeide unnötig große Refactorings.
12. Keine Secrets, Zugangstoken, privaten Nachrichten, personenbezogenen Daten oder Produktionsdaten in Logs, Tests, Commits oder Beispieldateien aufnehmen.
13. Bei prozeduraler Generierung müssen Seeds und Generatorversionen reproduzierbare Ergebnisse ermöglichen.
14. Neue Systeme müssen modular, testbar und für spätere KI-gestützte Weiterentwicklung verständlich sein. Bevorzuge klare Schnittstellen und kurze, aussagekräftige Dokumentation.

### 0.3 Definition of Done

Eine Aufgabe ist erst abgeschlossen, wenn:

- die fachliche Anforderung erfüllt ist;
- die Implementierung in die bestehende Architektur passt;
- relevante automatisierte Tests vorhanden sind und erfolgreich laufen;
- Fehler-, Grenz- und Berechtigungsfälle berücksichtigt wurden;
- Persistenz und Migrationen bei Bedarf funktionieren;
- keine bekannten kritischen Sicherheits- oder Konsistenzprobleme verbleiben;
- Dokumentation und Konfiguration aktualisiert sind;
- der betroffene Bereich in der Roadmap korrekt markiert wurde.

---

## 1. Produktvision und verbindliche Spielregeln

Space Travel ist ein kostenloses Browser-Multiplayer-Spiel zur Erkundung einer persistenten, gemeinsamen und praktisch unendlich erweiterbaren Galaxie. Die Spielwelt wird serverseitig verwaltet. Spieler erkunden Sternsysteme, betreiben mehrere Schiffe, handeln, bauen Ressourcen ab, fertigen Gegenstände, schließen Missionen ab, gründen Crews und errichten eigene Basen oder Stationen.

### 1.1 Verbindliche Produktentscheidungen

- [x] Eine gemeinsame Galaxie für alle Spieler.
- [x] Die Galaxie verwendet intern ein dreidimensionales Koordinatensystem; die Sternkarte stellt sie als zweidimensionale Projektion dar.
- [x] Die Galaxie ist praktisch unendlich und besteht aus prozedural erzeugten Sektoren, die bei Bedarf generiert werden.
- [x] Mindestens 20 gleichzeitige Spieler; Architektur soll höhere Spielerzahlen ermöglichen. Zielgröße seit 2026-12-31: 50.
- [x] Navigation über Menüs und/oder Auswahl auf einer Sternenkarte.
- [x] Primär 2D mit Top-Down-Perspektive; ausgewählte Menüs, insbesondere Schiff-Upgrades, dürfen 2.5D-Darstellungen nutzen.
- [x] Das Spiel ist überwiegend menübasiert. Landezonen werden als interaktive Orte mit prozedural erzeugten Grafiken dargestellt.
- [x] Spieler können mehrere Schiffe besitzen und betreiben. Weitere Schiffe können selbstständig Aufgaben erledigen oder vom Spieler über den Computer ferngesteuert/mitgeführt werden; solche Einsätze verursachen laufende Kosten.
- [x] Schiffe können gekauft und verkauft werden.
- [x] Spielerfortschritt erfolgt grundsätzlich über Ausrüstung, Schiffe, Module, Besitz und erreichte Möglichkeiten statt über ein klassisches Charakter-Levelsystem.
- [x] Reisen benötigen reale Zeit; leistungsfähigere Antriebe verkürzen sie, zusätzlicher Treibstoffverbrauch ermöglicht eine weitere Beschleunigung.
- [x] PvE-Kämpfe werden grundsätzlich automatisch anhand von Schiffswerten, Modulen und Kampfregeln aufgelöst; kein manuelles Echtzeit-Kampfsystem.
- [x] Module und Upgrades beeinflussen Ladekapazität, Angriff, Verteidigung und Geschwindigkeit; Balancing muss Zielkonflikte erzeugen.
- [x] Ressourcenabbau ist nur mit geeigneten Modulen möglich; Abbau läuft mit installiertem Modul automatisch über Zeit.
- [x] Ressourcen können in Abbaugebieten erschöpft werden und regenerieren sich mit der Zeit; unterschiedliche Ressourcen haben unterschiedliche Modul- oder sonstige Voraussetzungen.
- [x] Crafting nutzt feste Rezepte und benötigt geeignete Schiffs- oder Stationsmodule bzw. Stationszugang; hergestellte Gegenstände können Qualitätsstufen oder zufällige Attribute besitzen.
- [x] Dynamische, komplexe Wirtschaft mit Produktion, Verbrauch, Angebot, Nachfrage und regionalen Wirtschaftszyklen; Preise reagieren auf regionale Marktbedingungen.
- [x] Spieler können an Stationen eigene Verkaufsstände oder Shops betreiben.
- [x] Direkter Handel zwischen zwei Spielern ist möglich, aber nur, wenn sich beide im selben Sternensystem befinden.
- [x] Kein PvP zwischen Spielern.
- [x] NPC-Piraten, Händler und Militär sowie weitere NPC-Rollen; NPCs betreiben eigenständige Handels-, Transport- und Wirtschaftsaktivitäten.
- [x] Piraten wählen Angriffe abhängig von Gebiet, Schiffs-/Verteidigungsstärke und Fracht; Militär und Sicherheitskräfte schützen Gebiete und verfolgen Piraten.
- [x] Fraktionen kontrollieren bestimmte Systeme und Stationen, entwickeln sich dynamisch auch offline und können Kriege führen sowie Gebiete erobern.
- [x] Spieleraktionen wie Missionen und Handel beeinflussen Ruf und Fraktionsbeziehungen.
- [x] Prozedural generierte Missionen umfassen Transport, Erkundung, Sammeln, gefährliche Einsätze, Fraktionsaufträge und dynamische Ereignisse, die Spieler gemeinsam beeinflussen können.
- [x] Erstentdecker-Mechanik ausschließlich in Systemen ohne dauerhafte NPC-/Fraktionspräsenz; solche unbevölkerten Systeme sind selten.
- [x] Vollständiger Offline-Weltfortschritt: Die Welt läuft kontinuierlich in Echtzeit weiter. Reisen und zeitbasierte Aktionen, Produktion, NPCs, Märkte, Fraktionen und Systemereignisse entwickeln sich auch ohne eingeloggte Spieler.
- [x] Chat, private Nachrichten und Crews mit Rängen, Kasse, gemeinsamem Lager, Basen, Schiffen, Auflösung, Forschung, Personal, Projekten, Flotten, Expeditionen und gemeinsamer Verteidigung sind umgesetzt.
- [x] Spielerbasen und Spielerstationen auf Planeten und im Weltraum mit modularen Erweiterungen, auch mit öffentlichem Handelsmodul; Spieler können einzelne freie Planeten oder Monde beanspruchen, auch gemeinschaftlich mit ihrer Crew. Ein Planet bzw. Mond hat dabei genau einen Besitzer (Spieler oder Crew), keine parallelen Teilbesitzbereiche.
- [x] Lagerung von Ressourcen und Gegenständen in Schiffen, Basen und Stationen; Lagerkapazitäten sind begrenzt und ausbaubar. Crews können zusätzlich gemeinsame Lager besitzen.
- [x] Bei einer Niederlage bleiben persönliche Schiffe und Upgrades grundsätzlich erhalten, die Fracht geht verloren. In besonders gefährlichen Gebieten kann abhängig vom gebietsbezogenen Risiko auch das gesamte Schiff verloren gehen. Respawn kann gegen Geld erfolgen; ohne ausreichendes Geld ist er kostenlos.
- [x] Crew-Schiffe können durch die Crew gegen Kosten wiederhergestellt werden; mehrere Crew-Mitglieder können gemeinsam für Reparatur oder Wiederherstellung bezahlen.
- [x] Das Spiel ist kostenlos; keine Monetarisierung als Produktanforderung.
- [x] Offene Registrierung mit E-Mail-Adresse, Spielername und Passwort, ohne verpflichtende Bestätigung per E-Mail. Einladungen bleiben zusätzlich möglich. **Beschlossen (2026-12-31, K 42):** ersetzt den bisherigen Zugang nur mit Einladung.
- [x] Admin-Webpanel.
- [x] Deutsch und Englisch.
- [x] Kein Modding-System als Produktumfang.
- [x] Audio und Soundeffekte.
- [x] Seed-basierte prozedurale Generierung.
- [x] Generatorversionierung: bestehende Galaxien/Systeme bleiben unverändert; neu entdeckte Galaxien/Systeme können mit einer neueren Generatorversion erzeugt werden.
- [x] Transaktionssicherheit für wirtschaftliche und spielrelevante Operationen.
- [x] Interest Management: Clients erhalten nur für sie relevante Weltzustände.
- [x] Persistente Weltzustände werden serverseitig abgebildet.
- [x] Seed-basierte Testwelten.

### 1.2 Nicht-Ziele und Grenzen

- Kein Spieler-gegen-Spieler-Kampf.
- Keine Echtgeldökonomie oder Pay-to-win-Mechaniken.
- Kein Client als Autorität über Spielwährung, Inventare, Besitz, Marktpreise oder Ergebnisse.
- Kein Modding-Framework, solange es nicht ausdrücklich neu beschlossen wird.

**Vorher verstehen:** Abschnitte 2, 4, 5, 6 und 18.

---

## 2. Architektur- und Technologieentscheidungen

Die folgenden Grundentscheidungen sind getroffen: TypeScript und ein modularer Monolith; React mit PixiJS für den Browserclient; PostgreSQL mit Drizzle als Datenbank und Datenzugriffsschicht. Die konkrete Betriebs-/Deployment-Architektur bleibt offen. **Backend-Framework: Klärungsbedarf:** ADR-0003 und die Implementierung verwenden `node:http`; eine spätere Runde-105-Notiz nennt dagegen Fastify. Diese widersprüchliche Festlegung ist bis zu einer expliziten Entscheidung nicht als abgeschlossen zu behandeln. Vite ist als Build-System des React-Clients sowie REST für reguläre Anfragen in Kombination mit WebSocket für Echtzeitereignisse festgelegt. Weitere ergänzende Bibliotheken werden anhand des Repository-Zustands und konkreter Anforderungen entschieden.

### 2.1 Architekturprinzipien

- [x] Client-Server-Architektur mit autoritativem Server.
- [x] Klare Trennung von Präsentation, Anwendungslogik, Domänenlogik und Infrastruktur.
- [x] Domänenmodule mit expliziten Schnittstellen und möglichst geringer gegenseitiger Kopplung.
- [x] Gemeinsame, versionierte Verträge für Client-Server-Kommunikation: `src/shared/contracts.ts` beschreibt jede Adresse, die der Client liest; die Typprüfung vergleicht Server und Client damit. Beide werden immer zusammen ausgeliefert; nach einem Update fordert eine offene Seite zum Neuladen auf.
- [x] Serverseitige Validierung sämtlicher spielrelevanter Eingaben.
- [x] Idempotente Verarbeitung dort, wo Wiederholungen durch Netzwerkfehler auftreten können.
- [x] Explizite Fehler- und Ereignismodelle.
- [x] Konfiguration über Umgebungsvariablen bzw. sichere Konfigurationsmechanismen; keine Secrets im Quellcode.
- [x] Beobachtbarkeit über strukturierte Logs, Metriken und nachvollziehbare Fehlerberichte.
- [x] Architekturentscheidungen in kurzen ADRs (Architecture Decision Records) dokumentieren.

### 2.2 Beschlossene Grundentscheidungen

- **Beschlossen:** TypeScript als gemeinsame Programmiersprache für Client und Server.
- **Beschlossen:** Modularer Monolith als anfängliche Backend-Architektur; Domänenmodule werden klar getrennt und über explizite Schnittstellen gekoppelt. Eine spätere Auslagerung einzelner Module bleibt möglich, ist aber kein Startziel.
- **Beschlossen:** React für die Browseroberfläche und PixiJS für Sternkarten und spezialisierte 2D-Grafik.
- **Beschlossen:** PostgreSQL als persistente Datenbank und Drizzle als Datenzugriffsschicht/ORM.
- **Beschlossen:** Linuxserver als Zielplattform für den Spielserver.
- [x] Frontend-Build-System festlegen: Vite.
- [x] Backend-Framework festlegen: `node:http` ist durch ADR-0003 verbindlich beschlossen und entspricht der Implementierung. Veraltete Fastify-Verweise im Änderungsprotokoll wurden als fehlerhafte historische Notiz gekennzeichnet und dürfen nicht als aktuelle Architekturentscheidung gelten.
- [x] Echtzeitkommunikation festlegen: REST für reguläre Anfragen und WebSocket für Echtzeitereignisse.
- [x] WebSocket-Transport implementieren: authentifizierte Verbindungen, Session-/Berechtigungsprüfung, Origin-/Handshake-Schutz, Nachrichtenvalidierung, Größen-/Rate-Limits, Heartbeat, Reconnect-/Resync-Vertrag und Integrationstests ergänzen. Umgesetzt als Hinweiskanal, siehe `docs/live.md`; Daten laufen weiter über REST.
- [x] Validierungsbibliothek und gemeinsame Client-Server-Verträge festlegen: Eingaben prüfen eigene kleine Funktionen in `src/server/http.ts` ohne zusätzliche Bibliothek, Antworten folgen den gemeinsamen Verträgen.
- [x] Job-/Scheduler-System für Offline-Fortschritt und Hintergrundaufgaben festlegen.
- [x] Cache- und gegebenenfalls Nachrichten-/Event-Infrastruktur evaluieren; Redis ist optional und wird nur bei begründetem Bedarf eingeführt. Ergebnis: derzeit kein Bedarf, siehe ADR-0010.
- [x] Testframeworks für Unit-, Integrations- und End-to-End-Tests festlegen: Vitest und Playwright.

### 2.3 Betrieb und Installation

- [x] Deployment- und Hosting-Architektur festgelegt: modularer Monolith auf einem Linux-Server, ohne Container als systemd-Dienst mit PostgreSQL auf demselben Server, Reverse Proxy für HTTPS sowie REST/WebSocket. Skalierung auf mehrere Anwendungsserver erst bei nachgewiesenem Bedarf.
- [x] Ein Installationsskript für einen Linuxserver bereitstellen, das erforderliche Systemvoraussetzungen und Abhängigkeiten prüft, notwendige Angaben interaktiv abfragt und die übrige Installation möglichst vollständig automatisiert. Es fragt nur nach der Domain und richtet damit HTTPS, Zertifikat und tägliche Backups ein.
- [x] Ein Updateskript bereitstellen, das Updates kontrolliert einspielt, notwendige Abhängigkeiten/Migrationen behandelt und den Dienst anschließend überprüft.
- [x] Skripte müssen Eingaben validieren, verständliche Status-/Fehlermeldungen ausgeben und bei Fehlern einen sicheren Zustand gewährleisten.
- [x] Backup- und Wiederherstellungsstrategie vor Updates bzw. Datenbankmigrationen definieren und testen.
- [x] Installation und Updates idempotent bzw. sicher wiederholbar gestalten; bestehende Konfigurationen und Daten dürfen nicht unbeabsichtigt überschrieben werden.
- [x] Skripte so gestalten, dass sie nur notwendige Entscheidungen abfragen und sichere Standardwerte für den Rest verwenden. Ergebnis: Die Installation braucht keine Eingaben, abweichende Werte stehen in `.env`.
- [x] Gewählte Betriebsdetails und Gründe in ADRs dokumentieren.

**Vorher verstehen:** Abschnitte 3, 4, 5, 6 und 20.

---

- **Überarbeiten (Runde 105):** Die Festlegung „Fastify“ widerspricht ADR-0003 und dem Quellcode (`node:http`). Vor einer Framework-Änderung ist die verbindliche Entscheidung zu harmonisieren.
- **Beschlossen (Runde 105):** Vite wird als Build-System für den React-Client verwendet.
- **Beschlossen (Runde 105):** Die Client-Server-Kommunikation kombiniert REST für reguläre Anfragen und WebSocket für Echtzeitereignisse.
## 3. Repository und Engineering-Grundlagen

- [x] Repository-Struktur und Verantwortlichkeiten dokumentieren.
- [x] Verbindliche Namens-, Formatierungs- und Linting-Regeln einführen.
- [x] Typechecking und statische Analyse in den Entwicklungsablauf integrieren.
- [x] Einheitliche Skripte für Entwicklung, Build und Test bereitstellen; ein ausführbarer Startbefehl folgt mit der Serverlaufzeit in Phase 2.
- [x] Lokale Entwicklungsumgebung reproduzierbar machen (versioniertes Lockfile; reproduzierbare Installation mit `npm ci` in CI erfolgreich nachgewiesen).
- [x] Beispielkonfiguration ohne Secrets bereitstellen.
- [x] Umgebungsvariablen und Konfigurationsschema dokumentieren und validieren.
- [x] CI-Pipeline für Lint, Typecheck, Tests und Build einrichten (vollständiger CI-Lauf auf dem Phase-1-Stand erfolgreich).
- [x] Implementation-Dashboard und Roadmap konsistent halten: Status/Arbeitspakete müssen aus derselben Quelle stammen oder bei jeder Änderung gemeinsam aktualisiert und automatisiert auf Abweichungen geprüft werden; die lokale Dashboard-Ansicht darf nicht als Synchronisation mit GitHub ausgegeben werden.
- [x] Branch-, Commit- und Review-Konventionen dokumentieren.
- [x] Fehlerbehandlung und Logging-Grundlagen vereinheitlichen.
- [x] Abhängigkeitsupdates und Sicherheitsprüfungen in CI berücksichtigen (Dependabot aktiv; CI prüft das unveränderte Lockfile mit `npm audit --audit-level=high`; Updates erfolgen separat per Pull Request).
- [x] README mit Setup, Architekturüberblick und Entwicklungsbefehlen pflegen.

**Vorher verstehen:** Abschnitt 2.

---

## 4. Backend-Grundsystem und Serverlaufzeit

- [x] Backend-Anwendungsstart und kontrolliertes Herunterfahren implementieren.
- [x] Konfigurationsvalidierung beim Start implementieren.
- [x] Modulregistrierung und Abhängigkeitsverwaltung definieren.
- [x] Zentrale Fehlerbehandlung und einheitliches API-Fehlerformat einführen.
- [x] Authentifizierungs- und Autorisierungsmiddleware bereitstellen.
- [x] Request-/Command-Validierung zentral und konsistent gestalten.
- [x] Health- und Readiness-Endpunkte bereitstellen.
- [x] In-Process-Jobrunner mit kontrollierter Parallelität und begrenzten Wiederholungen bereitstellen (nur technische Jobs; keine persistente Spielzeit oder Offline-Simulation).
- [x] Persistente Jobverarbeitung für zeitbasierte Spielprozesse ergänzen: gespeicherte Fälligkeiten, Zeilensperren, Wiederaufnahme nach Prozessabsturz, Wiederholungen mit wachsenden Pausen, zurückgestellte Arbeit im Adminbereich und Mehrprozessschutz, nachgewiesen mit Neustart- und Parallelitätstests.
- [x] Offline-Weltfortschritt auf Basis persistierter Zeit-/Ereignisstände: Reisen, Abbau, Herstellung, Basen, Angebote, Crew-Fristen, Märkte und Fraktionen holen vergangene Zeit nach; Schiffe der Fraktionen folgen direkt aus der Uhrzeit.
- [x] In-Process-Scheduler als technische Laufzeitgrundlage bereitstellen (nur kurzlebige technische Jobs; keine persistente Spielzeit oder Offline-Simulation).
- **Beschlossen:** Zeitbasierte Offline-Aufträge laufen unbegrenzt weiter, solange alle Voraussetzungen erfüllt sind. Es gibt kein pauschales Laufzeitlimit; tatsächliche Ressourcen-, Lager-, Treibstoff-, Wartungs- und Kapazitätsgrenzen gelten weiterhin.
- [x] Serverzeit als maßgebliche Zeitquelle definieren.
- [x] Idempotenzmechanismus für kritische Commands bereitstellen.
- [x] Rate Limits und Schutz vor Ressourcenmissbrauch implementieren.
- [x] Auditierbare Ereignisse für administrative und wirtschaftliche Aktionen vorsehen.

**Vorher verstehen:** Abschnitte 2, 3, 5, 6 und 18.

---

## 5. Datenhaltung, Persistenz und Migrationen

- [x] Datenmodell und Persistenzgrenzen der Domänen definieren.
- [x] Datenbankzugriff hinter klaren Repository-/Service-Schnittstellen kapseln.
- [x] Schema-Migrationen versionieren und automatisiert testen.
- [x] Transaktionsgrundlagen und atomare Schreibmuster für vorhandene Persistenzoperationen bereitstellen.
- [x] Bei Einführung der Wirtschaftssysteme Credits/Geldbewegungen, Inventaränderungen, Kauf/Verkauf, Crafting und Eigentumswechsel jeweils in atomaren Datenbanktransaktionen implementieren; Konsistenzregeln, Idempotenz, Rollback und konkurrierende Zugriffe durch Integrations- und Konkurrenztests nachweisen.
- [x] Nebenläufigkeitskontrolle für konkurrierende Updates implementieren.
- [x] Eindeutige Idempotenzschlüssel für kritische Transaktionen vorsehen.
- [x] Eindeutige Constraints gegen doppelte Buchungen und mehrfachen Besitz definieren.
- [x] Zeitstempel und Zeitmodell konsistent festlegen (UTC serverseitig).
- [x] Backup- und Aufbewahrungsabläufe dokumentieren.
- [x] Wiederherstellung auf einer isolierten PostgreSQL-Instanz praktisch durchführen und einen reproduzierbaren Restore-Test (Schema, Datenintegrität, Anwendungsstart und Zeit-/RPO-/RTO-Nachweis) dokumentieren. **Beschlossen (2026-12-31):** höchstens 6 Stunden Datenverlust, dazu vorläufig 30 Minuten Wiederherstellung ([Release und Wartung](docs/release.md)).
- [x] Restore-Prüfung regelmäßig und vor riskanten Updates/Migrationen ausführen; soweit sinnvoll als automatisierten Betriebscheck in CI oder Deployment integrieren.
- [x] Datenintegritätsprüfungen und Reparatur-/Diagnosewerkzeuge bereitstellen.
- [x] Seed- und Generatorversionsdaten dauerhaft speichern.
- [x] Weltzustände, Spielerzustände und Ereignishistorie nachvollziehbar persistieren.
- [x] Lösch- und Aufbewahrungskonzepte für Konten und Kommunikationsdaten definieren. (Löschablauf, Datenminimierung, getrennte Nachweisaufbewahrung und Backup-Tombstones definiert; konkrete Fristen werden vor Aktivierung der jeweiligen Domänen freigegeben.)

**Vorher verstehen:** Abschnitte 2, 4, 7, 10, 12 und 18.

---

## 6. Benutzerkonten, Identität und Multiplayer-Sitzungen

- [x] Offene Registrierung ohne Bestätigungsmail implementieren; Administratoren begrenzen neue Konten oder schließen die Registrierung.
- [x] Einladungsverwaltung implementieren.
- [x] Sichere Registrierung bzw. Einladungseinlösung implementieren.
- [x] Sichere Anmeldung und Abmeldung implementieren.
- **Beschlossen:** Anmeldung erfolgt mit E-Mail-Adresse und Passwort; zusätzlich ist eine optionale Anmeldung über externe Anbieter vorgesehen.
- **Beschlossen:** Spieler können eine optionale Zwei-Faktor-Authentifizierung über eine Authenticator-App aktivieren.
- **Beschlossen:** Vergessene Passwörter können über einen per E-Mail versendeten Zurücksetzungslink zurückgesetzt werden.
- **Beschlossen:** Eine Account-Löschung erfolgt nach einer Wartefrist. **Beschlossen (2026-12-31):** 14 Tage, in dieser Zeit lässt sich der Antrag zurücknehmen.
- **Beschlossen:** Es werden nur für den Betrieb notwendige Kontodaten gespeichert; persönliche Kontodaten werden nicht öffentlich angezeigt.
- [x] Sichere Sitzungsverwaltung mit Ablauf und Widerruf implementieren.
- [x] Kontostatus und Sperr-/Deaktivierungszustände definieren.
- [x] Rollen und Berechtigungen für Spieler, Moderatoren und Administratoren definieren.
- [x] Mehrfachanmeldungen und parallele Sitzungen fachlich festlegen und kontrollieren. (Parallele Sitzungen sind erlaubt, einzeln widerrufbar; 30 Tage absolute Laufzeit und sieben Tage Inaktivitätsgrenze.)
- [x] Spielerprofil und grundlegende Identität implementieren.
- [x] Verbindungsabbrüche und Wiederverbindung unterstützen.
- [x] Server prüft bei jeder Aktion Spieleridentität und Berechtigung.
- [x] Serverseitigen Schutz gegen Session-Fixation, CSRF und Credential-Angriffe umsetzen.
- [x] Nach Einführung der Browseroberfläche XSS-Schutz vollständig umsetzen und nachweisen: kontextgerechtes Escaping, sichere DOM-APIs, Verzicht auf ungeprüfte HTML-Injektion, geeignete Content-Security-Policy sowie Browser-/E2E-Tests für nutzerkontrollierte Inhalte.
- [x] Sicherheitsrelevante Kontoaktionen protokollieren.

- [x] Optionale TOTP-Zwei-Faktor-Authentifizierung mit verschlüsselten Secrets und einmaligen Recovery-Codes implementieren.
- [x] Passwortzurücksetzung über kurzlebige E-Mail-Einmallinks implementieren.
- [x] Adaptervertrag für optionale externe Identitätsanbieter definieren; konkrete Provider bleiben bis zur Produktentscheidung offen.

**Vorher verstehen:** Abschnitte 4, 5 und 18.

---

## 7. Prozedurale Galaxie und Weltgenerierung

### 7.1 Generierungsmodell

- **Beschlossen:** Die Galaxiekarte ist eine 2D-Karte mit Zoomstufen für Galaxie, Sektoren, Sternensysteme und lokale Ansichten.

- **Beschlossen:** Mittlere Sektorgröße als Ziel: typischerweise einige Dutzend bis einige Hundert Sternensysteme je Sektor; konkrete Verteilung bleibt generator- und balancingspezifisch.
- **Beschlossen:** Dreidimensionale Galaxiekoordinaten für Sektoren und Systeme; die 2D-Sternkarte ist eine Projektion und darf räumliche Tiefe nicht als zweite Weltdefinition behandeln.
- **Beschlossen:** Klassische flache Spiralgalaxie mit Spiralarmen und galaktischem Zentrum; die bestehende 3D-Koordinatenbasis bleibt erhalten, sodass die Spiralstruktur räumlich abgebildet wird.
- **Beschlossen:** Natürliche Cluster mit unterschiedlich dichter Verteilung, dünn besiedelten Regionen und seltenen unbewohnten Systemen.
- **Beschlossen:** Sternensysteme deterministisch bei Bedarf generieren; nur relevante Systeme dauerhaft materialisieren/persistieren (z. B. bei Entdeckung, Besitz, NPC-Aktivität oder Ereignissen).
- [x] Hierarchisches Weltmodell für Galaxie, prozedurale Sektoren, Sternsysteme, Sterne, Planeten und Orte definieren.
- [x] Seed-Format und reproduzierbare Seed-Ableitung definieren.
- [x] Generatorversion als Bestandteil jedes generierten Objekts speichern.
- [x] Deterministische Generierung unabhängig von Reihenfolge und paralleler Ausführung gewährleisten.
- [x] Generatorversionen additiv betreiben und die unveränderte Rekonstruktion älterer Sektoren automatisiert testen.
- [x] Die vertikale Dichteverteilung der 3D-Galaxie in einer neuen Generatorversion berücksichtigen und durch Regressionstests absichern.
- [x] Generatoren in klar getrennte, testbare Module aufteilen.
- [x] Grenzen, Dichte und Verteilung der generierten Objekte definieren.
- [x] Konsistente IDs aus stabilen Identitäten/Seeds ableiten oder dauerhaft zuweisen.
- [x] Kollisionen und Duplikate von generierten IDs verhindern.
- [x] Seed-basierte Testwelten und reproduzierbare Fixtures bereitstellen.

### 7.2 Persistenz und Versionierung

- [x] Bereits erzeugte und persistierte Systeme niemals durch ein Generatorupdate stillschweigend verändern.
- [x] Generatorversion bei jedem generierten Objekt speichern.
- [x] Neue Systeme mit der zum Erzeugungszeitpunkt gültigen Generatorversion erzeugen.
- [x] Generatorversionen parallel betreibbar halten, solange alte Inhalte davon abhängen.
- [x] Migrationen nur als explizite, getestete und nachvollziehbare Operation zulassen.
- **Beschlossen:** Generierte Daten bei Bedarf materialisieren; nicht bei jedem Abruf unkontrolliert neu würfeln. Nicht persistierte Systeme müssen aus Seed und Generatorversion jederzeit reproduzierbar sein.
- [x] Generierung atomar oder mit sicherem Idempotenzmechanismus speichern.

### 7.3 Erstentdeckungen

- [x] Erkundungsstatus pro System serverseitig verwalten.
- [x] Erstentdecker nur für Systeme vergeben, in denen zuvor keine dauerhafte NPC-/Fraktionspräsenz existierte. Da solche Systeme selten sind, ist die Auszeichnung entsprechend selten. Spielerbeanspruchung und Erstentdeckung sind getrennte Zustände.
- [x] Gleichzeitige Entdeckungsversuche transaktionssicher auflösen.
- [x] HTTP-Integrationstests für Authentifizierung, ungültige System-IDs und parallele Entdeckungsanfragen bereitstellen.
- [x] Entdeckungszeitpunkt und Entdecker dauerhaft speichern.
- [x] Öffentliche Entdeckungsdaten serverseitig kontrolliert bereitstellen, ohne versteckte Weltzustände preiszugeben.
- [x] Sternkarte und Systemansicht zeigen Entdecker, Zeitpunkt und Erstentdeckung, ohne unentdeckte Systeminhalte offenzulegen; API-, Berechtigungs- und Browsertests sind vorhanden.

**Vorher verstehen:** Abschnitte 2, 5, 8, 15 und 20.

---

- **Beschlossen (Runde 106):** Die Galaxie verwendet ein kartesisches dreidimensionales X-/Y-/Z-Koordinatensystem; das galaktische Zentrum liegt im Ursprung.
- **Beschlossen (Runde 106):** Sektoren bilden ein regelmäßiges dreidimensionales Raster aus gleich großen würfelförmigen Zellen.
- **Beschlossen (Runde 106):** Die 2D-Sternkarte verwendet eine Draufsicht, in der die Z-Höhe zusätzlich visuell in die Kartenposition projiziert wird.
- **Beschlossen (Runde 107):** Die Z-Höhe wird durch eine schräge Projektion in die 2D-Kartenposition einbezogen: X-/Y-Koordinaten bestimmen die Grundposition, Z verschiebt das Objekt zusätzlich in einer festen Kartenrichtung.
## 8. Navigation, Raumflug und Reisen

- **Beschlossen:** Die Sternkarte zeigt abhängig vom Zoomlevel alle für diese Kartenebene vorgesehenen verfügbaren Informationen. Es gibt keine zusätzlichen vom Spieler konfigurierbaren Kartenfilter.
- **Beschlossen:** Noch nicht erkundete Bereiche werden mit groben Informationen dargestellt. Diese Informationen werden durch Erkundung schrittweise vervollständigt.
- **Beschlossen:** Die Detailansicht eines Sternsystems passt sich automatisch an die Bildschirmgröße an; die konkrete Darstellung kann je nach verfügbarer Fläche unterschiedlich erfolgen.
- **Beschlossen:** Die Sternsystem-Detailansicht stellt alle bekannten Informationen bereit, einschließlich Handel, NPC-Aktivitäten und Erkundungsdaten.
- **Beschlossen:** Der Wechsel zwischen Galaxie-, Sektor-, System- und lokaler Kartenebene wird durch eine Kombination aus Zoom, direkter Auswahl auf der Karte und einer separaten Ebenenauswahl unterstützt.
- **Aus bisherigen Antwortmustern abgeleitet (Runde 112):** Sektoren verwenden eine einheitliche, generatorversionsgebundene Kantenlänge in galaktischen Koordinateneinheiten. Die Kantenlänge wird als zentrale Konfiguration geführt und nicht in einzelnen Generatoren oder Clientansichten dupliziert.
- **Aus bisherigen Antwortmustern abgeleitet (Runde 112):** Sternsysteme werden innerhalb eines Sektors deterministisch anhand eines räumlichen Dichtefelds verteilt. Das Dichtefeld bildet Spiralarm, galaktisches Zentrum, Zwischenräume und seltene dünn besiedelte Bereiche ab; es gibt keine starre identische Systemanzahl je Sektor.
- **Aus bisherigen Antwortmustern abgeleitet (Runde 112):** Systempositionen werden als lokale Sektorkoordinaten plus Sektoridentität gespeichert und lassen sich reproduzierbar in galaktische X-/Y-/Z-Koordinaten überführen.
- **Aus bisherigen Antwortmustern abgeleitet (Runde 112):** Die bereits beschlossene schräge Projektion wird zentral und konsistent für alle Kartenebenen angewendet. Zoomübergänge orientieren sich an semantischen Ebenen und verfügbarer Darstellungsfläche; die automatische Umschaltung ergänzt, ersetzt aber nicht die direkte Ebenenauswahl.
- **Aus bisherigen Antwortmustern abgeleitet (Runde 112):** Kartenprojektion, Zoomgrenzen und Sektorkonfiguration sind versioniert bzw. zentral konfiguriert, damit bestehende Entdeckungen bei späteren Anpassungen reproduzierbar und unverändert bleiben.

- **Beschlossen:** Routenplanung berücksichtigt geometrische Entfernung, Schiffsleistung, Treibstoff sowie Gefahrenzonen, Hindernisse und besondere Raumgebiete; Spieler sollen möglichst frei Routen planen können.
- **Beschlossen:** Als Reiseziele können alle bekannten Orte einschließlich lokaler Landezonen ausgewählt werden.
- **Beschlossen:** Die Routenplanung zeigt mehrere mögliche Routen mit unterschiedlichen Eigenschaften an.
- **Beschlossen:** Spieler können eine Route manuell über beliebig viele Zwischenziele festlegen.
- **Beschlossen:** Ist ein Ziel nicht direkt erreichbar, sucht das Spiel automatisch eine Route über erreichbare Zwischenstationen.
- **Beschlossen:** Vor Reisebeginn wird eine vollständige Vorschau aller bekannten Reiseinformationen angezeigt. Welche Informationen dabei sichtbar und wie detailliert sie sind, hängt von den Upgrades des Schiffcomputers ab.
- **Beschlossen:** Routenberechnungen und deren Genauigkeit/Detailgrad hängen von den Upgrades des Navigationssystems ab.
- **Aus bisherigen Antwortmustern abgeleitet (Runde 113):** Die Routenberechnung behandelt Reisezeit, Treibstoffbedarf, Gefahrenexposition und Erreichbarkeit als getrennte Bewertungskriterien. Sie verwendet keine einzige undurchsichtige Gesamtpunktzahl, die Zielkonflikte verdeckt.
- **Aus bisherigen Antwortmustern abgeleitet (Runde 113):** Die Routenauswahl zeigt mehrere nachvollziehbar unterschiedliche Alternativen, insbesondere schnellste, treibstoffsparende und risikoärmere Routen, sofern diese tatsächlich verfügbar sind. Weitere nicht dominierte Alternativen können ergänzt werden.
- **Aus bisherigen Antwortmustern abgeleitet (Runde 113):** Routen werden serverseitig anhand des aktuellen Welt- und Schiffsstatus berechnet und vor Reisebeginn erneut validiert. Eine veraltete oder nicht mehr erreichbare Route wird nicht gestartet; der Client erhält aktualisierte Alternativen.
- **Aus bisherigen Antwortmustern abgeleitet (Runde 113):** Ein Reisebefehl wird idempotent verarbeitet. Der Server bestätigt den Start erst nach erfolgreicher Validierung und persistenter Anlage des Reisevorgangs; erst dann zeigt der Client die Reise als gestartet an.
- **Beschlossen:** Ändern sich während der Planung oder vor Reisebeginn relevante Bedingungen, wird die Route immer automatisch neu berechnet.
- **Beschlossen:** Während einer laufenden Reise können Spieler den Kurs und die Zwischenziele ändern.
- **Beschlossen:** Trifft ein Schiff während der Reise auf ein Hindernis oder eine Gefahr, hält es an und wartet auf eine Entscheidung des Spielers; eine automatische Umgehung erfolgt nicht eigenständig.
- **Beschlossen:** Während einer Reise können Spieler andere Schiffe und Aufgaben uneingeschränkt parallel verwalten.
- **Beschlossen:** Bei Logout oder Verbindungsabbruch läuft eine begonnene Reise vollständig automatisch und unverändert weiter.
- **Beschlossen:** Wichtige Ereignisse während einer Reise werden im Spiel über das Benachrichtigungszentrum mitgeteilt.
- **Beschlossen:** Ob und wie eine laufende Reise abgebrochen werden kann, hängt vom jeweiligen Schiff und der aktuellen Reisesituation ab.
- **Beschlossen:** Bei einem Reiseabbruch richtet sich der Treibstoffverbrauch nach der tatsächlich zurückgelegten Strecke.
- **Beschlossen:** Für eine Rückkehr kann der Spieler ein beliebiges neues Ziel festlegen; die Rückkehr ist nicht auf den ursprünglichen Ausgangspunkt beschränkt.
- **Beschlossen:** Bei unzureichendem Treibstoff versucht das Schiff eine erreichbare Versorgungsstation anzusteuern; zusätzlich kann ein Notruf abgesetzt werden, um kostenpflichtige Hilfe anzufordern.
- **Beschlossen:** Automatische Versorgung mit Treibstoff und anderen Vorräten an Zwischenstationen erfolgt nur, wenn der Spieler dies vor Reisebeginn ausdrücklich festgelegt hat.
- **Beschlossen:** Die Reisegeschwindigkeit ergibt sich aus Antrieb, Ausrüstung und aktueller Reisesituation; begrenzte manuelle Einstellungen durch den Spieler sind möglich.
- **Beschlossen:** Eine höhere Reisegeschwindigkeit erhöht den Treibstoffverbrauch; das Ausmaß hängt von Antrieb und Schiffsausrüstung ab.
- **Beschlossen:** Bei beschädigtem Antrieb wird eine laufende Reise mit reduzierter Geschwindigkeit fortgesetzt.
- **Beschlossen:** Spieler können während der Reise zwischen der Priorität maximale Geschwindigkeit und minimaler Treibstoffverbrauch wählen.
- **Beschlossen:** In besonders gefährlichen Raumgebieten entscheidet der Spieler über die Reisegeschwindigkeit; eine automatische Reduzierung ist nicht vorgeschrieben.
- **Beschlossen:** Zufällige Reiseereignisse werden anhand von Strecke, Reisezeit, Region und Gefahrenstufe ausgelöst.
- **Beschlossen:** Ungefährliche Begegnungen werden vollständig automatisch und ohne Unterbrechung der Reise behandelt.
- **Beschlossen:** Bei gefährlichen Begegnungen, beispielsweise Piraten, hält das Schiff an und wartet auf eine Spielerentscheidung.
- **Beschlossen:** Bei entdeckten interessanten Orten hält das Schiff an und wartet auf die Entscheidung des Spielers, ob und wie der Ort untersucht bzw. besucht wird.
- **Beschlossen:** Nach Abschluss einer Reise steht ein vollständiges Reiseprotokoll mit allen Ereignissen zur Verfügung.
- **Beschlossen:** Schiffe können ihre Umgebung während einer Reise abhängig von ihrer Ausrüstung und den verfügbaren Ressourcen automatisch scannen.
- **Beschlossen:** Wie neu entdeckte Orte während einer Reise behandelt werden, richtet sich nach Entdeckungstyp und Schiffsausrüstung.
- **Beschlossen:** Automatische Sammlung von Erkundungsdaten während einer Reise ist nur mit geeigneter Sensor- und Forschungsausrüstung möglich.
- **Beschlossen:** Wird während einer Reise eine Gefahr entdeckt, hält das Schiff automatisch an und wartet auf eine Entscheidung des Spielers.
- **Beschlossen:** Erkundungsdaten aus laufenden Reisen sind abhängig von ihrer Qualität und Art handelbar.
- **Beschlossen:** Bei Erreichen eines Reiseziels beendet das Schiff die Reise und wartet auf weitere Anweisungen.
- **Beschlossen:** Eine erfolgreiche Ankunft wird unmittelbar im Spiel angezeigt und zusätzlich im Reiseprotokoll dokumentiert.
- **Beschlossen:** Ist das ursprüngliche Reiseziel nicht mehr verfügbar, hält das Schiff an und wartet auf eine Spielerentscheidung.
- **Beschlossen:** Nach einer Ankunft wird keine Anschlussreise automatisch gestartet; jede neue Reise muss manuell gestartet werden.
- **Beschlossen:** Nach Reiseabschluss übernimmt das Spiel automatisch sinnvolle Reiseeinstellungen für die nächste Reise.
- **Beschlossen:** Mehrere gleichzeitig reisende Schiffe werden über Gruppen und Flotten mit gemeinsamen Reisebefehlen verwaltet.
- **Beschlossen:** Für Flotten können dauerhaft gespeicherte Reiseprioritäten und Regeln festgelegt werden.
- **Beschlossen:** Probleme bei mehreren gleichzeitig reisenden Schiffen werden in zusammengefassten Meldungen mit Details für jedes betroffene Schiff angezeigt.
- **Beschlossen:** Schiffe können während einer Reise jederzeit aus einer Flotte herausgelöst werden, sofern die aktuelle Situation dies erlaubt.
- **Beschlossen:** Gemeinsame Reisebefehle starten und bewegen alle Schiffe einer Flotte gleichzeitig.
- **Beschlossen:** Bei gemeinsamer Reise richten sich alle Schiffe nach der Geschwindigkeit des langsamsten Flottenschiffs.
- **Beschlossen:** Fällt ein Flottenschiff während der gemeinsamen Reise aus, hält die gesamte Flotte an.
- **Beschlossen:** Bei einer Gefahr während der Flottenreise halten alle Schiffe sofort an und warten auf eine Spielerentscheidung.
- **Beschlossen:** Einzelne Schiffe können während einer Flottenreise jederzeit durch einen individuellen Befehl zu abweichenden Zielen geschickt werden.
- **Beschlossen:** Während der Reise bleiben alle Schiffe einer Flotte möglichst eng zusammen.
- **Beschlossen:** Schiffe werden ausschließlich manuell durch den Spieler einer Flotte zugeordnet.
- **Beschlossen:** Die Zusammensetzung einer Flotte kann während einer Reise jederzeit geändert werden, sofern die aktuelle Situation dies erlaubt.
- **Beschlossen:** Flotten unterstützen keine individuellen Schiffrollen; alle Schiffe haben dieselbe Funktion.
- **Beschlossen:** Das größte oder stärkste Schiff übernimmt automatisch die Führung einer Flotte.
- **Beschlossen:** Flotten bleiben dauerhaft bestehen und können bis zu einer manuellen Änderung erneut verwendet werden.
- **Beschlossen:** Die Bezahlung der Treibstoffkosten gemeinsamer Flottenreisen richtet sich danach, ob die Schiffe privat oder einer Crew gehören.
- **Beschlossen:** Jede Flotte verfügt über einen gemeinsamen Vorrat.
- **Beschlossen:** Flottenschiffe können bei Bedarf und ausreichenden Vorräten automatisch Treibstoff und andere Ressourcen untereinander übertragen.
- **Beschlossen:** Andere Flottenschiffe können ein beschädigtes Schiff während einer gemeinsamen Reise mit geeigneter Ausrüstung reparaturseitig unterstützen.
- **Beschlossen:** Kosten und Ressourcenverbrauch einer Flotte werden sowohl als Gesamtsumme als auch detailliert für jedes einzelne Schiff dargestellt.

- **Beschlossen:** Auf der Sternkarte wird während einer Flottenreise nur die Position des Führungsschiffs angezeigt.
- **Beschlossen:** Die voraussichtliche Ankunftszeit einer Flotte wird anhand des langsamsten Schiffs für die gesamte Flotte berechnet.
- **Beschlossen:** Eine Abweichung eines Flottenschiffs vom gemeinsamen Reiseverlauf wird nur durch eine Meldung bei tatsächlicher Abweichung kenntlich gemacht.
- **Beschlossen:** Änderungen an einer gemeinsamen Flottenroute werden durch einen vergleichenden Blick auf alte und neue Route dargestellt.
- **Beschlossen:** Die Flottenübersicht zeigt für jedes Schiff die wichtigsten Statusinformationen zum Reisezustand.
- **Beschlossen:** Schiffe können auf der Sternkarte sowohl direkt über ihren Kartenmarker als auch über eine separate Schiffsliste ausgewählt werden.
- **Beschlossen:** Die Sternkarte zentriert sich auf ein ausgewähltes Schiff nur auf ausdrücklichen Befehl des Spielers. **Ergänzt (K 42, 2026-12-31):** Beim Öffnen liegt der Fokus auf dem aktuellen Standort.
- **Beschlossen:** Laufende Reisen werden auf der Sternkarte durch eine durchgehende Linie zwischen Start und Ziel dargestellt.
- **Beschlossen:** Eine neue Reise wird von der Sternkarte aus gestartet, indem der Spieler zunächst ein Ziel auswählt und anschließend einen separaten Reisebefehl bestätigt.
- **Beschlossen:** Spieler können auf der Karte direkt ein einzelnes Schiff oder eine Flotte auswählen und dadurch zwischen Einzel- und Flottenansicht wechseln.
- **Beschlossen:** Die Detailansicht eines Sternsystems öffnet sich als eigene Ansicht und ersetzt die Sternkarte vorübergehend vollständig.
- **Beschlossen:** Lokale Orte und Landezonen können in der Systemansicht sowohl direkt auf der Karte als auch über eine entsprechende Liste ausgewählt werden.
- **Beschlossen:** Eine Zurück-Funktion führt aus einer Detailansicht zur vorherigen Kartenansicht einschließlich des zuvor angezeigten Kartenausschnitts zurück.
- **Beschlossen:** Planeten und Monde werden auf der Systemkarte schematisch mit gut erkennbaren Abständen angeordnet; die Darstellung bildet tatsächliche Entfernungsverhältnisse nicht maßstabsgetreu ab.
- **Beschlossen:** Alle bekannten Umlaufbahnen von Planeten und Monden werden auf der Systemkarte angezeigt.
- **Beschlossen:** Planeten- und Mondpositionen werden nicht sichtbar animiert; sie werden nur bei Bedarf aktualisiert.
- **Beschlossen:** Die Systemkarte lässt sich frei verschieben und drehen, damit Spieler ihre räumliche Orientierung innerhalb des Sternensystems anpassen können.
- **Beschlossen:** Namen und Bezeichnungen von Sternsystemen, Planeten und anderen Kartenobjekten werden automatisch abhängig vom Zoomlevel und dem verfügbaren Platz eingeblendet.
- **Beschlossen:** Bei überlappenden oder dicht beieinanderliegenden Kartenmarkern wird die Darstellung automatisch situations- und zoomabhängig angepasst, um die Karte übersichtlich und bedienbar zu halten.
- **Beschlossen:** Unterschiedliche Arten von Kartenobjekten werden durch eine Kombination aus verschiedenen Symbolen, Formen und Farben unterschieden.
- **Beschlossen:** Ausgewählte Kartenobjekte werden durch einen deutlich sichtbaren Rahmen oder eine entsprechende Markierung hervorgehoben.

- [x] Navigationsmodell zwischen Sternkarte, Systemkarte und lokalen Orten definieren.
- [x] Zielauswahl für alle bekannten Orte bis hin zu lokalen Landezonen unterstützen.
- [x] Mehrere Routenalternativen mit vergleichbaren Eigenschaften berechnen und darstellen.
- [x] Manuelle Routen mit beliebig vielen Zwischenzielen unterstützen.
- [x] Automatische Routensuche über erreichbare Zwischenstationen für nicht direkt erreichbare Ziele implementieren.
- [x] Reisevorschau mit allen bekannten Informationen bereitstellen; Informationsumfang und Detailtiefe durch Schiffcomputer-Upgrades bestimmen.
- [x] Genauigkeit und Detailgrad der Routenberechnung anhand von Navigationssystem-Upgrades bestimmen.
- [x] Routen bei relevanten Bedingungsänderungen automatisch neu berechnen.
- [x] Kurs- und Zwischenzieländerungen während laufender Reisen unterstützen.
- [x] Schiffe bei Hindernissen oder Gefahren anhalten und eine Spielerentscheidung abwarten lassen.
- [x] Uneingeschränkte parallele Verwaltung anderer Schiffe und Aufgaben während einer Reise ermöglichen.
- [x] Laufende Reisen bei Logout/Verbindungsabbruch vollständig automatisch und unverändert fortsetzen.
- [x] Wichtige Reiseereignisse über das Benachrichtigungszentrum anzeigen.
- [x] Reiseabbrüche abhängig von Schiff und aktueller Reisesituation regeln.
- [x] Treibstoffkosten bei Reiseabbruch anhand der tatsächlich zurückgelegten Strecke berechnen.
- [x] Freie Wahl eines neuen Rückkehrziels unterstützen.
- [x] Bei Treibstoffmangel automatische Routen zu erreichbaren Versorgungsstationen sowie kostenpflichtige Notrufhilfe ermöglichen.
- [x] Vom Spieler vorab festgelegte automatische Versorgung mit Treibstoff und anderen Vorräten an Zwischenstationen unterstützen.
- [x] Reisegeschwindigkeit anhand von Antrieb, Ausrüstung und Reisesituation bestimmen und begrenzte manuelle Einstellungen ermöglichen.
- [x] Den zusätzlichen Treibstoffverbrauch höherer Geschwindigkeiten abhängig von Antrieb und Schiffsausrüstung berechnen.
- [x] Bei Antriebsschäden die Reise mit reduzierter Geschwindigkeit fortsetzen.
- [x] Während der Reise die Prioritäten maximale Geschwindigkeit und minimaler Treibstoffverbrauch anbieten.
- [x] In gefährlichen Raumgebieten die Reisegeschwindigkeit dem Spieler zur Entscheidung überlassen.
- [x] Zufällige Reiseereignisse anhand von Strecke, Reisezeit, Region und Gefahrenstufe auslösen.
- [x] Ungefährliche Begegnungen automatisch und ohne Reiseunterbrechung behandeln.
- [x] Bei gefährlichen Begegnungen das Schiff anhalten und eine Spielerentscheidung abwarten lassen.
- [x] Bei interessanten Entdeckungen während der Reise anhalten und eine Spielerentscheidung über Besuch oder Untersuchung abwarten.
- [x] Vollständige Reiseprotokolle mit sämtlichen Ereignissen nach Reiseabschluss bereitstellen.
- [x] Automatische Umgebungsscans während der Reise abhängig von Schiffsausrüstung und verfügbaren Ressourcen ermöglichen.
- [x] Behandlung neu entdeckter Orte abhängig von Entdeckungstyp und Schiffsausrüstung festlegen.
- [x] Automatische Sammlung von Erkundungsdaten nur mit geeigneter Sensor- und Forschungsausrüstung ermöglichen.
- [x] Bei während der Reise entdeckten Gefahren automatisch anhalten und eine Spielerentscheidung abwarten.
- [x] Handel mit Erkundungsdaten abhängig von Datenqualität und Datenart ermöglichen.
- [x] Bei Erreichen des Reiseziels die Reise beenden und das Schiff auf weitere Anweisungen warten lassen.
- [x] Erfolgreiche Ankünfte unmittelbar im Spiel anzeigen und im Reiseprotokoll dokumentieren.
- [x] Bei nicht mehr verfügbaren Reisezielen anhalten und eine Spielerentscheidung abwarten.
- [x] Anschlussreisen nur nach manuellem Start durch den Spieler ausführen.
- [x] Nach Reiseabschluss automatisch sinnvolle Reiseeinstellungen für die nächste Reise übernehmen.
- [x] Mehrere gleichzeitig reisende Schiffe über Gruppen und Flotten mit gemeinsamen Reisebefehlen verwalten.
- [x] Dauerhaft gespeicherte Reiseprioritäten und Regeln für Flotten unterstützen.
- [x] Probleme bei mehreren gleichzeitig reisenden Schiffen zusammengefasst mit schiffsbezogenen Details anzeigen.
- [x] Schiffe während einer Reise bei geeigneter Situation aus einer Flotte herauslösen können.
- [x] Gemeinsame Flottenreisebefehle für den gleichzeitigen Start und die gleichzeitige Reise aller Flottenschiffe umsetzen.
- [x] Bei gemeinsamen Flottenreisen die Geschwindigkeit am langsamsten Schiff ausrichten.
- [x] Bei Ausfall eines Flottenschiffs die gesamte Flotte anhalten.
- [x] Bei Gefahren während einer Flottenreise alle Schiffe anhalten und eine Spielerentscheidung abwarten.
- [x] Individuelle Zielbefehle für einzelne Schiffe während einer Flottenreise jederzeit ermöglichen.
- [x] Flottenschiffe während der Reise möglichst eng zusammenhalten.
- [x] Die Zuordnung von Schiffen zu Flotten ausschließlich manuell durch Spieler ermöglichen.
- [x] Änderungen der Flottenzusammensetzung während einer Reise ermöglichen, sofern die Situation es erlaubt.
- [x] Keine individuellen Schiffrollen innerhalb von Flotten vorsehen.
- [x] Das größte oder stärkste Schiff automatisch als Führungsschiff bestimmen.
- [x] Flotten dauerhaft speichern und bis zur manuellen Änderung wiederverwendbar halten.
- [x] Treibstoffkosten gemeinsamer Flottenreisen abhängig von privatem oder Crew-Eigentum der Schiffe abrechnen.
- [x] Gemeinsame Vorräte für jede Flotte bereitstellen und verwalten.
- [x] Automatische Übertragung von Treibstoff und anderen Ressourcen zwischen Flottenschiffen bei Bedarf und ausreichenden Vorräten ermöglichen.
- [x] Reparaturunterstützung zwischen Flottenschiffen mit geeigneter Ausrüstung ermöglichen.
- [x] Kosten und Ressourcenverbrauch sowohl als Flottengesamtsumme als auch aufgeschlüsselt pro Schiff anzeigen.
- [x] Während einer Flottenreise auf der Sternkarte nur die Position des Führungsschiffs anzeigen.
- [x] Die voraussichtliche Ankunftszeit der Flotte anhand des langsamsten Schiffs berechnen und anzeigen.
- [x] Abweichungen einzelner Flottenschiffe vom gemeinsamen Reiseverlauf durch Meldungen bei tatsächlichem Auftreten anzeigen.
- [x] Änderungen gemeinsamer Flottenrouten durch vergleichende Darstellung der alten und neuen Route sichtbar machen.
- [x] In der Flottenübersicht die wichtigsten Statusinformationen zum Reisezustand jedes Schiffs anzeigen.
- [x] Schiffe sowohl über Kartenmarker als auch über eine separate Schiffsliste auf der Sternkarte auswählbar machen.
- [x] Das Zentrieren der Sternkarte auf ein ausgewähltes Schiff nur auf ausdrücklichen Spielerbefehl ausführen.
- [x] Die Sternkarte beim Öffnen auf den aktuellen Standort zentrieren, auch unterwegs, und mit „Mein Standort“ jederzeit dorthin zurückkehren.
- [x] Laufende Reisen auf der Sternkarte durch eine durchgehende Linie zwischen Start und Ziel visualisieren.
- [x] Den Start einer Reise von der Sternkarte aus über Zielauswahl und einen separaten bestätigenden Reisebefehl ermöglichen.
- [x] Die direkte Auswahl einzelner Schiffe und von Flotten auf der Karte unterstützen, um zwischen Einzel- und Flottenansicht zu wechseln.
- [x] Sternsystem-Detailansichten als eigene Ansichten öffnen, die die Sternkarte vorübergehend vollständig ersetzen.
- [x] Lokale Orte und Landezonen in der Systemansicht sowohl über direkte Kartenauswahl als auch über eine Liste auswählbar machen.
- [x] Eine Zurück-Funktion implementieren, die die vorherige Kartenansicht einschließlich Kartenausschnitt wiederherstellt.
- [x] Planeten und Monde auf Systemkarten schematisch mit gut erkennbaren, nicht maßstabsgetreuen Abständen anordnen.
- [x] Alle bekannten Umlaufbahnen von Planeten und Monden auf Systemkarten darstellen.
- [x] Himmelskörperpositionen ohne sichtbare Bewegungsanimation nur bei Bedarf aktualisieren.
- [x] Frei verschiebbare und drehbare Systemkarten zur räumlichen Orientierung implementieren.
- [x] Kartenbeschriftungen abhängig von Zoomlevel und verfügbarem Platz automatisch ein- und ausblenden.
- [x] Überlappende und dicht beieinanderliegende Kartenmarker situations- und zoomabhängig übersichtlich anordnen.
- [x] Kartenobjektarten durch kombinierte Symbol-, Form- und Farbgestaltung unterscheiden.
- [x] Ausgewählte Kartenobjekte durch einen deutlich sichtbaren Rahmen oder eine Markierung hervorheben.
- **Beschlossen:** Die Sternkarte kann auf Desktop-Geräten sowohl mit dem Mausrad als auch über Zoom-Schaltflächen vergrößert und verkleinert werden; auf Touch-Geräten stehen sowohl Zwei-Finger-Zoomgesten als auch Zoom-Schaltflächen zur Verfügung.
- **Beschlossen:** Auf Desktop-Geräten wird die Sternkarte durch Ziehen mit gedrückter linker Maustaste auf einer freien Kartenfläche verschoben; auf Touch-Geräten erfolgt das Verschieben durch Ziehen mit einem Finger auf einer freien Kartenfläche.
- [x] Reiseziele über Menü und Sternkarten-Auswahl unterstützen.
- [x] Serverseitige Reisevalidierung implementieren.
- [x] Reisezeiten anhand von Entfernung und Antrieb definieren; zusätzliche Treibstoffkosten können Reisen beschleunigen. **Beschlossen (2026-12-31):** Die Werte in `travelConfig` gelten. Angepasst wird nach dem Probespielen.
- [x] Treibstoffverbrauch als Reisekosten definieren; höherer Verbrauch kann die Reisezeit verkürzen. **Beschlossen (2026-12-31):** Treibstoff hat an jeder Station denselben kleinen Festpreis (0,20 Credits je Einheit, Wert von Claude gewählt). Die Notreserve bleibt kostenlos.
- [x] Reisebeginn, Reiseabschluss, Abbruch und Fehlerzustände modellieren.
- [x] Offline-Fortschritt für laufende Reisen berücksichtigen.
- [x] Reiseereignisse und Begegnungen sicher serverseitig auslösen.
- [x] Unzulässige Sprünge, Teleportation und Manipulation verhindern.
- [x] Spielerzustand bei Wiederverbindung korrekt rekonstruieren.
- [x] Interest Management für sichtbare Schiffe und relevante Systemobjekte integrieren.

**Vorher verstehen:** Abschnitte 5, 7, 9, 14 und 20.

---

- **Beschlossen (Runde 108):** Die Reisegeschwindigkeit wird kontinuierlich anhand von Antriebsleistung, Schiffsmasse, Ausrüstung und aktuellen Reisebedingungen berechnet.
- **Beschlossen (Runde 108):** Der Treibstoffverbrauch berücksichtigt die tatsächlich zurückgelegte Strecke, die tatsächliche Reisezeit, die Antriebsleistung und die gewählte Geschwindigkeit.
- **Beschlossen (Runde 108):** Der Treibstoffverbrauch steigt bei höherer Reisegeschwindigkeit überproportional; besonders hohe Geschwindigkeiten sind deutlich treibstoffintensiver.
- **Beschlossen (Runde 108):** Jeder Antriebstyp besitzt eigene Leistungs- und Effizienzkennwerte. Eingebaute Module verändern diese Werte nachvollziehbar.
- **Beschlossen (Runde 109):** Verlorene Fracht darf während einer anfänglichen Schutzfrist zunächst nur vom ursprünglichen Eigentümer und dessen Crew geborgen werden. Nach Ablauf der Schutzfrist ist die Bergung auch durch andere Spieler möglich.
- **Beschlossen (Runde 109):** Bergen fremde Spieler die Fracht, erhält der ursprüngliche Eigentümer eine Rückkaufmöglichkeit; der bergende Spieler erhält eine Bergungsvergütung.
- **Beschlossen (Runde 109):** Die Dauer der Bergungsfrist richtet sich nach Gebiet, Gefahrenstufe und Art der verlorenen Fracht.
- **Beschlossen (Runde 109):** Nach Ablauf der festgelegten Bergungsfrist verfällt die verlorene Fracht und wird aus der Spielwelt entfernt.
- **Beschlossen (Runde 110):** Längere Offline-Zeiträume werden seit dem letzten Simulationszeitpunkt anhand gespeicherter Ereignisse und Zustände nachberechnet.
- **Beschlossen (Runde 110):** Wiederkehrende Vorgänge werden mathematisch zusammengefasst, sofern dies nachweislich dasselbe Simulationsergebnis ergibt.
- **Beschlossen (Runde 110):** Eine große Menge gleichzeitig fälliger Ereignisse wird in begrenzten, priorisierten Verarbeitungspaketen abgearbeitet; wichtige Weltvorgänge erhalten Vorrang.
- **Beschlossen (Runde 110):** Beim nächsten Login erhalten Spieler eine zusammengefasste Übersicht wichtiger Ereignisse und Veränderungen aus ihrer Offline-Zeit.
- **Beschlossen (Runde 111):** Das Risiko eines vollständigen Schiffsverlusts hängt von der Gefahrenstufe, dem konkreten Ereignis, der Schiffsverteidigung und dem Zustand des Schiffs ab.
- **Beschlossen (Runde 111):** Vor dem Betreten gefährlicher Gebiete wird eine verständliche Risikostufe mit geschätztem Verlustrisiko und möglichen Folgen angezeigt, soweit die Schiffssensorik entsprechende Informationen liefert.
- **Beschlossen (Runde 111):** Bei vollständigem Schiffsverlust gehen Schiff und installierte Module sowie persönliche Fracht und sonstige mitgeführte Gegenstände verloren, soweit diese nicht separat geborgen werden können.
- **Beschlossen (Runde 111):** Wertvolle und einzigartige Gegenstände unterliegen grundsätzlich denselben Verlustregeln, können aber durch geeignete Sicherungs- oder Bergungsmodule geschützt werden.
## 9. Raumschiffe, Module und Upgrades

- [x] Schiffsdefinitionen und Schiffsinstanzen trennen.
- **Beschlossen:** Eigene Schiffe können automatische Transportaufträge ausführen; Spieler können eigene Logistikflotten betreiben und zusätzlich NPC-Transportdienste gegen Gebühr nutzen.
- [x] Mehrere Schiffe pro Spieler unterstützen, einschließlich autonomer Aufträge und computervermittelter Fernsteuerung/Teilnahme.
- [x] Besitz, aktives Schiff und Schiffsstatus serverseitig verwalten.
- [x] Kauf und Verkauf von Schiffen transaktionssicher implementieren.
- [x] Schiffsattribute und abgeleitete Werte zentral berechnen.
- **Beschlossen:** Laufende Betriebskosten kombinieren schiffsgrößen-/leistungsabhängige Kosten mit nutzungs- und wartungsabhängigen Kosten.
- [x] Betriebskostenmodell, Abrechnungsintervalle, Wartungszustände und Folgen ausbleibender Zahlungen definieren.
- **Beschlossen:** Technologiefortschritt kombiniert den Kauf verfügbarer Technik, zeit- und ressourcenbasierte Forschung sowie konkrete Forschungsprojekte.
- **Beschlossen:** Forschung erfolgt über ein komplexes Forschungsnetzwerk mit Spezialisierungen, Voraussetzungen und unterschiedlichen Forschungswegen.
- **Beschlossen:** Technologien können durch Kauf, Forschung, Missionen, Erkundung und Fraktionsruf freigeschaltet werden; Experimente und wissenschaftliche Entdeckungen können zusätzliche Technologien hervorbringen.
- **Beschlossen:** Baupläne besitzen unterschiedliche Qualitätsstufen, Seltenheiten und besondere Varianten.
- **Beschlossen:** Spieler können persönliche Forschungsschwerpunkte entwickeln; Crews können gemeinsame Forschungseinrichtungen und Spezialisierungen aufbauen.
- **Beschlossen:** Es gibt keine starre technologische Endstufe. Seltene Materialien und fortgeschrittene Forschung ermöglichen fortlaufende Weiterentwicklung und neue Technologien.
- **Beschlossen:** Baupläne sind grundsätzlich handelbar; auch extrem seltene Baupläne sind möglich.
- [x] Forschungsnetzwerk mit Voraussetzungen, Spezialisierungen und unbegrenzten Stufen implementieren.
- [x] Handelbare Baupläne mit Qualitätsstufen, Seltenheiten und besonderen Varianten implementieren.
- [x] Modulsystem mit kompatiblen Slots und Einschränkungen definieren.
- [x] Module für Ladekapazität, Angriff, Verteidigung und Geschwindigkeit implementieren.
- [x] Ressourcenabbau-Module implementieren; geeignete Schiffe bauen Ressourcen automatisch über Zeit ab, solange ein gültiges Abbaugebiet und die nötigen Voraussetzungen vorliegen.
- [x] Unterschiedliche Ressourcen an unterschiedliche Modul- und Gebietsanforderungen binden.
- [x] Erschöpfung und zeitabhängige Regeneration von Ressourcenbeständen modellieren.
- [x] Crafting-Module implementieren und feste Rezepte unterstützen.
- [x] Qualitätsstufen bzw. zufällige Attribute hergestellter Gegenstände als Teil des Crafting-Systems unterstützen.
- [x] Modulinstallation, -entfernung und -wechsel validieren.
- [x] Balancing-Regeln und Kosten für Upgrades definieren. **Beschlossen (2026-12-31):** Die hinterlegten Preise gelten. Angepasst wird nach dem Probespielen.
- [x] Schiffskonfigurationen versionieren oder nachvollziehbar speichern: Jede Änderung der Module erzeugt eine neue Version.
- [x] 2D-Top-Down-Schiffsdarstellung implementieren.
- [x] 2.5D-Darstellung für geeignete Upgrade-/Konfigurationsmenüs ermöglichen.
- [x] Schiffsstatus und Schadenszustände darstellen.

**Vorher verstehen:** Abschnitte 5, 8, 10, 11, 12 und 13.

---

## 10. Inventar, Gegenstände und Ressourcen

- [x] Gegenstandskatalog mit stabilen IDs und Versionen definieren.
- [x] Gegenstandsdefinitionen von konkreten Inventarbeständen trennen.
- [x] Ressourcen und Gegenstände in Schiffen, Basen und Stationen lagern können.
- [x] Lagerkapazitäten begrenzen und durch passende Upgrades oder Erweiterungen ausbaubar machen.
- [x] Gemeinsame Crew-Lager zusätzlich zu persönlichen Lagern unterstützen.
- [x] Regeln für Zugriff, Berechtigungen und Auditierung gemeinsamer Lager definieren.
- [x] Stapelbarkeit, Gewicht, Volumen und Kapazitätsregeln definieren.
- [x] Spieler-, Schiffs-, Stations- und Lagerinventare unterstützen.
- **Beschlossen:** Ressourcen sind stark regional verteilt; bestimmte Regionen sind für bestimmte Rohstoffe bekannt. Konkrete Vorkommen und Häufigkeiten werden durch die Galaxiegenerierung festgelegt.
- [x] Ressourcenarten und Abbauprodukte definieren.
- [x] Inventaroperationen serverseitig validieren.
- [x] Einlagern, Auslagern, Verschieben und Aufteilen von Stapeln implementieren.
- [x] Kapazitäts- und Überlaufregeln implementieren.
- [x] Inventaränderungen transaktionssicher speichern.
- [x] Gegenstandsverbrauch und -erzeugung auditierbar machen.
- [x] Schutz vor Duplikation, Race Conditions und verlorenen Gegenständen implementieren.

**Vorher verstehen:** Abschnitte 5, 9, 11, 12 und 13.

---

## 11. Raumstationen, Außenposten und Landezonen

- [x] Stations- und Außenpostentypen definieren.
- [x] Interaktive Landezonen als primäre lokale Spielorte implementieren.
- [x] Prozedural erzeugte grafische Darstellung der Landezonen bereitstellen.
- [x] Services je Station definieren (Handel, Lagerung, Reparatur, Crafting etc.).
- [x] Spielerbetriebene Verkaufsstände und Shops an Stationen unterstützen; Besitz, Warenbestand, Preise und Berechtigungen serverseitig verwalten.
- [x] Stationsnutzung und Miet-/Gebührenmodell definieren.
- [x] Crafting über geeignete Stationen ermöglichen.
- [x] Stationsinventare und Lagerregeln implementieren.
- [x] Spielerbasen und Spielerstationen sowohl auf Planeten als auch im Weltraum unterstützen.
- [x] Besitz, Berechtigungen und Zugriffsrechte für Spielerstationen definieren.
- **Beschlossen:** Ein Planet oder Mond kann genau einem Spieler oder einer Crew gehören; mehrere parallele Besitzbereiche auf demselben Himmelskörper sind nicht vorgesehen.
- **Beschlossen:** Die Beanspruchung eines Planeten oder Mondes erfordert geeignete Schiffe bzw. spezielle Ausrüstung sowie Ressourcen und eine Gebühr. Der Aufwand kann abhängig von Größe und Attraktivität des Himmelskörpers variieren.
- **Beschlossen:** Ein einmal erworbener Besitz bleibt dauerhaft erhalten; Inaktivität oder ausbleibende Zahlungen führen nicht automatisch zum Verlust des Planeten/Mondes. Besitzgebühren oder Verfallsfristen gibt es nicht.
- **Beschlossen:** Auf einem beanspruchten Planeten oder Mond dürfen beliebig viele Basen/Außenposten errichtet werden, soweit Bauplätze und Ressourcen ausreichen.
- **Beschlossen:** Basen und Stationen verursachen laufende Kosten für Energie, Personal und Verbrauchsmaterial; regelmäßige Wartung ist keine verpflichtende Betriebskostenkomponente.
- **Beschlossen:** Der Bau benötigt reale Zeit und Ressourcen. Große Bauprojekte können in mehrere Bauabschnitte gegliedert sein und Spezialmodule erfordern.
- **Beschlossen:** Die Beanspruchung eines freien Planeten/Mondes kann während des Vorgangs zeitlich begrenzt reserviert werden, um konkurrierende Ansprüche zu koordinieren. Die Reservierung ist noch kein Eigentum; Eigentum entsteht erst nach erfolgreichem Abschluss.
- [x] Bau-/Platzierungsregeln und Ressourcenbedarf für planetare und orbitale Standorte festlegen.
- **Beschlossen:** Basisverteidigung kombiniert installierte Verteidigungsmodule/Geschütztürme, eigene Verteidigungsschiffe und anheuerbare NPC-Sicherheitskräfte. Die Gesamtstärke hängt unter anderem von Investitionen und Standort ab.
- **Beschlossen:** Spieler können zusätzlich Alarm- und Rückrufaktionen auslösen sowie Schutzverträge mit Fraktionen und Stationen abschließen.
- [x] Modulare Erweiterungen und Spezialisierungen für Basen/Stationen unterstützen, z. B. Produktion, Verteidigung und Handel.
- [x] Persistenz und Schutz vor konkurrierenden Bauaktionen implementieren.
- [x] NPC- und Fraktionsstationen integrieren: Bewohnte Systeme haben eine NPC-Handelsstation der Fraktion des Gebiets. Jede Fraktion betreibt eine eigene Stationsart mit einem Vorteil.

**Vorher verstehen:** Abschnitte 5, 7, 9, 10, 12 und 14.

---

## 12. Handel, Märkte und Wirtschaft

- **Beschlossen:** Das Wirtschaftssystem besitzt eine galaktische Hauptwährung sowie regionale bzw. fraktionsspezifische Währungen. Umtausch und Wechselkurse müssen im serverseitigen Währungs- und Kontenmodell nachvollziehbar und transaktionssicher abgebildet werden.
- [x] Einheitliches serverseitiges Währungs- und Kontenmodell definieren.
- [x] Geldbewegungen als nachvollziehbare Buchungen modellieren.
- [x] Kauf und Verkauf mit atomarer Abbuchung und Gutschrift implementieren.
- **Beschlossen:** Dynamische Preisbildung berücksichtigt Produktion, Verbrauch, Angebot, Nachfrage und Wirtschaftszyklen in regionalen Märkten.
- **Beschlossen:** NPCs betreiben eigenständige Handels-, Produktions- und Transportnetzwerke und verfolgen wirtschaftliche Ziele; sie reagieren auf regionale Versorgung und Marktbedingungen.
- **Beschlossen:** Steuern und Gebühren variieren abhängig von Fraktion, Ruf, Standort und wirtschaftlicher Aktivität.
- [x] Dynamische Preisbildung als komplexes regionales Wirtschaftsmodell mit Produktion, Verbrauch, Angebot, Nachfrage und Wirtschaftszyklen definieren und dokumentieren.
- [x] Regionale Lagerbestände, Produktionskapazitäten, Verbrauch, Transport- und Versorgungszustand in die Preisbildung einbeziehen.
- [x] Offline-Zeitfortschritt der Märkte und Wirtschaftsakteure konsistent simulieren.
- [x] Marktaktualisierung und Offline-Zeitverhalten definieren.
- **Beschlossen:** Spieler-Shops unterstützen Kauf- und Verkaufsangebote; gesonderte Lieferverträge oder Lieferverpflichtungen sind nicht vorgesehen. Handel erfolgt über konkrete Kauf-/Verkaufsangebote.
- **Beschlossen:** Spieler erhalten dynamische Preisvorschläge auf Basis regionaler Nachfrage und Konkurrenz; die Preisentscheidung bleibt beim Spieler.
- **Beschlossen:** Spieler können eigene Shops mit Lager sowie Kauf- und Verkaufsangeboten betreiben und mehrere Standorte zentral verwalten.
- **Beschlossen:** Zusätzlich zum Preis- und Ressourcenwettbewerb konkurrieren Spieler und Crews um Handelsrouten, seltene Ressourcen und wirtschaftlich attraktive Standorte.
- **Beschlossen:** Seltene Waren können besonders teuer sein und besondere Eigenschaften oder Einsatzmöglichkeiten besitzen.
- **Beschlossen:** Wirtschaftskrisen entwickeln sich dynamisch; mehrere Ursachen und Krisen können sich gegenseitig verstärken und ganze Regionen verändern.
- **Beschlossen:** Spieler rufen Angebote direkt über die Märkte einzelner Stationen ab; eine zentrale galaktische Handelssuche ist nicht vorgesehen.
- **Beschlossen:** Handelsangebote zeigen den Preis, die verfügbare Menge, den Standort und die Entfernung.
- **Beschlossen:** Spieler legen Preis und Menge ihrer Kauf- und Verkaufsangebote vollständig selbst fest.
- **Beschlossen:** Ein Handelsangebot bezieht sich jeweils auf eine einzelne Warenart; die angebotene Menge ist frei wählbar.
- **Beschlossen:** Es gibt keine besonderen Warnungen oder zusätzlichen Schutzmechanismen gegen unvorteilhafte bzw. irreführende Angebote; Spieler tragen selbst die Verantwortung für ihre Handelsentscheidungen.
- [x] Einzelne Warenangebote mit frei wählbarer Menge sowie vollständig spielerseitig festgelegtem Preis und Angebotsumfang implementieren; Kauf- und Verkaufsangebote bei Annahme transaktionssicher buchen.
- [x] Marktansichten direkt je Station bereitstellen und Preis, verfügbare Menge, Standort sowie Entfernung anzeigen; keine zentrale galaktische Handelssuche implementieren.
- [x] Keine besonderen Warnungen oder zusätzlichen Angebots-Schutzmechanismen ergänzen; grundlegende serverseitige Validierung und Transaktionssicherheit bleiben verpflichtend.
- [x] Marktpreise nicht vom Client übernehmen.
- **Beschlossen:** Produktionsketten, Lagergrenzen und Transportaufträge können miteinander verknüpft und automatisiert werden.
- [x] Spielerbetriebene Shops an Stationen mit mehreren Kauf- und Verkaufsangeboten, Preisen, Beständen und Transaktionsregeln implementieren; vollständige NPC-Angestellten-/Shopverwaltung ist nicht vorausgesetzt.
- [x] Mehrere Shop-Standorte pro Spieler mit zentraler Verwaltung unterstützen.
- [x] Regionale Preisempfehlungen aus Nachfrage und Konkurrenz ableiten, ohne die Preisfestlegung des Spielers zu überschreiben.
- [x] Direkthandel zwischen zwei Spielern nur innerhalb desselben Sternensystems erlauben; räumliche Voraussetzung serverseitig prüfen.
- [x] Direkte Handelsgeschäfte atomar und gegen doppelte Ausführung absichern.
- **Beschlossen:** Verlorene Transportfracht kann geborgen werden, sofern ein geeignetes Rettungsschiff sie erreicht. Konkrete Bergungsfenster, Gefahren und Frachtzustände sind noch festzulegen. **Beschlossen (2026-12-31):** Die Hälfte der Ladung treibt im Zielsystem. Je nach Gefahr bleibt sie 12 bis 48 Stunden dem Besitzer vorbehalten und verfällt nach 60 bis 120 Stunden, wertvolle Fracht hält anderthalbmal so lange ([Bergung verlorener Fracht](docs/salvage.md)).
- **Beschlossen:** Steuern und Gebühren sind konfigurierbare, kontextabhängige Regeln. Ihre Höhe bzw. Anwendung kann von Fraktion, Spieler-/Crew-Ruf, Standort und Art bzw. Umfang der wirtschaftlichen Aktivität abhängen.
- [x] NPC-Händler und Fraktionsmärkte integrieren.
- [x] Dynamische Wirtschaftskrisen und ihre Wechselwirkungen modellieren; Auswirkungen auf Produktion, Versorgung, Preise und Regionen nachvollziehbar simulieren.
- [x] Schutz vor Arbitrage-Exploits, Duplikation und negativen Beständen implementieren.
- [x] Wirtschaftliche Audit-Trails und Admin-Diagnose bereitstellen.
- [x] Seed-/Testökonomien für reproduzierbare Tests bereitstellen.

**Vorher verstehen:** Abschnitte 5, 10, 11, 14 und 18.

---

## 13. Kampf, Gefahren und Verteidigung

- [x] PvE-Kampfmodell definieren; PvP bleibt ausgeschlossen.
- [x] NPC-Piraten, NPC-Militär und weitere feindliche Begegnungen implementieren.
- [x] Angriffs- und Verteidigungswerte aus Schiffsmodulen berechnen.
- [x] Kampfauflösung serverseitig durchführen.
- [x] Kampfzustände und Ereignisse nachvollziehbar speichern.
- **Beschlossen:** PvE-Kämpfe werden automatisch aufgelöst, erlauben dem Spieler aber taktische Entscheidungen während des Kampfes, insbesondere Rückzug, Zielwahl und Einsatz von Spezialfähigkeiten.
- **Beschlossen:** Das Waffen- und Kampfsystem bietet eine umfangreiche Auswahl unterschiedlicher Waffen- und Modultypen.
- **Beschlossen:** Schiffsschaden kann spezifische Ausfälle an Antrieb, Waffen, Schilden, Sensoren und Lebenserhaltung verursachen.
- **Beschlossen:** Piraten greifen Spieler und NPCs in gefährlichen Gebieten zufällig an; ein Kopfgeld- oder Fahndungssystem ist nicht vorgesehen.
- **Beschlossen:** In gefährlichen Gebieten kann die Basisverteidigung aus installierten Modulen/Geschütztürmen, eigenen Schiffen und angeheuerten NPC-Sicherheitskräften kombiniert werden. Spieler können zusätzlich Alarm-/Rückrufaktionen auslösen und Schutzverträge mit Fraktionen oder Stationen nutzen. Angriffe auf Basen und Lager erfolgen ausschließlich durch NPCs; kein PvP. **Beschlossen (2026-12-31):** Ein Schutzvertrag kostet 500 Credits, gilt sieben Tage und verlangt einen Ruf von 100. Er verstärkt die Verteidigung um 25 und halbiert die Gefahr eines Angriffs ([Verteidigung](docs/base-defense.md)).
- [x] Schadens-, Reparatur- und Ausfallregeln definieren: Schäden schwächen Waffen, Antrieb, Schilde, Sensoren und Lebenserhaltung bis zur Reparatur.
- [x] Gebietsabhängige Zerstörungsrisiken und Respawn implementieren; Standardfolge ist Frachtverlust bei Erhalt von Schiff und Upgrades.
- [x] Respawn gegen Geld ermöglichen; wenn der Spieler nicht zahlen kann, kostenlosen Respawn erlauben.
- [x] Standardverlust: Fracht geht verloren, Schiff und Upgrades bleiben erhalten. In besonders gefährlichen Gebieten kann das Schiff vollständig verloren gehen; Risiko ist je Gebiet festgelegt.
- [x] Kampfbelohnungen und Drops gegen Duplikation absichern.
- [x] Kampfereignisse für Client und Logs sicher aufbereiten.

**Vorher verstehen:** Abschnitte 5, 8, 9, 10, 12 und 14.

---

## 14. NPCs, Fraktionen, Missionen und Ereignisse

- [x] NPC-Grundmodell und Rollen definieren.
- **Beschlossen:** NPCs betreiben eigenständige Handels-, Produktions- und Transportnetzwerke mit wirtschaftlichen Zielen und reagieren auf Angebot, Nachfrage und regionale Versorgung.
- **Beschlossen:** Piraten führen zufällige Angriffe auf Spieler und NPCs in gefährlichen Gebieten durch. Es gibt keine Kopfgelder oder dynamischen Fahndungen; Militär- und Sicherheits-NPCs schützen weiterhin Gebiete und können Piraten bekämpfen.
- [x] Militär- und Sicherheits-NPCs schützen Gebiete und verfolgen Piraten.
- **Beschlossen:** NPCs können eigene Stationen, Flotten und wirtschaftliche Aktivitäten besitzen und betreiben und in eigenständige Handels-, Produktions- und Transportnetzwerke eingebunden sein.
- [x] Fraktionen mit kontrollierten Systemen und Stationen, Zugehörigkeiten und Beziehungen definieren.
- [x] Ruf-/Reputationssystem implementieren; Spielerhandlungen, insbesondere Missionen und Handel, beeinflussen den Ruf.
- [x] Dynamische Fraktionsentwicklung auch während Offline-Zeiträumen unterstützen.
- [x] Fraktionskriege und territoriale Eroberungen als mögliche Weltzustände unterstützen.
- [x] Fraktionsabhängige Missionen und Services unterstützen.
- [x] Missionsangebote kombinieren feste NPC-Auftraggeber, ein galaktisches Auftragsnetzwerk und dynamische Ereignis-/Spieleraktionsmissionen.
- [x] Prozedural generierte Transport-, Erkundungs-, Sammel- und Liefermissionen mit nachvollziehbaren Voraussetzungen und Zielen erstellen.
- [x] Gefährliche Missionen mit Piraten, Eskorten und automatischen PvE-Kämpfen unterstützen.
- [x] Fraktionsmissionen mit Auswirkungen auf Ruf und Beziehungen unterstützen.
- [x] Dynamische, gemeinsam von Spielern beeinflussbare Welt- und Systemereignisse als Missions-/Aufgabenanlässe unterstützen.
- [x] Missionszustände, Annahme, Fortschritt, Abschluss und Abbruch serverseitig verwalten.
- [x] Missionsbelohnungen transaktionssicher vergeben.
- [x] NPC-Verhalten mit klaren Zustandsmaschinen oder vergleichbaren testbaren Modellen implementieren.
- **Beschlossen:** Gemeinschaftliche Ereignisse und größere Herausforderungen sind freiwillig; Spieler können sich zur gemeinsamen Bewältigung zusammenschließen, eine Teilnahme oder Crew-Mitgliedschaft ist keine Voraussetzung.
- **Beschlossen:** Galaktische und regionale Ereignisse werden in einer zentralen Ereignisübersicht dargestellt und zusätzlich an den betroffenen Orten auf der Sternenkarte markiert.
- **Beschlossen:** Es gibt kein separates Anmelde- oder Teilnahmesystem für Welt- und Systemereignisse. Ereignisse wirken automatisch auf die Spielwelt.
- **Beschlossen:** Größere Ereignisse können als offene Entwicklungen ohne festgelegten Endzeitpunkt ablaufen.
- **Beschlossen:** Spieler können Ereignisse durch individuelle Aktionen und Beiträge beeinflussen; zusätzlich können gemeinsame Fortschrittsziele für Beiträge vieler Spieler vorgesehen werden.
- **Beschlossen:** Es gibt keine gesonderte Chronik oder historische Ereignisübersicht für die Galaxie, einzelne Regionen, Spieler oder Crews.
- [x] Welt- und Systemereignisse zeitgesteuert auslösen.
- [x] NPC-Aktivität mit Offline-Fortschritt und Interest Management vereinbaren.
- [x] NPC-Handel, Transporte, Piratenaktivität, Militärreaktionen, Stationsbetrieb und Flottenbewegungen auch offline fortschreiben.
- [x] Seed-basierte Testfälle für Missionen und NPC-Szenarien erstellen.

**Vorher verstehen:** Abschnitte 5, 7, 8, 12, 13 und 15.

---

## 15. Erkundung, Entdeckungen und Fortschritt

- [x] Erkundungszustände und Sichtbarkeitsregeln definieren.
- [x] Unbekannte, bekannte und vollständig erkundete Systeme unterscheiden.
- **Beschlossen:** Erkundung umfasst mehrere Untersuchungsebenen mit Scans, Sonden und Spezialausrüstung.
- **Beschlossen:** Entdeckungen reichen von seltenen Ressourcen und besonderen Orten bis zu Wracks, alten Stationen, Artefakten, unbekannten Technologien, kosmischen Phänomenen und besonderen Geheimnissen.
- **Beschlossen:** Erkundungsdaten besitzen unterschiedliche Qualitäts-, Aktualitäts- und Detailstufen, abhängig von den eingesetzten Scans und Mitteln.
- **Beschlossen:** Es kann extrem seltene, galaxisweit einzigartige Entdeckungen geben; Voraussetzungen können spezielle Ausrüstung und mehrere Erkundungsschritte umfassen.
- **Beschlossen:** Erkundungsbelohnungen umfassen Geld, Ressourcen, seltene Gegenstände, Baupläne, wissenschaftliche Daten, Reputation, Technologiezugang, dauerhafte historische Entdeckungen und wirtschaftliche Vorteile.
- [x] Erkundungsdaten werden je Spieler mit Scanstufe, Zeitpunkt und Quelle gespeichert. Sie stammen aus Scans oder Sonden und lassen sich verkaufen, mit Freunden teilen und bewusst veröffentlichen.
- [x] Erstentdecker-Mechanik ausschließlich für zuvor nicht bevölkerte Systeme umsetzen.
- [x] Gleichzeitige Erstentdeckungen atomar auflösen.
- [x] Entdeckungsdaten und historische Informationen persistieren.
- [x] Entdeckungen für andere Spieler gemäß Spielregeln sichtbar machen.
- [x] Erkundung bringt Credits, Rohstoffe, Bauteile, Artefakte, Baupläne, Ruf und sehr selten ein galaxisweit einzigartiges Relikt; die Werte sind vorläufig.
- [x] Langfristigen Spielerfortschritt ohne klassisches Charakter-Levelsystem über Ausrüstung, Schiffe, Module, Besitz und freigeschaltete Handlungsmöglichkeiten abbilden.
- [x] Karten- und Logbuchansichten implementieren.
- [x] Systeminformationen schrittweise durch Erkundung freischalten.
- [x] Entdeckungsfortschritt bei Generatorupdates erhalten.

**Vorher verstehen:** Abschnitte 5, 7, 8 und 14.

---

## 16. Browser-Client, UI und Darstellung

### 16.1 Client-Grundstruktur, Navigation und Einstieg

- [x] Client-Grundstruktur und Routing implementieren.
- [x] Login-, Einladungs- und Sitzungsoberflächen erstellen.
- **Beschlossen:** Neue Spieler erhalten eine Einführung, die jederzeit übersprungen werden kann.
- **Beschlossen:** Die Einführung deckt Schiffe, Module und Ausrüstung, Reisen und Sternenkarte, Ressourcenabbau und Crafting, Handel und Wirtschaft, Missionen und Fraktionen, Crews und soziale Funktionen, Basenbau und Besitz sowie Automatisierung und selbstständige Schiffe ab.
- **Beschlossen:** Es gibt ein jederzeit aufrufbares Nachschlagewerk für Spielsysteme und grundlegende Abläufe; weitere Tutorial-Formen wie geführte Schritt-für-Schritt-Aufgaben, kontextuelle Hinweise oder Übungsbereiche sind nicht festgelegt.
- **Beschlossen:** Nach dem Einstieg steht eine persönliche Aufgabenliste mit empfohlenen nächsten Schritten zur Verfügung.
- **Beschlossen:** Tutorial-Fortschritt ist optional und hat keinen Einfluss auf Spielinhalte oder Spielfortschritt.
- **Aus bisherigen Antwortmustern abgeleitet:** Die Hauptnavigation bietet dauerhaft erreichbare Einstiege in die zentralen Spielbereiche; die jeweils aktive Ansicht und der ausgewählte Bereich sind eindeutig hervorgehoben.
- **Aus bisherigen Antwortmustern abgeleitet:** Die Navigation verwendet auf großen Bildschirmen eine dauerhaft sichtbare Navigationsleiste und passt sich auf kleinen Bildschirmen an eine platzsparende mobile Navigation an.
- **Aus bisherigen Antwortmustern abgeleitet:** Häufig benötigte Bereiche und aktuelle wichtige Vorgänge sind zusätzlich über das zentrale Dashboard direkt erreichbar; die Schnellzugriffe ersetzen nicht die vollständige Hauptnavigation.
- **Aus bisherigen Antwortmustern abgeleitet:** Beim Wechsel zwischen Detailansichten und übergeordneten Ansichten bleibt der vorherige Kontext soweit sinnvoll erhalten; Zurück-Navigation stellt die vorherige Ansicht einschließlich ihres Auswahl- bzw. Kartenkontexts wieder her.
- [x] Hauptmenü und Spielnavigation implementieren.
- [x] Direkteinstiege auf geschützte Ansichten leiten nicht angemeldete Spieler nach dem Login sicher zum ursprünglichen Ziel zurück.
- [x] Sternkarten-Sektor, Auswahl, Zoom und Kartenausschnitt bleiben beim Öffnen und Verlassen einer Systemdetailansicht erhalten; URL-Zustand ist gegen ungültige Werte abgesichert.
- [x] Aufgabenliste gleicht persönliche Systementdeckungen über einen authentifizierten, serverseitigen Kontofortschritt-Endpunkt ab; weitere persönliche Ziele bleiben manuell verwaltbar.
- [x] Automatisierte Tests und vollständige CI-Prüfung für Arbeitspaket 16.1 erfolgreich abschließen.
- **Beschlossen:** Die Spieloberfläche verwendet ein zentrales Dashboard mit Gesamtübersicht und Schnellzugriffen; frei verschiebbare oder vollständig konfigurierbare Dashboard-Module sind nicht vorgesehen.
- **Beschlossen:** Automatische Benachrichtigungen werden ausschließlich für besonders wichtige Ereignisse ausgelöst; weniger wichtige Vorgänge lösen keine Benachrichtigung aus.
- **Beschlossen:** Benachrichtigungen zu besonders wichtigen Ereignissen werden auch während der Offline-Zeit vollständig gesammelt und dem Spieler beim nächsten Login nachträglich zugestellt.
- **Beschlossen:** Benachrichtigungen erscheinen ausschließlich im persönlichen Benachrichtigungszentrum; zusätzliche Einblendungen oder Pop-ups während des Spiels sind nicht vorgesehen.
- **Beschlossen:** Gelesen-Markieren und Archivieren durch den Spieler sind nicht vorgesehen; Status und Verwaltung der Benachrichtigungen erfolgen automatisch durch das Spielsystem.
- **Beschlossen:** Die Aufbewahrungsdauer und automatische Löschung von Benachrichtigungen richten sich nach der jeweiligen Art der Benachrichtigung.
- **Beschlossen:** Galaktische und regionale Ereignisse erhalten eine zentrale Übersicht; betroffene Orte werden zusätzlich direkt auf der Sternenkarte markiert.
- **Beschlossen:** Es gibt keine gesonderte Chronik oder historische Ereignisübersicht.
- **Beschlossen:** Übersichten zeigen kompakte Informationen; weiterführende Details können bei Bedarf aufgeklappt oder geöffnet werden.
- **Beschlossen:** Die Bedienung ist vollständig auf Maus und Touch ausgelegt; ein eigenes umfangreiches Tastaturkürzel- oder Schnellaktionssystem ist nicht vorgesehen.
- **Beschlossen:** Neben der Desktop-Oberfläche gibt es eine speziell für mobile Geräte optimierte Bedienoberfläche; die Darstellung passt sich an unterschiedliche Bildschirmgrößen an.
- **Beschlossen:** Spieler können die Schriftgröße in der Oberfläche einstellen.
- **Beschlossen:** Es gibt keine zusätzlichen Farbprofile oder speziellen Farbsehschwächen-Anpassungen.
- **Beschlossen:** Es gibt keine gesonderten Einstellungen zur Reduzierung oder individuellen Anpassung von Animationen und visuellen Effekten.
- **Beschlossen:** Wichtige Audioinformationen müssen nicht zusätzlich visuell dargestellt oder durch visuelle Hinweise ersetzbar sein.
- **Beschlossen:** Es gibt keine zusätzlichen Einstellungen für größere Bedienelemente, größere Abstände oder eine umfassend anpassbare Bedienoberfläche.
### 16.2 Galaxie, Sternkarte, Sternensysteme und lokale Orte

- [x] Interaktive Sternkarte für Navigation und Erkundung erstellen; aktive bzw. relevante Ereignisse an ihren betroffenen Orten markieren.
  - [x] Prozedurale Sternensysteme anhand der Sektorkoordinaten reproduzierbar laden und anzeigen.
  - [x] Sternensysteme über Maus, Touch und Tastatur auswählen; Systemdetails direkt aus der Karte öffnen.
  - [x] Entdeckte Systeme durch einen eigenen Kartenring kennzeichnen.
  - [x] Jüngste serverseitig gespeicherte Entdeckungsereignisse am jeweils betroffenen System markieren und in dessen Detailbereich anzeigen.
  - [x] Ereignisübersicht öffnet die Sternkarte mit dem betroffenen Sektor und vorselektierten System.
  - [x] Kartenereignisse werden nur Systemen des geladenen Sektors zugeordnet; fremde Sektoren und unbekannte System-IDs werden nicht markiert.
  - [x] Ereignis-Markierungen und Sektorzuordnung automatisiert testen.
### 16.3 Dashboard, Benachrichtigungen und Ereignisübersicht

- [x] Zentrale Dashboard- und Ereignisübersicht für verfügbare galaktische und regionale Ereignisse implementieren.
  - [x] Dashboard zeigt die jüngsten serverseitigen Ereignisse und den aktuellen Stand ungelesener Meldungen.
  - [x] Zentrale Ereignisübersicht mit Lade-, Leer-, Fehler- und Wiederholungszuständen bereitstellen.
  - [x] Systementdeckungen mit Systemname, Entdecker, Zeitpunkt, Galaxieregion und Sektorkoordinaten darstellen.
  - [x] Ereignisse aus der Übersicht direkt am betroffenen Sektor und System in der Sternenkarte öffnen.
  - [x] Ungelesene Ereignisse in der globalen Navigation mit Zähler anzeigen.
  - [x] Gelesen-Status pro Konto dauerhaft in PostgreSQL speichern; Lese-Wasserstände monoton und gegen nicht existierende Ereignis-IDs begrenzen.
  - [x] Gelesen-Status über eine authentifizierte, CSRF-geschützte Aktion aktualisieren.
  - [x] CSRF-Berechtigung für wiederhergestellte Sitzungen sicher erneuern, ohne Sitzungstoken im Browser-Speicher abzulegen.
  - [x] Ereignisfeed bei erneutem Fokus bzw. wiederhergestellter Verbindung aktualisieren und Fehler mit sicherem Retry behandeln.
  - [x] Benachrichtigungs-API, regionale Zuordnung, Lese-Wasserstände und CSRF-Rotation automatisiert testen.
  - **Umfang:** Derzeit werden Systementdeckungen, Ankünfte eigener Schiffe, automatisch beendeter Abbau, fertige Herstellung sowie laufende und abgeschlossene gemeinsame Ereignisse angezeigt. Weitere Ereignistypen werden erst aufgenommen, wenn die jeweiligen Spielsysteme entsprechende world_events erzeugen.
- [x] Systemansicht und lokale Landezonenansicht implementieren.
- **Beschlossen:** Die Detailansicht eines lokalen Ortes öffnet als eigene Ansicht und ersetzt die bisherige Systemansicht vorübergehend.
- **Beschlossen:** Im Mittelpunkt der lokalen Detailansicht steht eine grafische Übersicht des Ortes mit wichtigen Gebäuden und Einrichtungen.
- **Beschlossen:** Gebäude und Einrichtungen können sowohl direkt über ihre grafische Darstellung als auch über eine separate Liste ausgewählt werden.
- **Beschlossen:** Informationen zu Einrichtungen und Aktivitäten werden nach Kategorien gegliedert, die einzeln geöffnet werden können.
- **Beschlossen:** Lokale Ortsansichten verwenden eine feste Draufsicht ohne Perspektivwechsel.
- **Beschlossen:** Die Ansicht eines lokalen Ortes kann durch Ziehen mit Maus oder Finger frei verschoben werden.
- **Beschlossen:** Das Zoomen innerhalb lokaler Ortsansichten erfolgt über feste Zoomstufen und Schaltflächen.
- **Beschlossen:** Wichtige Gebäude und Einrichtungen erhalten dauerhaft sichtbare Beschriftungen.
- **Beschlossen:** Ein Klick auf ein Gebäude oder eine Einrichtung öffnet direkt deren Detailansicht.
- **Beschlossen:** Nicht verfügbare Einrichtungen werden deutlich ausgegraut und sind nicht auswählbar.
- **Beschlossen:** Besondere Aktivitäten und Vorgänge an Einrichtungen werden durch farbliche Markierungen und Symbole kenntlich gemacht.
- **Beschlossen:** Die Auswahl bzw. Detailansicht einer Einrichtung wird über eine eigene Zurück- oder Schließen-Schaltfläche verlassen.
- **Beschlossen:** Einrichtungsdetails werden als Seitenleiste neben der Ortsansicht geöffnet.
- **Beschlossen:** Umfangreiche Informationen in Einrichtungsdetails werden über Registerkarten gegliedert.
- **Beschlossen:** Verfügbare Aktionen einer Einrichtung werden als klar erkennbare Aktionsschaltflächen angeboten.
- **Beschlossen:** Geöffnete Einrichtungsdetails aktualisieren sich bei Änderungen automatisch, ohne die Ansicht zu schließen.
- **Beschlossen:** Auf kleineren Bildschirmen wird die Detailansicht als vollständige Überlagerung der Ortsansicht dargestellt.
- **Beschlossen:** Die Ortsansicht passt sich automatisch an Hoch- und Querformat auf Smartphones und Tablets an.
- **Beschlossen:** Bedienelemente für Touch-Geräte werden automatisch anhand von Bildschirm und Eingabemethode angepasst.
- **Beschlossen:** Bei knappem Platz wird die Ortsansicht entsprechend verkleinert, wenn die Detailseitenleiste geöffnet ist.
### 16.4 Prozedurale Grafik und visuelle Darstellung

- [x] 2D-Top-Down-Darstellung für Schiffe und relevante Orte erstellen (prozedurale Stern-/Planetenansichten und getestete Schiffsschemata als visuelle Grundlagen).
- [x] 2.5D-Darstellungen für ausgewählte Menüs, insbesondere Schiff-Upgrades, ermöglichen (die feste Vorschau entfiel mit Paket 53, eingebaute Module zeigt seit Paket 56 das Schiff selbst).
- [x] Sternensysteme grafisch darstellen: Zentralstern nach Sterntyp, alle bekannten Planeten mit eigenen visuellen Typmerkmalen sowie eine schematische Umlaufbahn je Planet; die Darstellung bleibt bei bis zu zehn generierten Planeten innerhalb des Ansichtsbereichs.
- [x] Sternenkarte als Weltraumansicht gestalten: leuchtende Sterne mit eigener Lichtform je Typ, Gasnebel in den Farben der Region, ferne Sterne mit Tiefenwirkung, Schiffe aus der Draufsicht und Namen ohne Überdeckung; auf Smartphones größer und an erster Stelle.
- [x] Planetenoberflächen mit reproduzierbaren, planeten- und kachelgebundenen Geländedetails darstellen; Farbvariationen und Texturen verändern keine serverseitigen Terrain- oder Landestellendaten.
- [x] Landestellen in der Oberflächengrafik als klar erkennbare Zielmarker darstellen und fehlerhafte bzw. außerhalb der Oberfläche liegende Koordinaten aus der Darstellung ausschließen.
- [x] Grafische Ansichten mit responsiven Vektor-/Canvas-Flächen, beschreibenden Alternativtexten bzw. zugänglichen Textinformationen und nutzbaren Fallbacks bei nicht verfügbarem Renderer ergänzen.
- **Beschlossen:** Der grundlegende Grafikstil ist detaillierte Science-Fiction mit realistisch gestalteten Raumschiffen und Umgebungen.
- **Beschlossen:** Galaxie- und Sternensystemkarten verbinden eine räumlich nachvollziehbare, realistische Darstellung mit stilisierten Spielelementen.
- **Beschlossen:** Schiffe und Stationen werden als detaillierte 2D-Grafiken aus der Draufsicht dargestellt; unterschiedliche automatische Detailstufen je nach Zoom sind nicht festgelegt.
- **Beschlossen:** Planeten und Landezonen erhalten stilisierte Landschaften mit erkennbaren Orten.
- **Beschlossen:** Die visuelle Atmosphäre nutzt zurückhaltende, realistische Farben und situationsabhängige Beleuchtung; ein System frei wählbarer Design-Themes ist nicht vorgesehen.

### 16.5 Schiffe, Ausrüstung und Flottenverwaltung

- [x] Schiffsübersicht und Verwaltung mehrerer Schiffe erstellen.
- **Beschlossen:** Die zentrale Schiffsübersicht stellt mehrere eigene Schiffe als kompakte Liste mit den wichtigsten Statusinformationen dar.
- **Beschlossen:** In der Schiffsverwaltung wird über getrennte Registerkarten zwischen einzelnen Schiffen und Flotten gewechselt.
- **Beschlossen:** Der Informationsumfang je Schiff in der Übersicht passt sich automatisch an verfügbaren Platz und aktuelle Ansicht an und wechselt zwischen kompakter und erweiterter Darstellung.
- **Beschlossen:** Ein Klick auf einen Schiffseintrag öffnet direkt die Detailverwaltung des jeweiligen Schiffs.
- **Beschlossen:** Die Detailverwaltung eines Schiffs wird als Seitenleiste neben der aktuellen Spielansicht geöffnet.
- **Beschlossen:** Informationen in der Schiff-Detailverwaltung werden über Registerkarten für Status, Ausrüstung, Ladung und weitere Bereiche gegliedert.
- **Beschlossen:** Wichtige Schiffszustände werden durch farbliche Statusanzeigen und Symbole hervorgehoben.
- **Beschlossen:** Geöffnete Schiff-Detailverwaltungen aktualisieren sich bei Änderungen automatisch, ohne die Ansicht zu schließen.
- **Beschlossen:** Energie, Treibstoff und andere wichtige Betriebsressourcen werden als grafische Balken mit ergänzenden Zahlenwerten dargestellt.
- **Beschlossen:** Schäden und technische Probleme werden auf einer grafischen Schiffsdarstellung durch Markierungen der betroffenen Bereiche sichtbar gemacht.
- **Beschlossen:** Laufende Schiffsaktivitäten werden mit der aktuellen Aktivität, ihrem Status und Fortschritt angezeigt.
- **Beschlossen:** Kritische Schiffszustände lösen Warnmeldungen aus; passende Aktionen sind direkt aus der Warnung erreichbar.
- **Beschlossen:** Installierte Schiffsmodule werden sowohl in einer grafischen Modulübersicht als auch in einer ergänzenden Liste dargestellt.
- **Beschlossen:** Freie und belegte Modulplätze werden in einer schematischen Darstellung des Schiffs erkennbar gemacht.
- **Beschlossen:** Module werden direkt über den jeweiligen Modulplatz installiert oder ausgetauscht.
- **Beschlossen:** Alle Module bleiben in der Auswahl sichtbar; ihre Kompatibilität mit dem jeweiligen Schiff wird durch Symbole und Hinweise kenntlich gemacht.
- **Beschlossen:** Moduldetails werden durch Anklicken des jeweiligen Moduls in der Modulliste aufgerufen.
- **Beschlossen:** Vor dem Einbau werden alle relevanten Modulinformationen angezeigt, einschließlich Leistungsdaten, Verbrauch, Kosten und Kompatibilität.
- **Beschlossen:** Die Auswirkungen eines Modulaustauschs werden durch einen direkten Vergleich der Werte vor und nach dem Austausch dargestellt.
- **Beschlossen:** Das persönliche Inventar wird abhängig von Ansicht und Bildschirmgröße in einer Kombination aus Liste und Raster dargestellt.
- **Beschlossen:** Gegenstände können zwischen Schiff, persönlichem Inventar und Lager sowohl durch direkte Auswahl von Quelle, Ziel und Menge als auch per Drag-and-drop bewegt werden.
- **Beschlossen:** Lagerbestände werden automatisch sortiert; individuelle Sortier- und Filtermöglichkeiten stehen zusätzlich zur Verfügung.
- **Beschlossen:** Der verfügbare Lagerplatz wird durch eine Kapazitätsanzeige mit belegtem und freiem Platz dargestellt.
- **Beschlossen:** Gegenstandsdetails werden über eine Detailoption im Kontextmenü des jeweiligen Gegenstands geöffnet.
- **Beschlossen:** Gegenstandsdetails zeigen alle verfügbaren Informationen, einschließlich Handelswert, Anforderungen und besonderer Eigenschaften.
- **Beschlossen:** Mögliche Aktionen für Gegenstände werden über das Kontextmenü am jeweiligen Gegenstand angeboten.
- **Beschlossen:** Nicht verfügbare Gegenstandsaktionen bleiben sichtbar und werden mit einem Hinweis auf den jeweiligen Grund versehen.
- **Beschlossen:** Mehrere Gegenstände können sowohl durch Mehrfachauswahl einzelner Gegenstände als auch durch Auswahl ganzer Kategorien oder Stapel gleichzeitig verschoben werden.
- **Beschlossen:** Gegenstandsstapel können sowohl durch Eingabe der gewünschten Menge als auch über einen Schieberegler aufgeteilt werden.
- **Beschlossen:** Gleichartige Gegenstände werden beim Einlagern automatisch zu vorhandenen Stapeln zusammengeführt; eine getrennte Ablage muss weiterhin möglich sein.
- **Beschlossen:** Reicht die Kapazität des Ziellagers nicht aus, erhalten Spieler vor der Übertragung eine Auswahl, wie mit dem Überschuss verfahren werden soll.
- **Beschlossen:** Installation und Austausch erfordern eine separate Bestätigung, die Kosten und Auswirkungen ausweist.
- **Beschlossen:** Änderungen an der Schiffskonfiguration werden sofort nach bestätigtem Einbau oder Austausch wirksam.
- **Beschlossen:** Module können auch direkt an Bord eines Schiffs installiert oder ausgetauscht werden, sofern passende Werkzeuge und Einrichtungen vorhanden sind.
- **Beschlossen:** Ausgebaute Module werden automatisch in das Schiffs- oder Stationslager gelegt.
- **Beschlossen:** Bestimmte einfache Moduländerungen sind auch während einer Reise möglich, sofern Ausrüstung und aktuelle Situation dies erlauben.
### 16.6 Inventar, Gegenstände und Lager

- [x] Inventar- und Lageroberflächen erstellen.
### 16.7 Märkte, Handel und Wirtschaft

- [x] Stationsbezogene Markt- und Handelsoberflächen erstellen, die Angebote je Station mit Preis, verfügbarer Menge, Standort und Entfernung anzeigen.
- **Aus bisherigen Antwortmustern abgeleitet:** Fraktionen werden in einer zentralen Übersicht mit den wichtigsten Informationen zu Name, Kontrolle, Beziehungen und persönlichem Ruf dargestellt.
- **Aus bisherigen Antwortmustern abgeleitet:** Die Fraktionsübersicht bietet kompakte Einträge und eine vollständige Detailansicht mit bekannten Systemen, Stationen, Beziehungen, Konflikten, Ruf und verfügbaren Diensten.
- **Aus bisherigen Antwortmustern abgeleitet:** Fraktionsdetails und Rufinformationen aktualisieren sich bei relevanten Veränderungen automatisch.
- **Aus bisherigen Antwortmustern abgeleitet:** Das persönliche Logbuch wird chronologisch geführt und nach Eintragsarten wie Reisen, Erkundungen, Missionen, Handel und wichtigen Ereignissen gegliedert.
- **Aus bisherigen Antwortmustern abgeleitet:** Logbucheinträge können nach Zeitraum und Eintragsart gefiltert werden; ein ausgewählter Eintrag öffnet alle dazu gespeicherten verfügbaren Details.
- **Aus bisherigen Antwortmustern abgeleitet:** Neue wichtige Logbucheinträge werden automatisch ergänzt; bestehende Einträge bleiben unverändert nachvollziehbar.
### 16.8 Missionen, Fraktionen und persönliches Logbuch

- [x] Missions-, Fraktions- und Logbuchoberflächen erstellen.
### 16.9 Crews, Kommunikation und soziale Funktionen

- [x] Crew-, Chat- und Nachrichtenoberflächen erstellen.
- **Aus bisherigen Antwortmustern abgeleitet:** Eigene Stationen, Basen und Außenposten werden in einer zentralen Verwaltungsübersicht als kompakte Liste mit Standort, Typ, Zustand und wichtigsten Betriebsdaten dargestellt.
- **Aus bisherigen Antwortmustern abgeleitet:** Die Verwaltungsübersicht trennt eigene Standorte von fremden bzw. öffentlichen Stationen und erlaubt die Auswahl eines Standorts für seine Detailverwaltung.
- **Aus bisherigen Antwortmustern abgeleitet:** Die Detailverwaltung eines Standorts wird neben der aktuellen Spielansicht geöffnet und nach Bereichen wie Übersicht, Lager, Gebäude/Module, Produktion, Personal, Handel und Verteidigung gegliedert, soweit diese Funktionen am Standort vorhanden sind.
- **Aus bisherigen Antwortmustern abgeleitet:** Verfügbare Standortaktionen werden in der jeweiligen Detailansicht als klare Aktionsschaltflächen angeboten; nicht verfügbare Aktionen bleiben mit einer verständlichen Begründung sichtbar.
- **Aus bisherigen Antwortmustern abgeleitet:** Betriebszustände, Ressourcen, Lagerkapazität, laufende Bau- und Produktionsvorgänge sowie Kosten werden mit kompakten Statusanzeigen und bei Bedarf aufrufbaren Details dargestellt.
- **Aus bisherigen Antwortmustern abgeleitet:** Standortdetails und Betriebsdaten aktualisieren sich bei relevanten Änderungen automatisch, ohne die Detailansicht zu schließen.
- **Aus bisherigen Antwortmustern abgeleitet:** Bau-, Erweiterungs- und Verwaltungsaktionen zeigen vor der Bestätigung die erforderlichen Ressourcen, Kosten und Auswirkungen; erfolgreiche Aktionen erhalten eine kurze Bestätigung.
### 16.10 Stationen, Basen und Außenposten

- [x] Stations- und Basenverwaltung erstellen.
- **Aus bisherigen Antwortmustern abgeleitet:** Ladezustände werden direkt im jeweils betroffenen Inhaltsbereich angezeigt; bereits geladene, weiterhin gültige Informationen bleiben während einer Aktualisierung sichtbar.
- **Aus bisherigen Antwortmustern abgeleitet:** Leere Ansichten erklären kurz, warum noch keine Einträge vorhanden sind, und bieten – sofern möglich – eine passende nächste Aktion an.
- **Aus bisherigen Antwortmustern abgeleitet:** Fehler werden verständlich im betroffenen Bereich angezeigt und unterscheiden zwischen vorübergehenden Verbindungs-/Serverproblemen und dauerhaft nicht verfügbaren Aktionen.
- **Aus bisherigen Antwortmustern abgeleitet:** Bei vorübergehenden Fehlern wird eine erneute Ausführung angeboten; Aktionen mit möglicher Auswirkung auf Ressourcen oder Besitz werden nicht unbemerkt automatisch wiederholt.
- **Aus bisherigen Antwortmustern abgeleitet:** Bei fehlgeschlagenen Änderungen bleiben bereits bestätigte Serverdaten maßgeblich; die Oberfläche gleicht ihren Zustand mit dem autoritativen Serverzustand ab und zeigt nicht bestätigte Änderungen nicht als erfolgreich an.
### 16.11 Bedienqualität, Zustandsdarstellung und Fehlertoleranz

- [x] Ladezustände, leere Zustände und Fehlerzustände konsistent darstellen.
- **Aus bisherigen Antwortmustern abgeleitet:** Das Nachschlagewerk ist nach Spielbereichen und Themen gegliedert und bietet eine Suche nach Begriffen und Inhalten.
- **Aus bisherigen Antwortmustern abgeleitet:** Ein ausgewählter Nachschlageeintrag öffnet eine Detailansicht mit vollständiger Erklärung und Verweisen auf verwandte Themen sowie passende Spielbereiche.
- **Aus bisherigen Antwortmustern abgeleitet:** Das Nachschlagewerk ist unabhängig vom Tutorial jederzeit erreichbar; seine Inhalte können ohne Beeinflussung des laufenden Spiels geöffnet und wieder geschlossen werden.
- [x] Überspringbare Spieleinführung und jederzeit aufrufbares Nachschlagewerk für alle festgelegten Kernthemen bereitstellen.
- **Aus bisherigen Antwortmustern abgeleitet:** Die persönliche Aufgabenliste ist nach Spielbereichen gegliedert und zeigt pro Eintrag Ziel, kurze Erklärung und den aktuellen Erledigungsstatus.
- **Aus bisherigen Antwortmustern abgeleitet:** Aufgaben bieten, sofern möglich, einen direkten Einstieg in die passende Spielansicht oder Aktion.
- **Aus bisherigen Antwortmustern abgeleitet:** Spieler können empfohlene Aufgaben überspringen oder ignorieren; daraus entstehen keine Nachteile und es werden keine Spielinhalte gesperrt.
- **Aus bisherigen Antwortmustern abgeleitet:** Die Aufgabenliste passt ihre Empfehlungen an den aktuellen Spielfortschritt und bereits erledigte Aufgaben an.
- [x] Persönliche Aufgabenliste mit empfohlenen nächsten Schritten implementieren; Tutorial-Abschluss darf keine Spielfortschrittsvoraussetzung sein.
### 16.12 Synchronisierung, Sicherheit, Barrierefreiheit und Lokalisierung

- [x] Optimistische UI-Updates nur mit sicherem Rollback/Abgleich einsetzen (bis dahin ausschließlich serverbestätigte Zustandsänderungen).
- [x] Clientzustand nach Wiederverbindung aus autoritativen Serverdaten rekonstruieren.
- [x] Grundlegende Accessibility, Tastaturbedienung und responsive Layouts berücksichtigen; einstellbare Schriftgröße integrieren.
- [x] Deutsch und Englisch vollständig unterstützen.
- [x] Lokalisierbare Texte von Code und Spieldaten trennen.
- [x] Audioeinstellungen und grundlegende Soundsteuerung bereitstellen.

**Phase-6-Entscheidungsstand:** Die fachlichen und technischen Grundentscheidungen für Client-Grundstruktur, Sternkartenebenen und -projektion, Systemauswahl, Routenalternativen sowie serverseitigen Reisebeginn und Client-Synchronisierung sind ausreichend festgelegt, um Phase 6 zu implementieren. Numerische Reise-Balancingwerte bleiben konfigurierbare Kalibrierungsparameter und blockieren den ersten funktionsfähigen Navigationsablauf nicht. Dies ist eine Feststellung der Umsetzungsreife der Spezifikation, keine Behauptung, dass die Implementierungsaufgaben bereits erledigt sind.

**Vorher verstehen:** Abschnitte 2, 6, 7, 8, 9, 10, 11, 12, 14 und 17.

---
- **Beschlossen:** Handelsvorgänge werden über eine separate Handelsmaske gestartet, in der Spieler Menge und Preis bestätigen.
- **Beschlossen:** Zu einem ausgewählten Handelsangebot steht zusätzlich zur Übersicht eine Detailansicht mit weiterführenden Informationen zur Verfügung.
- **Beschlossen:** Handelsangebote können über Kategorien und kombinierbare Filter für Preis, Menge und Gegenstandsart durchsucht werden.
- **Beschlossen:** Stationsangebote werden sowohl in einer Gesamtübersicht als auch getrennt nach Kauf- und Verkaufsangeboten über Registerkarten dargestellt.
- **Beschlossen:** Eigene frühere Handelsvorgänge können über eine chronologische Transaktionsliste eingesehen werden.
- **Beschlossen:** Bei fehlendem Guthaben oder unzureichendem Warenbestand erscheint eine verständliche Fehlermeldung mit Angabe des fehlenden Betrags bzw. der fehlenden Menge.
- **Beschlossen:** Ein erfolgreicher Handelsabschluss wird durch eine kurze Bestätigung direkt in der Handelsansicht angezeigt.
- **Beschlossen:** Gebühren und Steuern werden vor Abschluss eines Handelsvorgangs ausschließlich als Bestandteil des Gesamtpreises ausgewiesen.
- **Aus bisherigen Antwortmustern abgeleitet:** Geöffnete Handelsübersichten und Angebotsdetails aktualisieren sich bei relevanten Marktänderungen automatisch, ohne dass die Ansicht geschlossen werden muss.
- **Aus bisherigen Antwortmustern abgeleitet:** Handelsübersichten zeigen die wichtigsten Angebotsdaten kompakt; die Detailansicht enthält alle weiterführenden verfügbaren Informationen.
- **Aus bisherigen Antwortmustern abgeleitet:** Nicht verfügbare oder vorübergehend nicht ausführbare Handelsangebote bleiben sichtbar und erhalten einen verständlichen Hinweis auf den jeweiligen Grund.
- **Aus bisherigen Antwortmustern abgeleitet:** Bei Handelsangeboten werden Aktualität und Verlässlichkeit der angezeigten Marktdaten erkennbar gemacht, soweit diese Informationen verfügbar sind.
- **Aus bisherigen Antwortmustern abgeleitet:** Abgeschlossene und abgebrochene Missionen bleiben in einer chronologisch geordneten Missionshistorie einsehbar.
- **Aus bisherigen Antwortmustern abgeleitet:** Fortschritt und Status laufender Missionen aktualisieren sich automatisch, ohne dass die Missionsansicht geschlossen werden muss.
- **Aus bisherigen Antwortmustern abgeleitet:** Verfügbare Missionsaktionen werden direkt in der Detailansicht als klare Aktionsschaltflächen angeboten; nicht mögliche Aktionen bleiben mit einer verständlichen Begründung sichtbar.
- **Aus bisherigen Antwortmustern abgeleitet:** Die Missionsübersicht zeigt kompakte Kerndaten; eine auswählbare Detailansicht enthält alle verfügbaren Informationen zu Auftraggeber, Zielen, Voraussetzungen, Belohnungen und Risiken.
- **Aus bisherigen Antwortmustern abgeleitet:** Missionen können nach den bereits festgelegten Missionsarten und verfügbaren Angaben wie Fraktion, Region und Gefahrenstufe kategorisiert und gefiltert werden.
- **Aus bisherigen Antwortmustern abgeleitet:** Missionsangebote werden in einer zentralen Missionsübersicht nach verfügbaren, laufenden und abgeschlossenen Missionen gegliedert.

## 17. Kommunikation und soziale Multiplayer-Funktionen

- **Beschlossen:** Crews können ohne festes Mitgliederlimit wachsen. Sie unterstützen frei benennbare Ränge mit frei definierbarer Reihenfolge sowie zusätzliche, unabhängig vom Rang vergebbare Rollen; Untergruppen sind nicht vorgesehen.
- **Beschlossen:** Jeder Spieler kann jederzeit kostenlos eine Crew gründen.
- **Beschlossen (2026-12-31):** Ein Spieler gehört höchstens einer Crew an.
- **Beschlossen:** Crews besitzen keine eigene Reputation. Ausschließlich die persönlichen Reputationen einzelner Mitglieder zählen; ein gemeinsamer Crew-Ruf, dessen Entwicklung oder öffentliche Reputationseinstufung ist nicht vorgesehen.
- **Nicht vorgesehen:** Crews erhalten keine öffentlichen Auszeichnungen oder Titel für besondere Leistungen.
- **Beschlossen:** Der Crew-Name kann jederzeit ausschließlich durch die Crew-Leitung geändert werden.
- **Beschlossen:** Crews können ein eigenes Logo bzw. Wappen aus einer festen Auswahl vorgefertigter Symbole auswählen; freie Gestaltung eigener Grafiken ist damit nicht festgelegt.
- **Beschlossen:** Jede Crew besitzt eine eigene öffentliche Beschreibung bzw. Vorstellung, die von Mitgliedern mit entsprechender Berechtigung frei bearbeitet werden kann.
- **Nicht vorgesehen:** Eine Crew kann nicht separat archiviert werden; sie bleibt aktiv oder wird vollständig aufgelöst.
- **Beschlossen:** Crew-Beitritt ist über Einladung oder öffentliche Bewerbung möglich; über Bewerbungen entscheidet jedes Mitglied mit entsprechender Berechtigung. Crews dürfen keine zusätzlichen Aufnahmebedingungen festlegen; die Aufnahmeentscheidung bleibt dennoch erforderlich.
- **Beschlossen:** Bewerber dürfen Crew-Mitglieder vor der Aufnahme über private Nachrichten kontaktieren und mit ihnen kommunizieren.
- **Beschlossen:** Crews verwenden ein umfassendes Rollen- und Berechtigungssystem für Schiffe, Lager, Geld, Gebäude, Forschung und Personalverwaltung.
- **Beschlossen:** Jedes Crew-Mitglied darf Geld in die Crew-Kasse einzahlen. Auszahlungen sind einzelnen Mitgliedern entsprechend ihrer individuellen Berechtigungen und Limits erlaubt.
- **Beschlossen:** Der aktuelle Kontostand der Crew-Kasse ist für alle Crew-Mitglieder sichtbar; einzelne Transaktionen sind nur für Mitglieder mit entsprechender Berechtigung einsehbar.
- **Beschlossen:** Für größere Ausgaben gibt es keine zusätzliche Freigabe, kein Mehr-Augen-Prinzip und keine verpflichtende Abstimmung; die bestehenden individuellen Berechtigungen und Limits reichen aus. Weitere besondere Schutzmechanismen für Crew-Kassenbewegungen sind nicht vorgesehen.
- **Beschlossen:** Mit Mitteln der Crew erworbene Gegenstände, Schiffe, Gebäude und sonstige Vermögenswerte gehören grundsätzlich der Crew.
- **Beschlossen:** Beim Austritt oder Ausschluss bleiben persönliche Besitztümer geschützt und Zugriffsrechte auf Crew-Ressourcen enden sofort. Leitungswechsel und Ausschlüsse benötigen klare Regeln und Schutz vor Missbrauch.
- **Beschlossen:** Einladungen und Aufnahmeentscheidungen sowie Ausschlüsse werden über individuelle Crew-Berechtigungen gesteuert. Zusätzliche Aufnahmebedingungen oder frei konfigurierbare Zulassungskriterien gibt es nicht.
- **Beschlossen:** Ausgeschlossene Mitglieder können einmalig bei der Crew-Leitung Einspruch einlegen; die Crew-Leitung entscheidet darüber endgültig. Eine zusätzliche neutrale oder externe Überprüfung ist nicht vorgesehen.
- **Beschlossen:** Ein freiwilliger Crew-Austritt erfordert eine einfache Bestätigung durch das Mitglied; danach wird er unmittelbar wirksam und Crew-Zugriffe werden sofort entzogen.
- **Beschlossen:** Crew-Aufgaben und Crew-Aufträge, die ein austretendes oder ausgeschlossenes Mitglied übernommen hat, werden sofort abgebrochen. Private Handelsgeschäfte und persönliche Aufträge des Mitglieds laufen dagegen unverändert weiter.
- **Beschlossen:** Persönliche Schiffe, Gegenstände und sonstige persönliche Vermögenswerte, die sich an Crew-Standorten oder in Crew-Einrichtungen befinden, werden beim Austritt oder Ausschluss automatisch an einen sicheren persönlichen Lagerort übertragen.
- **Beschlossen:** Ein Ausschluss wird unmittelbar wirksam, sobald eine dafür berechtigte Person die Entscheidung trifft; eine vorherige Anhörung ist nicht erforderlich und Crew-Zugriffe werden sofort entzogen. Entscheidungen der Crew-Leitung innerhalb ihrer Rechte können nicht durch andere Mitglieder blockiert oder vorübergehend ausgesetzt werden.
- **Beschlossen:** Ausgeschlossene Mitglieder müssen stets über den konkreten Grund ihres Ausschlusses informiert werden.
- **Beschlossen:** Es gibt kein gesondertes spielinternes Meldesystem für interne Crew-Konflikte oder mutmaßlichen Missbrauch.
- **Beschlossen:** Leitungsrechte werden bei vermutetem oder festgestelltem Missbrauch nicht über ein besonderes Sperrverfahren ausgesetzt; es gelten ausschließlich die regulären Nachfolgeregeln.
- **Beschlossen:** Ehemalige Mitglieder können jederzeit über eine neue Einladung wieder in dieselbe Crew aufgenommen werden.
- **Beschlossen:** Persönliche Gegenstände dürfen nicht in gemeinsamen Crew-Lagern abgelegt werden; Crew-Lager dienen ausschließlich gemeinsamem Crew-Eigentum.
- **Beschlossen:** Der Zugriff auf Crew-Lager setzt eine entsprechende individuelle Lagerberechtigung voraus. Berechtigte Mitglieder dürfen Waren innerhalb ihrer Rechte frei entnehmen.
- **Beschlossen:** Lagerberechtigungen werden getrennt für Lagerplätze, Lagerkapazität und Warenverwaltung konfiguriert.
- **Beschlossen:** Jede Crew verfügt über ein kleines, zentral geführtes gemeinsames Lager, auf das berechtigte Mitglieder unabhängig von ihrem Standort zugreifen können. Die Kapazität dieses global erreichbaren Lagers ist begrenzt, kann aber erweitert werden.
- **Beschlossen:** Zusätzlich können weitere, standortgebundene Crew-Lager in eigenen Basen oder Stationen errichtet werden. Diese Lager sind getrennte Lagerorte innerhalb des gemeinsamen Crew-Lagersystems.
- **Beschlossen:** Alle Crew-Mitglieder können Lagerbestände einsehen; einzelne Lagerbewegungen sind nur für Mitglieder mit entsprechender Berechtigung sichtbar.
- **Beschlossen:** Neue Mitglieder erhalten entsprechend ihrer zugewiesenen Rolle sofort die vorgesehenen Rechte; eine verpflichtende Probezeit gibt es nicht.
- **Beschlossen:** Für Crews gibt es kein festes Mitgliederlimit.
- **Beschlossen:** Crews verwenden keine Untergruppen oder verschachtelten Organisationsbereiche.
- **Beschlossen:** Crew-Ränge können frei benannt und in ihrer Reihenfolge frei festgelegt werden.
- **Beschlossen:** Berechtigungen werden als einzelne Rechte je Funktion konfiguriert, insbesondere für Schiffe, Lager, Geld, Gebäude, Forschung und Personal.
- **Beschlossen:** Zusätzliche Rollen können unabhängig von Rängen vergeben und mit Rangrechten kombiniert werden.
- **Beschlossen:** Änderungen an Rängen, Rollen und Berechtigungen werden sofort wirksam.
- **Beschlossen:** Untergruppenleitungen und Untergruppenverwaltung entfallen, da keine Untergruppen vorgesehen sind; die Crew-Leitung verwaltet die Crew-Struktur.
- **Beschlossen:** Neben der Mitgliederverwaltung unterstützt die Crew einfache Aufgaben- und Rollenverteilung.
- **Beschlossen:** Jede Crew verfügt über einen gemeinsamen Textchat; separate oder frei erstellbare Unterkanäle sind nicht vorgesehen.
- **Beschlossen:** Spieler erhalten Ingame-Benachrichtigungen und ein persönliches Benachrichtigungszentrum.
- **Beschlossen:** Mitglieder mit entsprechender individueller Berechtigung können wichtige Nachrichten im Crew-Chat anpinnen.
- **Beschlossen:** Es gibt keine gesonderte Crew-Aktivitätsübersicht oder ein Crew-Dashboard.
- **Beschlossen:** Mitglieder können neben Online-/Offline-Status einen frei wählbaren Status und eine kurze Statusnachricht anzeigen.
- **Beschlossen:** Spielerprofile sind für alle Spieler zugänglich.
- **Beschlossen:** Spieler können ihren öffentlichen Spielernamen jederzeit und beliebig oft ändern.
- **Beschlossen:** Profilbilder werden ausschließlich aus einer vorgegebenen Auswahl von Avataren gewählt; eigene Bild-Uploads sind nicht vorgesehen.
- **Beschlossen:** Das öffentliche Spielerprofil zeigt ausschließlich den Spielernamen und den ausgewählten Avatar; persönliche Beschreibungen, Spielstatistiken und weitere Profilangaben sind nicht vorgesehen.
- **Beschlossen:** Spieler können ihren Online-Status jederzeit verbergen oder wieder sichtbar machen.
- **Beschlossen:** Es gibt keine öffentlichen Spielerstatistiken.
- **Neu beschlossen (K 42, 2026-12-31):** Spieler sammeln Erfolge und bekommen Titel von befreundeten Fraktionen. Das ersetzt die frühere Festlegung ohne Auszeichnungen und Titel; für Crews und ihre Mitglieder gilt sie weiter.
- **Beschlossen:** Freundschaften entstehen ausschließlich durch eine Anfrage und gegenseitige Bestätigung.
- **Beschlossen:** Jeder Spieler kann jedem anderen Spieler private Nachrichten senden; eine bestehende Freundschaft ist dafür nicht erforderlich.
- **Beschlossen:** Spieler können andere Spieler blockieren. Blockierte Spieler können keine privaten Nachrichten mehr an die blockierende Person senden.
- **Beschlossen:** Die Spielersuche unterstützt die Suche nach einem exakten Spielernamen; weitergehende Suchfilter sind nicht vorgesehen.
- **Beschlossen:** Spieler können andere Spieler direkt kontaktieren, wenn sie sich im selben Sternensystem befinden.
- **Beschlossen:** Es gibt einen gemeinsamen globalen Chat für alle Spieler; getrennte globale Sprachräume oder Themenkanäle sind nicht vorgesehen.
- **Beschlossen:** Chat-Nachrichten werden nicht dauerhaft gespeichert und verschwinden nach einer Frist: im globalen Chat nach sieben Tagen (K 42, 2026-12-31), im Crew-Chat nach 24 Stunden.
- **Beschlossen:** Es gibt keinen System-Chat und keine systembezogenen Chatkanäle.
- **Beschlossen:** Über die bereits vorgesehene administrative Verwaltung des globalen Chats hinaus wird kein separates erweitertes Moderationssystem mit automatischen Inhaltsfiltern, Spieler-Meldesystem oder abgestuften Chat-Sanktionen umgesetzt.
- **Beschlossen:** Es gibt keine gesonderten Spieler-Moderatorenrollen; die Verwaltung des globalen Chats bleibt bei den Administratoren.
- **Beschlossen:** Die aktuelle Crew-Leitung kann eine Nachfolgeperson bestimmen; die Nachfolge übernimmt unmittelbar mit der Ernennung.
- **Beschlossen:** Verlässt die Crew-Leitung die Crew, ohne eine Nachfolge bestimmt zu haben, übernimmt der ranghöchste dazu berechtigte Stellvertreter.
- **Beschlossen:** Die Crew-Leitung kann ihre Position freiwillig nur zusammen mit der Bestimmung einer Nachfolgeperson abgeben.
- **Beschlossen:** Bei Inaktivität der Crew-Leitung erfolgt keine automatische Übergabe und es wird nicht allein aufgrund von Inaktivität eine Neuwahl ausgelöst; die Leitung bleibt bestehen.
- **Beschlossen:** Eine vorübergehende Stellvertretung mit zeitlich begrenzten erweiterten Leitungsrechten ist möglich; Umfang und Dauer werden festgelegt.
- **Beschlossen:** Bei dauerhafter Nichtverfügbarkeit der Crew-Leitung, etwa durch Kontolöschung oder dauerhafte Sperre, übernimmt ein zuvor bestimmter Stellvertreter.
- **Beschlossen:** Abstimmungen sind konfigurierbar. Wahlberechtigte Gruppen, erforderliche Mehrheiten und Abstimmungsarten können je nach Entscheidungsgegenstand unterschiedlich festgelegt werden.
- **Beschlossen:** Die Auflösung einer Crew kann ausschließlich durch die Crew-Leitung beschlossen werden; eine Zustimmung oder Abstimmung der übrigen Mitglieder ist dafür nicht erforderlich.
- **Beschlossen:** Die Crew-Auflösung wird unmittelbar nach der Entscheidung wirksam und die Abwicklung erfolgt automatisch durch das Spielsystem.
- **Beschlossen:** Das verbleibende Guthaben der Crew-Kasse wird nach Rang oder individuell festgelegten Anteilen an die Mitglieder verteilt.
- **Beschlossen:** Gemeinsame Schiffe, Basen, Stationen und sonstige veräußerbare Vermögenswerte werden bei der Crew-Auflösung verkauft; der Erlös wird an die Mitglieder verteilt.
- **Beschlossen:** Gemeinsame Lagerbestände und Ressourcen werden bei der Crew-Auflösung verkauft; der Erlös wird an die Mitglieder verteilt.
- **Beschlossen:** Laufende Projekte und Aufträge werden mit der Auflösung sofort abgebrochen. Offene Verpflichtungen und Verbindlichkeiten werden mit dem verfügbaren Crew-Vermögen anteilig erfüllt.
- **Beschlossen:** Bei abgebrochenen gemeinsamen Forschungs- und Bauprojekten werden bereits investierte Ressourcen anteilig erstattet.
- **Beschlossen:** Ehemalige Crew-Mitglieder erhalten Zugriff auf das vollständige abschließende Abwicklungsprotokoll.
- **Beschlossen:** Persönliches Eigentum der Mitglieder bleibt von der Crew-Auflösung unberührt.
- **Beschlossen:** Die Mitgliedschaft in einer Crew bleibt bei längerer Inaktivität dauerhaft bestehen; es gibt keine automatische Entfernung allein aufgrund von Inaktivität.
- **Beschlossen:** Die letzte Aktivität bzw. Inaktivität eines Crew-Mitglieds ist für alle Crew-Mitglieder sichtbar.
- **Beschlossen:** Berechtigungen in der Crew bleiben bei längerer Inaktivität unverändert; es gibt keinen automatischen Entzug oder eine automatische Überprüfung allein aufgrund von Inaktivität.
- **Beschlossen:** Neben den bereits festgelegten Regeln zur Nachfolge gibt es keine zusätzlichen Maßnahmen bei Inaktivität der Crew-Leitung; die Leitung bleibt bestehen.
- **Beschlossen:** Inaktivität hat keinerlei Auswirkungen auf persönliches Eigentum, gemeinsame Anteile oder sonstige Vermögensrechte eines Crew-Mitglieds.
- **Beschlossen:** Wichtige Crew-Aktionen werden protokolliert. Die Protokolle sind für die Crew-Leitung einsehbar; Umfang, Aufbewahrung und feinere Zugriffsrechte sind noch festzulegen.
- **Beschlossen:** Kooperation umfasst gemeinsame Expeditionen, Flottenoperationen, Forschungsprojekte und Großbauprojekte.
- **Beschlossen:** Gemeinsame Crew-Infrastruktur kann Flotten, Produktionsketten, Handelsnetzwerke und Forschungsanlagen umfassen, zusätzlich zu gemeinsamen Schiffen, Basen, Stationen und Lagern.
- **Beschlossen:** Gemeinsame Crew-Ressourcen und Infrastruktur bestehen neben persönlichen Vermögenswerten und Besitzständen.
- **Beschlossen:** Crew-Schiffe dürfen ausschließlich von Mitgliedern gesteuert und genutzt werden, die dafür eine entsprechende individuelle Berechtigung besitzen.
- **Beschlossen:** Kauf und Verkauf von Crew-Schiffen ist Mitgliedern mit der dafür vorgesehenen Berechtigung erlaubt.
- **Beschlossen:** Crew-Schiffe bleiben grundsätzlich gemeinschaftlich verfügbar. Berechtigte Mitglieder können sie nutzen, ohne dass sie dauerhaft einzelnen Mitgliedern zugewiesen werden müssen.
- **Beschlossen:** Flotten dürfen von Mitgliedern zusammengestellt und verändert werden, wenn sie über die entsprechende Berechtigung verfügen.
- **Beschlossen:** Verlässt ein Mitglied die Crew oder wird es ausgeschlossen, wird ein von ihm gerade gesteuertes Crew-Schiff sofort automatisch an die Crew zurückgegeben und steht anschließend wieder dem berechtigten Crew-Pool zur Verfügung.
- **Beschlossen:** Bau und Erweiterung gemeinsamer Crew-Basen und -Stationen dürfen Mitglieder mit der entsprechenden individuellen Berechtigung durchführen.
- **Beschlossen:** Module, Gebäude und Einrichtungen gemeinsamer Crew-Basen und -Stationen dürfen Mitglieder mit der entsprechenden individuellen Berechtigung verändern oder entfernen.
- **Beschlossen:** Produktion und sonstige Betriebsabläufe gemeinsamer Crew-Basen und -Stationen werden von Mitgliedern mit entsprechender individueller Berechtigung verwaltet.
- **Beschlossen:** Laufende Betriebskosten gemeinsamer Crew-Basen und -Stationen werden automatisch vollständig aus der Crew-Kasse bezahlt.
- **Beschlossen:** Crew-Basen und -Stationen bleiben auch beim Austritt oder Ausschluss einzelner Mitglieder unverändert im Eigentum der Crew.
- **Beschlossen:** Gemeinsame Forschungsprojekte dürfen von Mitgliedern gestartet werden, die dafür eine entsprechende individuelle Berechtigung besitzen.
- **Beschlossen:** Crew-Forschungsbudgets und -ressourcen dürfen von Mitgliedern mit entsprechender Berechtigung und innerhalb ihrer individuellen Limits eingesetzt werden.
- **Beschlossen:** Forschungsergebnisse bleiben ausschließlich Eigentum der Crew und stehen zugleich allen Crew-Mitgliedern persönlich zur Verfügung.
- **Beschlossen:** Gemeinsame Forschungsanlagen und Labore dürfen von Mitgliedern mit entsprechender individueller Berechtigung verwaltet und verändert werden.
- **Beschlossen:** Verlässt ein Mitglied die Crew oder wird es ausgeschlossen, laufen bereits gestartete gemeinsame Forschungsprojekte unverändert weiter.
- **Beschlossen:** NPC-Personal für die Crew darf von Mitgliedern mit entsprechender individueller Berechtigung eingestellt werden.
- **Beschlossen:** NPC-Personal darf von Mitgliedern mit entsprechender individueller Berechtigung entlassen bzw. dessen Vertrag gekündigt werden.
- **Beschlossen:** Die Zuweisung von NPC-Personal zu Schiffen, Basen, Stationen und Projekten erfolgt durch Mitglieder mit entsprechender individueller Berechtigung.
- **Beschlossen:** Gehälter und laufende Kosten des gemeinsamen Crew-Personals werden automatisch vollständig aus der Crew-Kasse bezahlt.
- **Beschlossen:** Gemeinsames NPC-Personal bleibt beim Austritt oder Ausschluss eines Mitglieds unverändert bei der Crew.
- **Beschlossen:** Gemeinsame Crew-Projekte dürfen von Mitgliedern gestartet werden, die dafür eine entsprechende individuelle Berechtigung besitzen.
- **Beschlossen:** Aufgaben innerhalb gemeinsamer Crew-Projekte dürfen von Mitgliedern mit entsprechender individueller Berechtigung verteilt und verändert werden.
- **Beschlossen:** Die Kosten gemeinsamer Crew-Projekte werden automatisch vollständig aus der Crew-Kasse bezahlt.
- **Beschlossen:** Der Fortschritt gemeinsamer Crew-Projekte ist für alle Crew-Mitglieder vollständig sichtbar.
- **Beschlossen:** Verlässt ein für ein gemeinsames Crew-Projekt verantwortliches Mitglied die Crew oder wird es ausgeschlossen, läuft das Projekt unverändert weiter; die Verantwortung fällt an die Crew zurück.
- **Beschlossen:** Warenkäufe und -verkäufe für die Crew dürfen von Mitgliedern mit entsprechender individueller Berechtigung durchgeführt werden.
- **Beschlossen:** Gemeinsame Handelsrouten und automatische Handelsaufträge dürfen von Mitgliedern mit entsprechender individueller Berechtigung eingerichtet und verändert werden.
- **Beschlossen:** Investitionen und laufende Ausgaben gemeinsamer Handelsaktivitäten werden automatisch vollständig aus der Crew-Kasse bezahlt.
- **Beschlossen:** Gemeinsame Handelsbestände und Handelsangebote dürfen von Mitgliedern mit entsprechender individueller Berechtigung verwaltet werden.
- **Beschlossen:** Verlässt ein für eine gemeinsame Handelsroute oder einen Handelsauftrag verantwortliches Mitglied die Crew oder wird es ausgeschlossen, laufen Route bzw. Auftrag unverändert weiter und gehen in die Verantwortung der Crew über.
- **Beschlossen:** Offizielle Crew-Ankündigungen dürfen von Mitgliedern mit entsprechender individueller Berechtigung veröffentlicht werden.
- **Beschlossen:** Wichtige Nachrichten im Crew-Chat dürfen von Mitgliedern mit entsprechender individueller Berechtigung angeheftet werden.
- **Beschlossen:** Interne Crew-Regeln und organisatorische Einstellungen dürfen von Mitgliedern mit entsprechender individueller Berechtigung verändert werden.
- **Beschlossen:** Wichtige organisatorische Entscheidungen werden automatisch in einem für alle Crew-Mitglieder sichtbaren Crew-Protokoll dokumentiert. Dieses Entscheidungsprotokoll ist von den bereits festgelegten internen Aktionsprotokollen zu unterscheiden, deren Einsicht der Crew-Leitung vorbehalten ist.
- **Beschlossen:** Crew-Mitglieder dürfen interne Aufgaben und Erinnerungen für sich selbst erstellen sowie Aufgaben für andere Mitglieder mit deren Zustimmung anlegen.
- **Beschlossen:** Für offizielle Crew-Mitteilungen gibt es keinen zusätzlichen dauerhaften Mitteilungsbereich; der Crew-Chat und das bestehende, für alle sichtbare Entscheidungsprotokoll reichen aus.
- **Beschlossen:** Das Lesen oder die Kenntnisnahme offizieller Crew-Mitteilungen muss nicht bestätigt werden.
- **Beschlossen:** Crew-Mitteilungen werden nicht in Kategorien unterteilt.
- **Beschlossen:** Offizielle Crew-Mitteilungen richten sich grundsätzlich an die gesamte Crew; gezielte Mitteilungen an einzelne Mitglieder oder bestimmte Rollen sind nicht vorgesehen.
- **Beschlossen:** Veröffentlichte offizielle Crew-Mitteilungen bleiben unverändert bestehen und können nachträglich weder bearbeitet noch zurückgezogen werden.
- **Beschlossen:** Jede Crew besitzt einen gemeinsamen Kalender, der für alle Crew-Mitglieder sichtbar ist.
- **Beschlossen:** Der Crew-Kalender enthält automatisch erkannte Crew-Termine und zusätzlich manuell erstellte Termine.
- **Beschlossen:** Gemeinsame Crew-Kalendertermine dürfen ausschließlich von Mitgliedern mit entsprechender individueller Berechtigung erstellt und bearbeitet werden.
- **Beschlossen:** Crew-Mitglieder können für jeden Kalendereintrag freiwillig ihre Teilnahme zu- oder absagen.
- **Beschlossen:** Für alle von ihnen betroffenen Mitglieder werden automatisch Erinnerungen an gemeinsame Crew-Termine ausgelöst.
- **Beschlossen:** Gemeinsame Crew-Expeditionen und Flotteneinsätze dürfen von Mitgliedern mit entsprechender individueller Berechtigung gestartet werden.
- **Beschlossen:** Die Teilnahme an gemeinsamen Crew-Einsätzen wird sowohl automatisch anhand von Rolle und Verfügbarkeit berücksichtigt als auch über eine freiwillige offene Beitrittsmöglichkeit ermöglicht.
- **Beschlossen:** Schiffe und Besatzungen für gemeinsame Crew-Einsätze dürfen von Mitgliedern mit entsprechender individueller Berechtigung zusammengestellt werden.
- **Beschlossen:** Kosten gemeinsamer Expeditionen und Flotteneinsätze werden automatisch vollständig aus der Crew-Kasse bezahlt.
- **Beschlossen:** Belohnungen und Fundgüter aus gemeinsamen Crew-Einsätzen gehen vollständig in den Crew-Besitz über.
- **Beschlossen:** Gemeinsame Verteidigungsmaßnahmen dürfen von Mitgliedern mit entsprechender individueller Berechtigung organisiert werden.
- **Beschlossen:** Crew-Verteidigungsflotten und ihre Einsatzregeln dürfen von Mitgliedern mit entsprechender individueller Berechtigung verwaltet werden.
- **Beschlossen:** Kosten gemeinsamer Verteidigungsmaßnahmen werden automatisch vollständig aus der Crew-Kasse bezahlt.
- **Beschlossen:** Die Crew reagiert auf Angriffe und erkannte Gefahren automatisch anhand festgelegter Verteidigungsregeln.
- **Beschlossen:** Verlässt ein für gemeinsame Verteidigungsaufträge verantwortliches Mitglied die Crew oder wird es ausgeschlossen, laufen die Aufträge unverändert weiter und gehen in die Verantwortung der Crew über.
- **Beschlossen:** Detaillierte Übersichten über Crew-Vermögen und Finanzen sind ausschließlich für Mitglieder mit entsprechender individueller Berechtigung einsehbar.
- **Beschlossen:** Wirtschaftliche Berichte und Auswertungen über die Crew werden automatisch durch das Spiel erstellt.
- **Beschlossen:** Die gemeinsame Crew-Vermögensübersicht umfasst sämtliche gemeinsamen Vermögenswerte, einschließlich Personal, Forschung und laufender Projekte.
- **Beschlossen:** Laufende Kosten und finanzielle Verpflichtungen werden allen Crew-Mitgliedern als Gesamtbetrag angezeigt; detaillierte Aufschlüsselungen sind nur für entsprechend berechtigte Mitglieder sichtbar.
- **Beschlossen:** Automatische Warnungen bei drohenden finanziellen Engpässen oder hohen Ausgaben werden allen Crew-Mitgliedern angezeigt.
- **Beschlossen:** Alle wichtigen Crew-Aktionen werden protokolliert, einschließlich Vorgängen zu Schiffen, Gebäuden, Forschung, Personal, Handel und Verteidigung.
- **Beschlossen:** Interne Crew-Aktionsprotokolle dürfen ausschließlich von Mitgliedern mit entsprechender individueller Berechtigung eingesehen werden.
- **Beschlossen:** Crew-Aktionsprotokolle werden 30 Tage aufbewahrt.
- **Beschlossen:** Protokolleinträge sind unveränderlich und dürfen weder nachträglich bearbeitet noch gelöscht werden.
- **Beschlossen:** Hinweise auf protokollierte Crew-Aktionen erscheinen ausschließlich in der zentralen Ereignisübersicht; es gibt dafür keine zusätzlichen Einzelbenachrichtigungen.
- **Beschlossen:** Es gibt keine individuelle Leistungsbewertung oder persönliche Beitragswertung für die Crew; für die Crew zählen gemeinsame Ergebnisse.
- **Beschlossen:** Finanzielle Beiträge und Einzahlungen einzelner Mitglieder werden als solche erfasst und in persönlichen Beitragsübersichten dargestellt; andere persönliche Tätigkeiten werden nicht als individuelle Crew-Leistung ausgewertet.
- **Beschlossen:** Persönliche Auszeichnungen oder Leistungstitel für Crew-Mitglieder sind nicht vorgesehen.
- **Beschlossen:** Crew-Ränge und Berechtigungen werden unabhängig von persönlichen Beiträgen oder Leistungswertungen vergeben.
- **Beschlossen:** Jedes Mitglied darf die eigene persönliche Beitragsübersicht einsehen; Übersichten anderer Mitglieder sind nur mit entsprechender Berechtigung zugänglich.
- **Beschlossen:** Crew-Ränge dienen ausschließlich der Hierarchie und der Vergabe bzw. Bündelung von Berechtigungen; sie definieren keine festen Aufgaben oder Tätigkeitsbereiche.
- **Beschlossen:** Zusätzliche Crew-Rollen dürfen von Mitgliedern vergeben und geändert werden, die dafür eine entsprechende individuelle Berechtigung besitzen.
- **Beschlossen:** Ein Crew-Mitglied kann beliebig viele zusätzliche Rollen gleichzeitig besitzen.
- **Beschlossen:** Zusätzliche Rollen bleiben unbegrenzt bestehen, bis sie ausdrücklich geändert oder entzogen werden; ein automatischer zeitlicher Ablauf ist nicht vorgesehen.
- **Beschlossen:** Die vollständigen Zuständigkeiten und Rollen aller Crew-Mitglieder sind für sämtliche Crew-Mitglieder sichtbar.
- [x] Crew-/Gildensystem mit Erstellung und Verwaltung implementieren.
- [x] Crew-Namensänderungen ausschließlich der Crew-Leitung ermöglichen.
- [x] Crew-Logos/Wappen aus einer festen Auswahl vorgefertigter Symbole auswählbar machen.
- [x] Öffentliche Crew-Beschreibungen bereitstellen und ihre Bearbeitung anhand individueller Berechtigungen autorisieren.
- Nicht vorgesehen: Crew-Archivierung als separater Zustand zwischen aktivem Betrieb und vollständiger Auflösung.
- [x] Steuerung, Nutzung und Auftragserteilung für Crew-Schiffe anhand individueller Crew-Berechtigungen autorisieren.
- [x] Kauf und Verkauf von Crew-Schiffen anhand der entsprechenden individuellen Berechtigungen autorisieren.
- [x] Crew-Schiffe als gemeinschaftlich verfügbaren Bestand verwalten; keine dauerhafte persönliche Zuweisung voraussetzen.
- [x] Flottenzusammenstellung und -änderungen anhand individueller Berechtigungen autorisieren.
- [x] Gesteuerte Crew-Schiffe beim Austritt oder Ausschluss eines Mitglieds sofort automatisch in den Crew-Bestand zurückführen.
- [x] Frei benennbare Crew-Ränge mit frei definierbarer Reihenfolge implementieren.
- [x] Einzelrechte für Mitglieder, Kasse, Lager, Gebäude, Schiffe, Planung, Mitteilungen, Protokolle, Forschung, Personal, Projekte, Handel, Flotten und Verteidigung sind umgesetzt.
- [x] Crew-Ränge ausschließlich als Hierarchie- und Berechtigungsstruktur ohne fest zugewiesene Standardaufgaben umsetzen.
- [x] Vergabe und Änderung zusätzlicher Crew-Rollen anhand individueller Berechtigungen autorisieren.
- [x] Beliebig viele gleichzeitig aktive zusätzliche Rollen je Crew-Mitglied unterstützen.
- [x] Zusätzliche Rollen bis zu einer ausdrücklichen Änderung oder einem Entzug dauerhaft bestehen lassen.
- [x] Vollständige Rollen und Zuständigkeiten für alle Crew-Mitglieder sichtbar darstellen.
- [x] Änderungen an Crew-Rängen, Rollen und Berechtigungen sofort wirksam machen; laufende Aktionen und bereits autorisierte Vorgänge sicher behandeln.
- [x] Crew-Kasse als gemeinsames, transaktionssicheres Vermögen zusätzlich zu den persönlichen Spielerbeständen unterstützen; Einzahlungen für alle Mitglieder erlauben und Auszahlungen anhand individueller Berechtigungen und Limits autorisieren.
- [x] Kontostand für alle Crew-Mitglieder anzeigen; Transaktionsdetails ausschließlich berechtigten Mitgliedern zugänglich machen.
- [x] Keine zusätzliche Freigabe oder Abstimmung für größere Ausgaben verlangen; Berechtigungen und Limits serverseitig durchsetzen.
- [x] Mit Crew-Mitteln erworbene Vermögenswerte standardmäßig als Crew-Eigentum erfassen und persönliche sowie gemeinsame Eigentumszuordnung serverseitig absichern.
- [x] Gemeinsame Crew-Schiffe und Flotten zusätzlich zu den persönlichen Schiffen der Mitglieder unterstützen.
- [x] Crew-Schiffe bei Verlust gegen definierte Kosten wiederherstellen können.
- [x] Gemeinsame Finanzierung von Reparatur und Wiederherstellung durch mehrere Crew-Mitglieder unterstützen.
- [x] Gemeinsame Crew-Basen und -Stationen zusätzlich zu den persönlichen Basen/Stationen unterstützen.
- [x] Bau und Erweiterung gemeinsamer Crew-Basen und -Stationen anhand individueller Berechtigungen autorisieren.
- [x] Veränderung und Entfernung von Modulen, Gebäuden und Einrichtungen anhand individueller Berechtigungen autorisieren.
- [x] Produktion und Betriebsabläufe gemeinsamer Crew-Basen und -Stationen anhand individueller Berechtigungen verwalten.
- [x] Start gemeinsamer Forschungsprojekte anhand individueller Crew-Berechtigungen autorisieren.
- [x] Einsatz von Crew-Forschungsbudgets und -ressourcen anhand individueller Berechtigungen und Limits autorisieren.
- [x] Forschungsergebnisse als Crew-Eigentum verwalten und allen Crew-Mitgliedern persönlich zugänglich machen.
- [x] Verwaltung und Veränderung gemeinsamer Forschungsanlagen und Labore anhand individueller Berechtigungen autorisieren.
- [x] Einstellung von NPC-Personal anhand individueller Crew-Berechtigungen autorisieren.
- [x] Entlassung von NPC-Personal und Kündigung von Personalverträgen anhand individueller Crew-Berechtigungen autorisieren.
- [x] Zuweisung von NPC-Personal zu Schiffen, Basen, Stationen und Projekten anhand individueller Berechtigungen autorisieren.
- [x] Gehälter und laufende Kosten des gemeinsamen Crew-Personals automatisch vollständig aus der Crew-Kasse bezahlen.
- [x] Gemeinsames NPC-Personal bei Austritt oder Ausschluss eines Mitglieds unverändert im Crew-Bestand belassen.
- [x] Start gemeinsamer Crew-Projekte anhand individueller Berechtigungen autorisieren.
- [x] Verteilung und Änderung von Aufgaben innerhalb gemeinsamer Crew-Projekte anhand individueller Berechtigungen autorisieren.
- [x] Kosten gemeinsamer Crew-Projekte automatisch vollständig aus der Crew-Kasse bezahlen.
- [x] Fortschritt gemeinsamer Crew-Projekte für alle Crew-Mitglieder vollständig sichtbar machen.
- [x] Bei Austritt oder Ausschluss eines Projektverantwortlichen laufende Projekte unverändert fortsetzen und die Verantwortung an die Crew zurückgeben.
- [x] Käufe und Verkäufe gemeinsamer Crew-Waren anhand individueller Berechtigungen autorisieren.
- [x] Einrichtung und Änderung gemeinsamer Handelsrouten und automatischer Handelsaufträge anhand individueller Berechtigungen autorisieren.
- [x] Investitionen und laufende Ausgaben gemeinsamer Handelsaktivitäten automatisch vollständig aus der Crew-Kasse bezahlen.
- [x] Verwaltung gemeinsamer Handelsbestände und Handelsangebote anhand individueller Berechtigungen autorisieren.
- [x] Gemeinsame Handelsrouten und Handelsaufträge bei Austritt oder Ausschluss eines verantwortlichen Mitglieds unverändert fortsetzen und in die Verantwortung der Crew überführen.
- [x] Veröffentlichung offizieller Crew-Ankündigungen anhand individueller Berechtigungen autorisieren.
- [x] Anheften wichtiger Crew-Chat-Nachrichten anhand individueller Berechtigungen autorisieren.
- [x] Änderung interner Crew-Regeln und organisatorischer Einstellungen anhand individueller Berechtigungen autorisieren.
- [x] Entscheidungsprotokoll: Aufnahmen, Austritte, Ausschlüsse, Leitungswechsel, Ränge, Mitteilungen, interne Regeln, Schutzverträge und die Entscheidungen der übrigen Crew-Funktionen werden festgehalten.
- [x] Interne Aufgaben und Erinnerungen für Mitglieder selbst sowie für andere Mitglieder nach deren Zustimmung unterstützen.
- [x] Start gemeinsamer Crew-Expeditionen und Flotteneinsätze anhand individueller Berechtigungen autorisieren.
- [x] Teilnahme an gemeinsamen Crew-Einsätzen anhand von Rolle und Verfügbarkeit automatisch berücksichtigen und zugleich einen freiwilligen offenen Beitritt ermöglichen.
- [x] Zusammenstellung der Schiffe und Besatzungen für gemeinsame Einsätze anhand individueller Berechtigungen autorisieren.
- [x] Kosten gemeinsamer Expeditionen und Flotteneinsätze automatisch vollständig aus der Crew-Kasse bezahlen.
- [x] Belohnungen und Fundgüter gemeinsamer Einsätze vollständig als Crew-Eigentum verbuchen.
- [x] Organisation gemeinsamer Verteidigungsmaßnahmen anhand individueller Berechtigungen autorisieren.
- [x] Verwaltung von Crew-Verteidigungsflotten und deren Einsatzregeln anhand individueller Berechtigungen autorisieren.
- [x] Kosten gemeinsamer Verteidigungsmaßnahmen automatisch vollständig aus der Crew-Kasse bezahlen.
- [x] Automatische Reaktionen auf Angriffe und erkannte Gefahren anhand konfigurierbarer Verteidigungsregeln umsetzen.
- [x] Gemeinsame Verteidigungsaufträge bei Austritt oder Ausschluss eines verantwortlichen Mitglieds unverändert fortsetzen und in die Verantwortung der Crew überführen.
- [x] Detaillierte Crew-Vermögens- und Finanzübersichten anhand individueller Berechtigungen schützen.
- [x] Wirtschaftliche Berichte und Auswertungen über die Crew automatisch generieren.
- [x] Sämtliche gemeinsamen Vermögenswerte einschließlich Personal, Forschung und laufender Projekte in einer Crew-Übersicht erfassen.
- [x] Gesamtbeträge laufender Kosten und finanzieller Verpflichtungen allen Mitgliedern anzeigen; detaillierte Aufschlüsselungen nur Berechtigten zugänglich machen.
- [x] Alle Crew-Mitglieder automatisch vor drohenden finanziellen Engpässen und hohen Ausgaben warnen.
- [x] Laufende gemeinsame Forschungsprojekte bei Austritt oder Ausschluss eines Mitglieds unverändert fortsetzen.
- [x] Laufende Betriebskosten gemeinsamer Crew-Basen und -Stationen automatisch und vollständig aus der Crew-Kasse abbuchen.
- [x] Crew-Basen und -Stationen bei Austritt oder Ausschluss eines Mitglieds unverändert im Crew-Eigentum belassen.
- [x] Crew-Mittel, Schiffe, Flotten, Basen und Stationen durch Berechtigungen und Audit-Logs gegen unbefugte Nutzung schützen.
- [x] Crew-Mitglieder und Einladungen verwalten.
- [x] Einladungen, Aufnahmeentscheidungen und Ausschlüsse anhand individueller Crew-Berechtigungen autorisieren.
- [x] Crew-Aufnahmen ohne zusätzliche, von der Crew festgelegte Zulassungsbedingungen ermöglichen.
- [x] Bewerbern ermöglichen, Crew-Mitglieder vor der Aufnahme über private Nachrichten zu kontaktieren.
- [x] Abgelehnte Bewerbungen unmittelbar nach der Entscheidung löschen.
- [x] Ein einmaliges Einspruchsverfahren für ausgeschlossene Mitglieder bei der Crew-Leitung bereitstellen; deren Entscheidung ist endgültig.
- Nicht vorgesehen: Neutrale oder externe Überprüfung von Crew-Ausschlüssen.
- Nicht vorgesehen: Veto- oder Blockademechanismen gegen Entscheidungen der Crew-Leitung innerhalb ihrer Berechtigungen.
- Nicht vorgesehen: Zusätzliche Freigabe-, Mehr-Augen- oder Sonderlimits für Crew-Kassenausgaben über die bestehenden individuellen Berechtigungen und Limits hinaus.
- Nicht vorgesehen: Gesondertes Meldesystem für interne Crew-Konflikte oder Missbrauch.
- Nicht vorgesehen: Besonderes Verfahren zur vorübergehenden Sperrung von Crew-Leitungsrechten; es gelten die regulären Nachfolgeregeln.
- [x] Freiwilligen Crew-Austritt durch eine einfache Bestätigung auslösen und Crew-Zugriffe danach sofort entziehen.
- [x] Crew-Aufgaben und -Aufträge eines austretenden oder ausgeschlossenen Mitglieds sofort abbrechen; private Handelsgeschäfte und persönliche Aufträge unverändert fortführen. Aufträge der Crew-Schiffe gehören der Crew und laufen weiter.
- [x] Persönliche Vermögenswerte an Crew-Standorten beim Austritt/Ausschluss automatisch und sicher in persönliche Lager übertragen. Der Fall tritt nicht ein: Crew-Lager und Crew-Basen nehmen nur Eigentum der Crew auf, Persönliches bleibt immer in persönlichen Lagern.
- [x] Ausschlüsse unmittelbar nach Entscheidung einer entsprechend berechtigten Person wirksam machen, ohne verpflichtende vorherige Anhörung.
- [x] Ausgeschlossene Mitglieder stets über den konkreten Ausschlussgrund informieren.
- [x] Wiedereintritt ehemaliger Mitglieder über eine neue Einladung ermöglichen.
- [x] Crew-Lager auf gemeinsames Crew-Eigentum beschränken und persönliche Gegenstände dort technisch verhindern.
- [x] Zugriff auf Crew-Lager anhand individueller Lagerberechtigungen autorisieren und Entnahmen innerhalb der jeweiligen Rechte ermöglichen.
- [x] Warenverwaltung, Kapazität, Lagerplätze (Bau von Basen) und Einsicht in Bewegungen sind getrennte Rechte.
- [x] Ein kleines, global erreichbares Crew-Lager mit begrenzter, erweiterbarer Kapazität implementieren.
- [x] Zusätzliche standortgebundene Crew-Lager in eigenen Basen und Stationen errichtbar machen und in das gemeinsame Crew-Lagersystem integrieren.
- [x] Lagerbestände für alle Crew-Mitglieder sichtbar machen; Lagerbewegungen nur für entsprechend Berechtigte anzeigen.
- [x] Neue Mitglieder ohne verpflichtende Probezeit mit den Rechten ihrer zugewiesenen Rolle ausstatten.
- [x] Nachfolge durch die aktuelle Crew-Leitung bestimmen und unmittelbar mit der Ernennung übertragen können.
- [x] Beim Austritt der Leitung ohne benannte Nachfolge den ranghöchsten berechtigten Stellvertreter übernehmen lassen.
- [x] Freiwillige Abgabe der Leitungsposition nur zusammen mit einer Nachfolgebestimmung zulassen.
- [x] Zeitlich begrenzte Stellvertretungen mit erweiterten, konfigurierbaren Leitungsrechten unterstützen.
- [x] Bei dauerhaft deaktiviertem oder gelöschtem Konto übernimmt das ranghöchste Mitglied mit dem Recht „Stellvertretung“. **Vorläufige Annahme (noch zu bestätigen):** Fehlt bei einer Löschung eine Stellvertretung, übernimmt das ranghöchste Mitglied; eine Crew ohne weitere Mitglieder wird aufgelöst.
- [x] Konfigurierbare Crew-Abstimmungen mit unterschiedlichen Wahlberechtigungen und Mehrheitsregeln unterstützen.
- [x] Crew-Auflösung ausschließlich durch die Crew-Leitung auslösen lassen; keine Mitgliederabstimmung voraussetzen.
- [x] Crew-Auflösung unmittelbar wirksam werden lassen und die vollständige Abwicklung automatisch durch das Spielsystem durchführen.
- [x] Bei Crew-Auflösung das verbleibende Kassenvermögen nach Rang oder individuell festgelegten Anteilen verteilen.
- [x] Planeten, Basen, Schiffe und Lagerbestände bei der Auflösung verkaufen und den Erlös verteilen.
- [x] Gemeinsame Lagerbestände und Ressourcen verkaufen und den Erlös verteilen.
- [x] Laufende Projekte und Aufträge bei Crew-Auflösung abbrechen und offene Verpflichtungen/Verbindlichkeiten mit dem verfügbaren Crew-Vermögen anteilig erfüllen; persönliche Vermögenswerte unangetastet lassen.
- [x] Bei abgebrochenen gemeinsamen Forschungs- und Bauprojekten bereits investierte Ressourcen anteilig erstatten.
- [x] Ehemaligen Crew-Mitgliedern das vollständige abschließende Abwicklungsprotokoll zugänglich machen.
- [x] Persönliche Beitragsübersichten ohne individuelle Leistungsbewertung gemeinsamer Crew-Ergebnisse bereitstellen.
- [x] Finanzielle Beiträge und Einzahlungen pro Mitglied erfassen und in der persönlichen Beitragsübersicht darstellen; keine individuelle Auswertung anderer Tätigkeitsbereiche vornehmen.
- Nicht vorgesehen: Persönliche Auszeichnungen oder Leistungstitel für Crew-Mitglieder.
- [x] Crew-Ränge und Berechtigungen unabhängig von persönlichen Beiträgen und Leistungswertungen verwalten.
- [x] Eigene Beitragsübersichten für jedes Mitglied zugänglich machen und fremde Übersichten anhand individueller Berechtigungen schützen.
- [x] Wichtige Crew-Aktionen aus den Bereichen Schiffe, Gebäude, Forschung, Personal, Handel und Verteidigung protokollieren.
- [x] Einsicht in interne Crew-Aktionsprotokolle anhand individueller Berechtigungen beschränken.
- [x] Crew-Aktionsprotokolle nach 30 Tagen automatisch auslaufen lassen.
- [x] Die Datenbank verhindert Änderungen an Protokolleinträgen und ihr Löschen, außer nach Ablauf der Frist und bei der Crew-Auflösung.
- [x] Hinweise auf protokollierte Aktionen ausschließlich in der zentralen Ereignisübersicht darstellen und keine zusätzlichen Einzelbenachrichtigungen auslösen.
- [x] Globalen Chat mit administrativer Verwaltung und Moderation implementieren.
- Nicht vorgesehen: Systembezogene Chatkanäle.
- [x] Crew-Chat implementieren.
- Nicht vorgesehen: Ein zusätzlicher dauerhafter Mitteilungsbereich neben Crew-Chat und Entscheidungsprotokoll.
- Nicht vorgesehen: Lesebestätigungen oder Kenntnisnahmebestätigungen für offizielle Crew-Mitteilungen.
- Nicht vorgesehen: Kategorien für Crew-Mitteilungen.
- Nicht vorgesehen: Zielgruppenauswahl für offizielle Crew-Mitteilungen; sie richten sich an die gesamte Crew.
- Nicht vorgesehen: Nachträgliches Bearbeiten oder Zurückziehen veröffentlichter offizieller Crew-Mitteilungen.
- [x] Gemeinsamen, für alle Crew-Mitglieder sichtbaren Kalender bereitstellen.
- [x] Automatisch erkannte Crew-Termine und manuell erstellte Termine im Crew-Kalender unterstützen.
- [x] Erstellen und Bearbeiten von Crew-Kalenderterminen anhand individueller Berechtigungen autorisieren.
- [x] Freiwillige Zu- und Absagen der Mitglieder je Crew-Termin erfassen und anzeigen.
- [x] Betroffene Crew-Mitglieder automatisch an gemeinsame Termine erinnern.
- [x] Private Nachrichten implementieren.
- [x] Freundesliste und Online-Status unterstützen.
- [x] Nachrichten serverseitig autorisieren und nur flüchtig für die notwendige Zustellung bzw. kurze Chat-Anzeige vorhalten; keine dauerhafte Nachrichtenpersistenz.
- [x] Blockieren von Spielern unterstützen. Ein separates Meldesystem für Chatnachrichten ist nicht vorgesehen.
- [x] Technischen Spam-Schutz und Rate Limits für Chat-Endpunkte implementieren; kein separates automatisiertes Inhaltsmoderationssystem.
- [x] Kurze technische Aufbewahrungsdauer und administrative Zuständigkeit für den globalen Chat dokumentieren.
- [x] Nachrichten erscheinen sofort über WebSocket, mit Wiederverbindung, Rückfall auf regelmäßige Abrufe und sichtbarem Zustellstatus.
- [x] Nachrichteninhalte sicher rendern und XSS verhindern.
- [x] Freundschaftsanfragen, Zusagen und neue private Nachrichten sowie Einladung, Aufnahme, Ausschluss, Leitungswechsel und Auflösung einer Crew erzeugen Benachrichtigungen, ebenso Crew-Termine, Aufgaben, Abstimmungen und Stellvertretungen.
- [x] Automatische Benachrichtigungen auf besonders wichtige Ereignisse beschränken; alles Weitere ist in der Ereignisübersicht einblendbar.
- [x] Während der Offline-Zeit angefallene wichtige Benachrichtigungen sammeln und beim nächsten Login vollständig nachliefern.
- [x] Benachrichtigungen ausschließlich im persönlichen Benachrichtigungszentrum anzeigen; keine zusätzlichen Spiel-Pop-ups ausgeben.
- [x] Benachrichtigungsstatus und -verwaltung automatisch durch das Spielsystem steuern; keine manuelle Gelesen-Markierung oder Archivierung anbieten.
- [x] Aufbewahrungs- und Löschfristen abhängig von der Benachrichtigungsart automatisch anwenden. (30 Tage für Freunde, Nachrichten und Tausch, sonst 90 Tage; vorläufig.)

**Vorher verstehen:** Abschnitte 4, 5, 6, 16 und 18.

---

## 18. Sicherheit, Datenschutz und Missbrauchsschutz

- [x] Bedrohungsmodell für Client, API, Echtzeitverbindungen und Adminzugänge erstellen. (`docs/security.md`)
- [x] Serverautorität für alle Spielregeln erzwingen.
- [x] Authentifizierung, Autorisierung und Rollenprüfungen zentral umsetzen.
- [x] Eingaben und Payloads strikt validieren.
- [x] Rate Limits und Missbrauchsschutz für kritische Endpunkte implementieren.
- [x] Schutz gegen CSRF, XSS, Injection und unsichere Deserialisierung gewährleisten.
- [x] Sichere Speicherung und Rotation von Secrets vorsehen.
- [x] Adminaktionen mit Audit-Logs versehen.
- [x] Wirtschaftliche Operationen und Besitzänderungen gegen Replay und Race Conditions absichern.
- [x] Private Nachrichten und sensible Kontodaten vor unbefugtem Zugriff schützen.
- [x] Datenschutzfreundliche Logs ohne unnötige personenbezogene Inhalte sicherstellen.
- [x] Datenaufbewahrung und Löschprozesse definieren.
- [x] Sicherheitsupdates und Dependency-Scanning in den Entwicklungsprozess aufnehmen.
- [x] Backup-Zugriffe und Produktionszugänge restriktiv gestalten. (Regeln in `docs/security.md`; Backups und `.env` legt der Installer nur für den Betriebsbenutzer lesbar an.)
- [x] Einladungssystem gegen Enumeration und Missbrauch absichern.
- [x] Optionale Zwei-Faktor-Authentifizierung per Authenticator-App sicher implementieren.
- [x] Accountlöschung jederzeit nach ausdrücklicher Bestätigung durch den Spieler ermöglichen und sämtliche zugehörigen Spielbesitztümer und Spieldaten endgültig löschen.
- Nicht vorgesehen: Automatische Deaktivierung oder Löschung inaktiver Accounts.
- Nicht vorgesehen: Eigenständige Kontodaten-Ansicht oder Datenexport für Spieler.
- [x] Passwort-Zurücksetzung über zeitlich begrenzte, einmalig verwendbare E-Mail-Links absichern.
- [x] Account-Löschung mit ausdrücklicher Bestätigung und nachvollziehbarem, endgültigem Löschprozess umsetzen; sämtliche zugehörigen Spielbesitztümer und Spieldaten löschen.
- [x] Datensparsamkeit durchsetzen: nur notwendige Kontodaten speichern und nicht öffentlich ausgeben.
- **Beschlossen:** Eine Zwei-Faktor-Authentifizierung wird allen Spielern optional angeboten.
- **Beschlossen:** Inaktive Accounts bleiben unbegrenzt bestehen und werden nicht automatisch deaktiviert oder gelöscht.
- **Beschlossen:** Spieler können die Löschung ihres Accounts jederzeit selbst mit einer ausdrücklichen Bestätigung beantragen.
- **Beschlossen:** Bei einer Accountlöschung werden sämtliche zugehörigen Spielbesitztümer und Spieldaten endgültig gelöscht; es erfolgt keine Übertragung oder wirtschaftliche Abwicklung.
- **Beschlossen:** Es gibt keine eigene Funktion, mit der Spieler ihre gespeicherten personenbezogenen Kontodaten einsehen oder exportieren können.

**Vorher verstehen:** Abschnitte 4, 5, 6, 12, 17 und 19.

---

## 19. Administration, Betrieb und Moderation

- [x] Geschützten Adminbereich implementieren.
- [x] Rollenbasierte Adminberechtigungen definieren.
- [x] Spieler suchen und Kontostatus einsehen können.
- [x] Einladungen erstellen, widerrufen und verwalten können.
- [x] Galaxie und Sternensysteme einsehen und administrativ bearbeiten können. (Stationen und Ereignisse; Sterne und Planeten entstehen unverändert aus dem Startwert.)
- [x] NPCs und Fraktionen verwalten können. (Beziehungen, Kriege und NPC-Stationen)
- [x] Wirtschaft und Transaktionen überwachen können.
- [x] Missionen und dynamische Ereignisse administrativ auslösen können.
- [x] Logs, Fehler und Serverstatus einsehen können.
- [x] Spieler sperren, entsperren oder deaktivieren können.
- [x] Missbrauchsmeldungen und Moderationsfälle bearbeiten können.
- [x] Weltzustände und Systemstatus diagnostizieren können.
- [x] Wirtschaftliche Transaktionen nachvollziehen können.
- [x] Administrative Korrekturen nur mit Berechtigung, Audit-Log und Begründung zulassen.
- [x] Spielwerte im Adminbereich nach Kategorien ändern können, mit Grenzen, Begründung und Protokoll.
- [x] Hintergrundjobs und Generatorstatus überwachen können.
- [x] Betriebsmetriken und Fehlerübersichten bereitstellen.
- [x] Adminaktionen gegen CSRF, Session-Missbrauch und Privilege Escalation absichern.
- **Beschlossen (2026-12-31):** Spieler melden andere Spieler mit Grund und Beschreibung, aber keine einzelnen Chatnachrichten, weil Abschnitt 17 kein Meldesystem für den Chat vorsieht. Die Moderatorenrolle betrifft nur Konten und Meldungen, den globalen Chat verwalten weiterhin die Administratoren.

**Vorher verstehen:** Abschnitte 4, 5, 6 und 18.

---

## 20. Performance, Skalierung und Zuverlässigkeit

- [x] Lastannahmen und Zielmetriken für mindestens 20 gleichzeitige Spieler dokumentieren.
- [x] Architektur so gestalten, dass höhere Spielerzahlen möglich bleiben.
- [x] Interest Management für Systeme, Schiffe, NPCs und Ereignisse implementieren.
- [x] Nur relevante Zustandsänderungen an verbundene Clients übertragen.
- [x] Datenbankzugriffe und häufige Abfragen messen und optimieren.
- [x] Hintergrundjobs begrenzen und überwachen.
- [x] Generierung bei Bedarf durchführen und teure Berechnungen cachen.
- **Beschlossen:** Die Offline-Welt nutzt ein hybrides Simulationsmodell aus ereignisbasierter Fortschreibung und regelmäßigen Updates relevanter Systeme.
- [x] Serverseitige Tick-/Update-Strategie und Intervalle für relevante Systeme definieren.
- [x] Backpressure und Limits für Echtzeitnachrichten implementieren.
- [x] Wiederverbindung und kurzzeitige Ausfälle robust behandeln.
- [x] Lasttests mit reproduzierbaren Seed-Testwelten erstellen.
- [x] Engpässe anhand von Messungen statt Vermutungen beheben.
- [x] Backup- und Restore-Prozesse regelmäßig testen.
- [x] Monitoring, Alerts und Fehlerdiagnose dokumentieren.

**Vorher verstehen:** Abschnitte 2, 4, 5, 7, 8 und 16.

---

## 21. Audio, Atmosphäre und Spielkomfort

- **Beschlossen:** Das Spiel nutzt dezente, atmosphärische Science-Fiction-Hintergrundmusik.
- **Beschlossen:** Die Klanggestaltung ist cinematisch und atmosphärisch, mit großen Klangflächen.
- **Beschlossen:** Umgebungsgeräusche sind ortsabhängig und unterscheiden sich beispielsweise zwischen Stationen, Schiffen und Planeten.
- **Beschlossen:** Umfangreiche Soundeffekte begleiten nahezu alle relevanten Spielaktionen.
- **Beschlossen:** Musik, Soundeffekte und Umgebungsgeräusche besitzen getrennte Lautstärkeregler.
- [x] Audioarchitektur und Asset-Organisation definieren.
- [x] Hintergrundmusik und ortsabhängige Umgebungsatmosphäre integrieren.
- [x] Umfangreiche Soundeffekte für relevante Spielaktionen integrieren.
- [x] Getrennte Lautstärkeregler für Musik, Effekte und Umgebungsgeräusche bereitstellen.
- [x] Audioeinstellungen dauerhaft speichern.
- [x] Audio nur bei passenden Zuständen und ohne unnötige Netzwerkabhängigkeit abspielen.
- [x] Performance und Barrierefreiheit berücksichtigen.

**Vorher verstehen:** Abschnitt 16.

---

## 22. Teststrategie, Release und Wartung

- [x] Unit-Tests für Domänenlogik und Berechnungen erstellen.
- [x] Integrationstests für Persistenz, Transaktionen und Services erstellen.
- [x] API- und Client-Server-Verträge testen: API-Tests je Spielsystem, Browsertests mit dem echten Client und ein vollständiger Abgleich der Datentypen lesender Anfragen durch die Typprüfung in der CI.
- [x] Tests für konkurrierende wirtschaftliche Operationen erstellen.
- [x] Tests für Wiederverbindung und doppelte Requests erstellen.
- [x] Generatoren mit festen Seeds und erwarteten Ergebnissen testen.
- [x] Generatorversionen und Rückwärtskompatibilität testen.
- [x] Offline-Fortschritt mit kontrollierter Zeit simulieren und testen.
- [x] End-to-End-Tests für zentrale Spielerabläufe erstellen.
- [x] Seed-basierte Testwelten für reproduzierbare Szenarien bereitstellen.
- [x] Last- und Stabilitätstests für Multiplayer-Sitzungen erstellen.
- [x] Sicherheitsrelevante Regressionstests ergänzen.
- [x] CI muss relevante Tests und Builds ausführen.
- [x] Release- und Rollback-Prozess dokumentieren.
- [x] Datenbankmigrationen vor Release testen.
- [x] Produktions- und Testumgebungen strikt trennen.
- [x] Release-Checkliste und Wartungsprozess dokumentieren.

**Vorher verstehen:** Abschnitte 3 bis 21.

---

## 23. Offene Produkt- und Technikentscheidungen

Diese Punkte sind nicht stillschweigend zu entscheiden. Vor einer Umsetzung mit wesentlicher Auswirkung ist eine dokumentierte Entscheidung erforderlich.

**Beschlossen (2026-12-31):** K 42 hat die gesammelten Fragen beantwortet. Alle vorläufigen Zahlenwerte im Code und in `docs/` gelten jetzt und werden nach dem Probespielen angepasst.

- [x] Konkrete numerische Reiseparameter und Balancing-Kennwerte für Geschwindigkeit, Treibstoffverbrauch und Beschleunigung festlegen; alle Werte sind zentral konfigurierbar und testbar. **Beschlossen (2026-12-31):** Die hinterlegten Werte gelten. Angepasst wird nach dem Probespielen.
- [x] Konkrete Wirtschaftsformeln, Startkapital, Wechselkursmechanismen, Steuersätze, Gebühren, Preisgrenzen und Balanceparameter. **Beschlossen (2026-12-31):** 1.000 Credits Startguthaben, regionale Preise zwischen dem halben und doppelten Grundpreis, zentral änderbar in `src/server/market/trade.ts` und `src/server/economy/simulation.ts`. Stationen behalten je nach Ruf 1 bis 8 Prozent von Verkäufen zwischen Spielern. Angepasst wird nach dem Probespielen.
- [x] Details der automatisierten Logistik (Routenplanung, Auftragsprioritäten, Lagerreservierung, Treibstoff und Fehlerbehandlung) festlegen. **Beschlossen (2026-12-31):** Schiffsaufträge mit bis zu zehn Schritten setzen einen Navigationscomputer voraus, versuchen es bei vorübergehenden Hindernissen fünfmal erneut und pausieren dann mit einer Meldung; außer den Betriebskosten gibt es keinen Aufpreis. Angepasst wird nach dem Probespielen.
- [x] Verbleibende fachliche Grenzfälle der Offline-Simulation konkretisieren, insbesondere Prioritäten bei konkurrierenden Ereignissen und die Wahrung identischer Ergebnisse bei mathematischer Zusammenfassung. **Beschlossen (2026-12-31):** Es wird exakt gerechnet, als wäre der Server durchgelaufen. Treffen Ereignisse auf denselben Zeitpunkt, kommt der Spieler zuerst: Ankunft und Lieferung zählen vor einem Angriff.

- [x] Konkrete Kosten- und Beitragsregeln für Wiederherstellung von Crew-Schiffen. **Beschlossen (2026-12-31):** 60 % des Neupreises von Schiff und Modulen, 14 Tage Frist, freie Beiträge der Mitglieder mit Erstattung nach Fristablauf; den Rest kann die Crew-Kasse zahlen. Private Schiffe kosten ebenso viel, das letzte eigene Schiff wird kostenlos durch einen Aufklärer ersetzt. Angepasst wird nach dem Probespielen.
- [x] Höhe der Schiffs-Betriebskosten, Verschleiß und Verlustrisiko. **Beschlossen (2026-12-31):** 3, 8 oder 20 Credits je Reisestunde und Schiffsklasse plus 0,4 % des Modulpreises, Abrechnung nach jedem Abschnitt, schnellerer Verschleiß ohne Zahlung, 30 % Verlustrisiko nach einer Niederlage in gefährlichen Gebieten vor Abzug von Schilden und Rettungsbake. Angepasst wird nach dem Probespielen.
- [x] Details zu Lagerzugriff, Lagerkapazitäten und möglichem Schutz gemeinsamer Lager. **Beschlossen (2026-12-31):** Die hinterlegten Größen und Preise gelten, Rechte regeln den Zugriff auf gemeinsame Lager. Angepasst wird nach dem Probespielen.
- [x] Weitere Detailregeln für freie Planeten, Bauplätze und Beanspruchungskosten in Abhängigkeit von Größe/Attraktivität; Dauer, Verlängerung, Ablauf und Missbrauchsschutz der Reservierung sowie Konfliktfälle festlegen. **Beschlossen (2026-12-31):** Die hinterlegten Kosten und Fristen gelten ([Basen](docs/bases.md)). Angepasst wird nach dem Probespielen.
- [x] Datenschutz-, Aufbewahrungs- und Moderationsfristen. **Beschlossen (2026-12-31):** 14 Tage Wartefrist vor der Kontolöschung, 30 Tage für Zugangsdaten, 30 oder 90 Tage für Benachrichtigungen; Audit-Protokoll und Geldbuch unbegrenzt ohne Namen.
- [x] Konkrete Skalierungsziele über die Mindestanforderung von 20 gleichzeitigen Spielern hinaus. **Beschlossen (2026-12-31):** 50 gleichzeitige Spieler; die CI prüft das bei jeder Änderung.
- [x] Audio- und Grafikstil sowie Asset-Pipeline. **Beschlossen (2026-12-31):** ruhige, im Browser erzeugte Klangflächen ohne Klangdateien. Der Grafikstil ist leuchtende Vektorgrafik, ebenfalls im Browser erzeugt und ohne Bilddateien.
- [ ] Konkrete Ausgestaltung langfristiger Sandbox-Ziele und Endgame-Balancing; vorgesehen sind große Schiffe/Flotten, Megabasen/Raumstationen, wirtschaftliche Macht/Handelsnetzwerke und seltene Entdeckungen/gefährliche Gebiete, ohne festes Spielende. **Beschlossen (2026-12-31):** Erst wird gespielt, dann entschieden, was als Nächstes entsteht. Auf Wunsch von K 42 am selben Tag erneut vorgelegt und bestätigt.

- **Abgeleitet und festgelegt:** Der erste produktive Betrieb läuft als modularer Monolith auf einem einzelnen Linux-Server. Eine Aufteilung in mehrere Anwendungsserver oder Dienste erfolgt erst bei nachgewiesenem Skalierungsbedarf.
- **Beschlossen (2026-12-31):** Die Anwendung läuft ohne Docker direkt auf dem Server: als systemd-Dienst mit eigenem Node.js, daneben PostgreSQL. Das Backend liefert den React-Client aus; ein Reverse Proxy übernimmt HTTPS und die Weiterleitung von REST- und WebSocket-Verbindungen. Die frühere Festlegung auf Docker Compose war abgeleitet und nicht von K 42 beschlossen.
- **Abgeleitet und festgelegt:** Persistente Datenbank- und Konfigurationsdaten liegen getrennt vom Programm, jede Version in einem eigenen Ordner. Updates müssen wiederholbar sein, Daten und Konfiguration schützen sowie vor und nach Änderungen Sicherungen und Integritätsprüfungen ermöglichen.

**Vorher verstehen:** Abschnitte 1 und 2 sowie der jeweils betroffene Fachbereich.

---

## 24. Empfohlene Entwicklungsreihenfolge

Die Reihenfolge ist eine Abhängigkeitsorientierung, kein Zwang zu einem einzigen linearen Release. Fachbereiche können parallel entwickelt werden, wenn ihre Schnittstellen stabil und abgestimmt sind.

1. Repository- und Engineering-Grundlagen (Abschnitt 3).
2. Architekturentscheidungen und Backend-Grundsystem (Abschnitte 2 und 4).
3. Persistenz, Migrationen und Testinfrastruktur (Abschnitt 5).
4. Konten, Einladungen und Sitzungen (Abschnitt 6).
5. Seed- und generatorversionsbasierte Weltgenerierung (Abschnitt 7).
6. Grundlegender Client, Navigation und Sternkarte (Abschnitte 8 und 16).
7. Schiffe, Module, Inventar und Stationen (Abschnitte 9 bis 11).
8. Transaktionssichere Wirtschaft und Handel (Abschnitt 12).
9. NPCs, Kampf, Fraktionen und Missionen (Abschnitte 13 und 14).
10. Erkundung und Erstentdeckungen (Abschnitt 15).
11. Crew, Chat und private Nachrichten (Abschnitt 17).
12. Adminbereich, Sicherheitshärtung und Betrieb (Abschnitte 18 und 19).
13. Performance, Skalierung, Audio und Release-Reife (Abschnitte 20 bis 22).

### Bearbeitungsstand der Arbeitspakete

Die Umsetzung läuft in Arbeitspaketen. Diese Tabelle, die Phasen oben und alle Markierungen der Abschnitte 2 bis 22 speisen das
[Implementation-Dashboard](docs/implementation-dashboard.html). Nach jeder Änderung an dieser Datei erzeugt `npm run dashboard` es neu; ein
automatischer Test meldet Abweichungen. Reihenfolge und Zuschnitt geplanter Pakete können sich ändern.

| Paket | Inhalt | Phase | Stand |
| --- | --- | --- | --- |
| 1 | Ressourcenkatalog und Reparatur des Hauptzweigs | 7 | Umgesetzt (PR 32) |
| 2 | Stationsmarkt mit Verkaufsangeboten | 8 | Umgesetzt (PR 33) |
| 3 | Inventar ansehen, verschieben und teilen | 7 | Umgesetzt (PR 34) |
| 4 | Reisen zwischen Sternsystemen | 6 | Umgesetzt (PR 35) |
| 5 | Rohstoffabbau mit Schiffsmodulen | 7 | Umgesetzt (PR 36) |
| 6 | Handel an Stationen | 8 | Umgesetzt (PR 37) |
| 7 | Schiffe und Module kaufen | 7 | Umgesetzt (PR 38) |
| 8 | Kursänderung und Benachrichtigungen | 6 | Umgesetzt (PR 39) |
| 9 | Kaufgesuche und Schiffsverkauf | 8 | Umgesetzt (PR 40) |
| 10 | Herstellung mit festen Rezepten | 7 | Umgesetzt (PR 41) |
| 11 | Missionen von NPC-Stationen | 9 | Umgesetzt (PR 42) |
| 12 | Fraktionen und persönlicher Ruf | 9 | Umgesetzt (PR 43) |
| 13 | Kampf und Piraten | 9 | Umgesetzt (PR 44) |
| 14 | Erkundung mit Scans und Logbuch | 10 | Umgesetzt (PR 45) |
| 15 | Chat, private Nachrichten und Freunde | 11 | Umgesetzt (PR 46) |
| 16 | Crews mit Rängen, Rechten und Kasse | 11 | Umgesetzt (PR 47) |
| 17 | Gemeinsames Crew-Lager | 11 | Umgesetzt (PR 48) |
| 18 | Sofortige Aktualisierung über WebSocket | 2 | Umgesetzt (PR 49) |
| 19 | Planeten beanspruchen und Basen bauen | 7 | Umgesetzt (PR 50) |
| 20 | Basen für Crews | 11 | Umgesetzt (PR 51) |
| 21 | Herstellung in eigenen Basen | 7 | Umgesetzt (PR 52) |
| 22 | Aufgaben, Termine und Abstimmungen für Crews | 11 | Umgesetzt (PR 53) |
| 23 | Roadmap abgeglichen, Dashboard aus der Roadmap erzeugt | 1 | Umgesetzt |
| 24 | Gemeinsame Schiffe für Crews | 11 | Umgesetzt (PR 55) |
| 25 | Flottenreisen und Routen mit Zwischenzielen | 6 | Umgesetzt (PR 56) |
| 26 | Reiseereignisse, Militär und weitere Begegnungen | 9 | Umgesetzt (PR 57) |
| 27 | Direkthandel, Shops und Lager an Stationen | 8 | Umgesetzt (PR 58) |
| 28 | Regionale Preise und NPC-Wirtschaft | 8 | Umgesetzt (PR 59) |
| 29 | Fraktionsentwicklung, Ereignisse und weitere Missionen | 9 | Umgesetzt (PR 60) |
| 30 | Forschung, Personal und Projekte für Crews | 11 | Umgesetzt (PR 61) |
| 31 | Kontolöschung und Sicherheitsprüfung | 12 | Umgesetzt (PR 62) |
| 32 | Adminbereich | 12 | Umgesetzt (PR 63) |
| 33 | Audio, Browsertests, Lasttests und Release | 13 | Umgesetzt (PR 64) |
| 34 | Sicherere Routen, Bordcomputer und Notruf | 6 | Umgesetzt (PR 65) |
| 35 | Karten: Symbole, Landezonen, Drehung, andere Schiffe | 6 | Umgesetzt (PR 66) |
| 36 | Qualität, Baupläne und persönliche Forschung | 7 | Umgesetzt (PR 67) |
| 37 | Betriebskosten, Verschleiß, Flottenvorräte und Schiffsverlust | 12 | Umgesetzt (PR 68) |
| 38 | Autonome Schiffsaufträge | 2 | Umgesetzt (PR 69) |
| 39 | Gemeinsamer Handel der Crew und Schutz ihrer Fracht | 4 | Umgesetzt (PR 70) |
| 40 | Handelsrouten der Crew ohne steuerndes Mitglied | 2 | Umgesetzt (PR 71) |
| 41 | Flotten und Expeditionen der Crew | 7 | Umgesetzt (PR 72) |
| 42 | Angriffe auf Basen, Geschütztürme und Verteidigung der Crew | 6 | Umgesetzt (PR 73) |
| 43 | Monde und Landezonen | 6 | Umgesetzt (PR 74) |
| 44 | Reisen abrunden: Kurswechsel, Notruf im freien Raum, Nachkaufen, Raumgebiete, belegte Landestellen | 6 | Umgesetzt (PR 75) |
| 45 | Erkundungsdaten, Entdeckungen, Logbuch und Bedienung des Inventars | 12 | Umgesetzt (PR 76) |
| 46 | Märkte in Basen, Bergung verlorener Fracht und Stationsarten der Fraktionen | 12 | Umgesetzt (PR 77) |
| 47 | Schiffsschäden, Crew-Regeln und Benachrichtigungen | 12 | Umgesetzt (PR 78) |
| 48 | Hintergrundaufgaben, Betrieb mit HTTPS und Backups, Schiffe der Fraktionen | 12 | Umgesetzt (PR 79) |
| 49 | Gemeinsame Schnittstellenverträge und deutsche Servermeldungen | 12 | Umgesetzt (PR 80) |
| 50 | Entscheidungen umsetzen: Treibstoffpreis, Backups alle sechs Stunden, 50 gleichzeitige Spieler | 12 | Umgesetzt (PR 81) |
| 51 | Betrieb ohne Docker, Port und Weiterleitung | 12 | Umgesetzt (PR 82) |
| 52 | Sternenkarte: Start am eigenen Standort und neue Darstellung | 12 | Umgesetzt (PR 84) |
| 53 | Einstieg und Bedienung: Kommandozentrale, Einführung mit Belohnungen, Menü, Nachschlagewerk (A1 bis A6) | 12 | Umgesetzt (PR 86) |
| 54 | Galaxie und Erkundung: Namen, besondere Himmelskörper, Reiseereignisse, Merkliste (B1 bis B5) | 12 | Umgesetzt (PR 88) |
| 55 | Missionen und Kampf (C1 bis C6) | 12 | Umgesetzt (PR 89) |
| 56 | Schiffe und Ausrüstung (D1 bis D5) | 12 | Umgesetzt (PR 90) |
| 57 | Abbau, Handel und Herstellung (E1 bis E6) | 12 | Umgesetzt (PR 92) |
| 58 | Basen und Forschung (F1 bis F4) | 12 | Umgesetzt (PR 94) |
| 59 | Gemeinschaft und Ruf (G1, G2, G3, G5, G6) | 12 | Umgesetzt (PR 95) |
| 60 | Grafik, Benachrichtigungen und App (H1 bis H5) | 12 | Umgesetzt (PR 96) |
| 61 | Balance-Übersicht und Rückmeldeknopf (I1, I3) | 12 | Umgesetzt (PR 97) |
| 62 | Handelssuche, Übungsduelle, Randsysteme und Neulingsschutz (J1 bis J4) | 12 | Als Nächstes |
| 63 | Spielwerte im Adminbereich einstellen, als Kacheln nach Kategorien (I2) | 12 | Umgesetzt (PR 87) |
| 64 | Offene Registrierung ohne Einladung und ohne Bestätigungsmail (I4) | 12 | Umgesetzt (PR 91) |
| 65 | Mailversand über Postfix auf dem eigenen Server, mit Signatur und Prüfung im Adminbereich | 12 | Umgesetzt (PR 93) |
| 66 | Eilaufträge und Passagiere (K1, K2) | 12 | Geplant |
| 67 | Gebrauchte Schiffe, Konvoi mit Freunden und Verleih (K3, K15, K20) | 12 | Geplant |
| 68 | Offiziere und Versicherung (K4, K11) | 12 | Geplant |
| 69 | Piratenfestungen, Kopfgeld und Schmuggel (K5, K6, K8) | 12 | Geplant |
| 70 | Kriegspreise, Kometen, Sprungtore und Aktionen nach Kalender (K7, K9, K13, K18) | 12 | Geplant |
| 71 | Hintergrundgeschichte und Außeneinsätze (K16, K17) | 12 | Geplant |
| 72 | Urlaubsmodus (K14) | 12 | Geplant |

### Minimaler spielbarer vertikaler Schnitt

- [x] Ein Spieler kann sich selbst oder über eine Einladung registrieren.
- [x] Der Server erstellt oder lädt einen persistenten Spielerzustand.
- [x] Der Spieler sieht eine deterministisch generierte Sternkarte.
- [x] Der Spieler kann ein System auswählen und dorthin reisen.
- [x] Ein Schiff und sein Zustand werden serverseitig verwaltet.
- [x] Der Spieler kann einen einfachen Gegenstand oder eine Ressource erhalten und im Inventar sehen.
- [x] Ein zweiter eingeladener Spieler kann dieselbe Welt betreten und relevante Zustände sehen.
- [x] Wiederverbindung lädt den korrekten persistenten Zustand.
- [x] Tests belegen, dass Clients keine Spielwerte eigenmächtig verändern können.

---

## 25. Zentrale Abhängigkeiten

- Weltgenerierung (7) ist Grundlage für Navigation (8), Erkundung (15), NPC-Verteilung (14) und Teile der Stationswelt (11).
- Persistenz (5) ist Voraussetzung für praktisch alle dauerhaften Spielsysteme.
- Identität und Sitzungen (6) sind Voraussetzung für Multiplayer, soziale Funktionen und Administration.
- Schiffe (9) hängen eng mit Inventar (10), Reisen (8), Wirtschaft (12) und Kampf (13) zusammen.
- Handel (12) benötigt transaktionssichere Persistenz (5), Inventar (10) und Stations-/Marktregeln (11).
- NPCs und Missionen (14) benötigen Weltzustände (7), Reisen (8), Wirtschaft (12) und gegebenenfalls Kampf (13).
- Clientfunktionen (16) müssen auf stabilen Serververträgen und autoritativen Zuständen basieren.
- Kommunikation (17) benötigt Identität (6), Persistenz (5) und Sicherheitsregeln (18).
- Administration (19) setzt Rollen, Auditierung und Sicherheit (6, 18) voraus.
- Skalierung (20) ist keine nachträgliche Einzelmaßnahme: Interest Management und effiziente Datenflüsse müssen von Anfang an berücksichtigt werden.

---

## 26. Audit der Phasen 1–5 (2026-12-30)

> Dieser Abschnitt hält den Stand vor den Arbeitspaketen fest. Aktuell sind die Markierungen der einzelnen Abschnitte und der Bearbeitungsstand in Abschnitt 24.

**Prüfgrundlage:** Default-Branch `main`, vorheriger Audit-Stand `654d7542b5a5ce19f80b7a4ddc018c6762b82716`; die erneute Prüfung und Roadmap-Korrektur erfolgten auf Basis des aktuellen `main`-Quellbaums. Geprüft wurden Roadmap-Abschnitte 2–7, Quellbaum, Paketmanifest/Lockfile, Migrationen, Tests, CI-Workflow und die zugehörigen Architektur-/Betriebsdokumente. Die Phasen-Zuordnung folgt den Phase-Markierungen in `docs/backend-runtime.md`, `docs/persistence.md` und `docs/accounts-and-sessions.md`: Phase 1 = Abschnitt 3; Phase 2 = Abschnitte 2/4; Phase 3 = Abschnitt 5; Phase 4 = Abschnitt 6; Phase 5 = Abschnitt 7.

### Ergebnisübersicht

- **Phase 1 – Engineering-Grundlagen: weitgehend umgesetzt.** Struktur, TypeScript-Konfiguration, Linting/Formatierung, npm-Skripte, Lockfile, Beispielkonfiguration, Dokumentation und CI sind vorhanden. Offen bleibt die belastbare Synchronisierung von Roadmap und Implementation-Dashboard; die Statusdaten werden derzeit nicht nachweislich aus einer gemeinsamen Quelle erzeugt.
- **Phase 2 – Backend-Grundsystem: teilweise umgesetzt.** Serverstart, kontrolliertes Herunterfahren, Konfiguration, Router/Middleware, Fehlerformat, Health/Readiness, Jobrunner, Scheduler, Rate-Limits, Audit-Schnittstelle und Idempotenzgrundlagen sind vorhanden. **Die Framework-Entscheidung ist geklärt:** ADR-0003 und Quellcode verwenden verbindlich `node:http`; der Fastify-Eintrag war eine fehlerhafte historische Roadmap-Notiz und wurde korrigiert. Der beschlossene WebSocket-Transport wurde am 2026-12-30 nachgereicht. Die Scheduler-/Job-Infrastruktur ist prozesslokal und wird nicht für persistente Offline-Simulation verwendet; das ist in `docs/backend-runtime.md` korrekt als Produktionsgrenze dokumentiert.
- **Phase 3 – Persistenz: teilweise umgesetzt.** PostgreSQL/Drizzle, Migrationen, Repositories, optimistische Versionierung, Constraints, transaktionale Materialisierung, persistente Idempotenz und Auditierung sind vorhanden und durch CI-Integrationstests abgedeckt. Die Roadmap überzeichnet den Umfang: Geld-/Inventar-/Handels-/Crafting-Transaktionen existieren noch nicht, weil diese Domänen nicht implementiert sind. Backup-Befehle und Restore-Ablauf sind dokumentiert, ein regelmäßiger bzw. automatisiert nachgewiesener Restore-Test ist im Repository/CI aber nicht belegt.
- **Phase 4 – Konten und Sitzungen: weitgehend umgesetzt.** Invite-only-Registrierung, Einladungen, scrypt, Passwort-Reset, TOTP/Recovery-Codes, Rollen/Berechtigungen, persistente Sitzungen, CSRF, Sperrung/Widerruf und Auditierung sind implementiert; Integrationstests decken zentrale Flows ab. Externe Identitätsanbieter sind nur als Adaptervertrag vorhanden (wie dokumentiert). XSS-Schutz der Browseroberfläche kann noch nicht verifiziert werden, da der Client auf `main` fehlt; dies darf nicht als vollständig umgesetzt gelten.
- **Phase 5 – Prozedurale Galaxie: serverseitige Grundlage weitgehend umgesetzt, Phase nicht vollständig abgeschlossen.** Versionierte deterministische 3D-Sektorgenerierung, Seeds/IDs, vertikale Dichte in Generator v2, PostgreSQL-Materialisierung, Erstentdeckungen und parallele Entdeckungsauflösung sind vorhanden und getestet. Die Entdeckungen sind über eine öffentliche JSON-API lesbar; eine Darstellung „im Spiel“ existiert mangels Browserclient noch nicht. Auch die vollständige Spielwelt-/Sektoransicht und Interaktion sind nicht nachgewiesen.

### Einzelne noch offene bzw. zu korrigierende Punkte

1. **Phase 2 – Architekturentscheidung: erledigt.** `node:http` ist durch ADR-0003 beschlossen und im Code umgesetzt; der falsche Fastify-Verweis wurde in Abschnitt 2 und im Änderungsprotokoll korrigiert. Eine Framework-Migration ist nicht offen.
2. **Phase 2 – Offline-Jobs:** Jobrunner/Scheduler sind In-Process-Bausteine; es gibt keine persistente Job-Queue/Lease-/Recovery-Implementierung und keine laufende Welt-Simulation. Die Infrastruktur daher nicht mit vollständigem Offline-Weltfortschritt gleichsetzen. **Erledigt (Stand 2026-12-31):** Paket 48: Fälligkeiten liegen in der Datenbank, fehlgeschlagene Arbeit wird zurückgestellt und wiederholt, Neustart und mehrere Prozesse sind getestet.
3. **Phase 3 – Domänentransaktionen:** Transaktionssicherheit für Credits, Inventar, Markt, Crafting und Eigentumswechsel erst nach Implementierung der jeweiligen Domänen als umgesetzt markieren und mit Konkurrenz-/Rollback-Tests belegen. **Erledigt (Stand 2026-12-31):** Geld, Inventar, Markt, Herstellung und Eigentumswechsel laufen in Transaktionen mit Konkurrenztests.
4. **Phase 3 – Backup/Restore:** Restore auf isolierter PostgreSQL-Instanz regelmäßig durchführen, Ergebnis/Verfahren dokumentieren und möglichst als reproduzierbaren Betriebscheck automatisieren. **Erledigt (Stand 2026-12-31):** Pakete 33 und 48: Die CI stellt bei jeder Änderung ein Backup wieder her; Backups laufen täglich.
5. **Phase 4 – Browser-XSS:** Nach Einführung des Clients kontextgerechtes Escaping/sichere Textausgabe, keine ungeprüfte HTML-Injektion sowie Browser-/E2E-Tests ergänzen. **Erledigt (Stand 2026-12-31):** Der Client gibt Inhalte nur als Text aus, eine strenge Content-Security-Policy und Browsertests sichern das ab.
6. **Phase 5 – Entdeckungs-UI:** Öffentliche Entdeckungsdaten in Sternkarte/Systemansicht integrieren; UI- und API-Tests ergänzen. Bis dahin nur die serverseitige API als umgesetzt bewerten. **Erledigt (Stand 2026-12-31):** Entdeckungen stehen in Sternkarte und Systemansicht.
7. **Phasenübergreifend – Nachweis:** CI auf `main` war erfolgreich (29.12.2026). Der am 30.12.2026 sichtbare neuere CI-Lauf gehört zum Phase-6-Pull-Request und ist fehlgeschlagen; er ist kein Nachweis für einen Fehler der auf `main` geprüften Phasen 1–5, muss aber vor Merge von Phase 6 behoben werden.
8. **Phase 2 – Echtzeittransport:** Erledigt am 2026-12-30. `src/server/live/hub.ts` enthält den WebSocket-Server, `tests/live.test.ts` die Transporttests.
9. **Phase 1 – Dashboard-Synchronisierung:** `README.md` verlangt, Roadmap und Dashboard-Quelltext in derselben Änderung zu pflegen. Das Dashboard ist jedoch eine eigenständige statische HTML-Datei; die Roadmap-Änderungen wurden nicht automatisch daraus übernommen. Statusdrift ist daher möglich und muss durch gemeinsame Datenquelle oder automatisierte Konsistenzprüfung verhindert werden. **Erledigt (Stand 2026-12-31):** Das Dashboard entsteht seit Paket 23 aus der Roadmap, ein Test prüft den Abgleich.
10. **Roadmap-Formatierung:** Mehrere zuvor ergänzte Absätze enthielten sichtbare Escape-Sequenzen statt echter Zeilenumbrüche. Diese Formatierungsfehler wurden bereinigt; künftige Änderungen müssen Markdown-Formatierung prüfen.
11. **Statusmodell:** Die bisherige Beschreibung versprach drei eindeutig unterscheidbare Checkbox-Zustände, definierte aber für „Offen“ und „Überarbeiten“ jeweils dieselbe ungekreuzte Checkbox. Das Statusmodell muss eindeutig und maschinen-/menschenlesbar formuliert werden; erledigt ist nur `[x]`, offen bleibt `[ ]`, und Überarbeiten wird als explizites Textlabel `**Überarbeiten**` geführt.

**Gesamturteil:** Phase 1 ist weitgehend umgesetzt, aber Dashboard-/Roadmap-Synchronisierung bleibt offen. Phase 2 und 3 sind nur teilweise abgeschlossen. Phase 4 ist für die serverseitigen Account-/Session-Funktionen weitgehend abgeschlossen, mit offenem Client-XSS-Nachweis. Phase 5 ist als serverseitiger Generator-/Discovery-Unterbau weitgehend umgesetzt, aber die spielseitige Sichtbarkeit fehlt. Damit sind die Phasen 1–5 und ihre Ziele **nicht insgesamt vollständig erfüllt**.

---

## 27. Änderungsprotokoll
- **2027-01-01 – Balance-Übersicht und Rückmeldeknopf (Paket 61):** Administratoren sehen unter „Verwaltung“, „Balance“ für 7, 30 oder 90 Tage, womit Spieler Geld verdienen und wofür sie es ausgeben, wie sich die Geldmenge täglich verändert, wie Vermögen verteilt sind und wie weit neue und erfahrene Spieler sind. Dazu kommen Missionen, Kämpfe, Schiffsverluste, gehandelte Waren und heutige Preise. Jeder Abschnitt führt zu den passenden Spielwerten, Spielernamen kommen nicht vor. Auf jeder Seite öffnet ein Knopf ein Formular für Fehler, Ideen, Lob und Hinweise zur Balance. Moderatoren und Administratoren antworten in der Verwaltung, der Spieler wird benachrichtigt und liest die Antwort im selben Formular. Höchstens zehn Rückmeldungen am Tag und die Löschung nach 365 Tagen sind vorläufige Werte und im Adminbereich einstellbar. Die angenommenen Vorschläge K1 bis K20 stehen als Pakete 66 bis 72 in Abschnitt 24.
- **2027-01-01 – Grafik, Benachrichtigungen und App (Paket 60):** Jeder Planet und Mond hat eine eigene leuchtende Kugel, passend zu Art und Besonderheit; Oberflächen zeigen Gebirge, Krater, Küsten, Lavaströme und Wolkenbänder statt einzelner Kacheln. Alle Bilder entstehen im Browser. In der Systemansicht kreisen Planeten und Monde um ihren Stern, abschaltbar in der Ansicht und in den Einstellungen; die Geräteeinstellung für weniger Bewegung gilt von Anfang an. Auf Wunsch meldet das Spiel Ereignisse im Browser oder gesammelt per E-Mail, wählbar nach sieben Arten; am Anfang ist alles aus. Unbestätigte Adressen brauchen vorher einen Code. Meldungen im Browser setzen HTTPS voraus. Das Spiel lässt sich auf Rechner und Smartphone als App installieren. Abstand und Verzögerung der E-Mails (60 und 10 Minuten) sind vorläufige Startwerte und im Adminbereich einstellbar. Behoben: Die Links unter der Systemansicht ließen sich nicht mit der Maus anklicken.
- **2027-01-01 – Gemeinschaft und Ruf (Paket 59):** Freunde einer Fraktion bekommen einen Titel, eine Farbe und ein Muster für ihre Schiffe, Verbündete dürfen an deren Stationen ein eigenes Modul kaufen. Galaxienachrichten melden Kriege, Eroberungen, Überfälle, neue Namen, einzigartige Funde und Erstentdeckungen der letzten sieben Tage. Neun Erfolge mit je drei Stufen und Bestenlisten für sieben Tage oder seit Beginn kommen hinzu, unter allen oder unter Freunden, ohne Vorteile im Spiel. Eine Liste zeigt alle Mitspieler; wer das nicht möchte, meldet sich im Profil ab und fehlt dann auch in Bestenlisten und Nachrichten. Der globale Chat bleibt sieben Tage. Alle Zahlen sind vorläufig und im Adminbereich einstellbar.
- **2027-01-01 – Basen und Forschung (Paket 58):** Basen erscheinen als leuchtende Zeichnung auf der Planetenoberfläche und in der Verwaltung; jedes Modul ist zu sehen, auch während des Baus. Eine Checkliste führt in sieben Schritten zur ersten Basis mit Förderanlage. Besondere Planeten wirken auf Basen: Vulkanwelten fördern mehr, Ringplaneten bieten mehr Lagerplatz, auf Kristallwelten arbeiten Fabriken schneller, auf Lebenswelten kostet der Betrieb weniger. Jede fünfte Stufe einer Technologie ist ein Meilenstein: längere Warteschlangen, größere Serien, mehr Module je Basis, weitere Bauplätze im Orbit, Abbau ohne passendes Modul und Tiefenscans ohne Tiefenscanner. Alle Werte sind im Adminbereich einstellbar. **Vorläufige Annahme (noch zu bestätigen):** Stärke der Wirkungen und Abstand der Meilensteine.
- **2027-01-01 – Mailversand (Paket 65, Vorgabe von K 42):** Einladungen und Links für neue Passwörter verschickt Postfix auf dem eigenen Server über Port 25, ohne fremden Anbieter. Der Installer richtet es ein, bestehende Installationen bekommen es mit dem nächsten Update aus dem Adminbereich. Ein bereits eingerichteter Mailserver bleibt unverändert und wird mitbenutzt, weil das Spiel seine Mails selbst signiert (DKIM). Unter „Verwaltung“, „Serverstatus“ stehen der nötige DNS-Eintrag zum Kopieren mit Prüfung, eine Testnachricht und der Grund für wartende oder abgelehnte Mails. Ohne Mailserver startet das Spiel trotzdem.
- **2027-01-01 – Abbau, Handel und Herstellung (Paket 57):** Vor dem Abbau stehen die Dauer bis zum Ende, die Menge und der ungefähre Erlös. Die ganze Ladung lässt sich auf einmal verkaufen; Gewinn oder Verlust ergibt sich aus dem durchschnittlichen Einkaufspreis. Jede Station zeigt ihren Preisverlauf, das Handelsbuch merkt sich die Preise besuchter Stationen und die eigenen Geschäfte. Kristalle, Schaltkreise und Artefakte brauchen mehr Frachtraum; Gewicht und Rauminhalt aller Waren und Module sind im Adminbereich einstellbar. Schiffe stellen bis zu fünf Aufträge nacheinander her, auf Wunsch samt fehlender Teile, und jeder Auftrag lässt sich abbrechen. Spieler schicken Ware mit Schiffen anderer Spieler; Ware, Lohn und Pfand verwahrt die Station bis zur Lieferung.
- **2027-01-01 – Offene Registrierung (Paket 64, I4, Vorgabe von K 42):** Jeder kann sich mit E-Mail-Adresse, Spielername und Passwort registrieren und sofort spielen, ohne Einladung und ohne Bestätigungsmail. Das ersetzt den bisherigen Zugang nur mit Einladung; Einladungen gelten weiter. Die Zahl neuer Konten innerhalb von 24 Stunden ist im Adminbereich einstellbar (Startwert 100, vorläufig), 0 schließt die Registrierung. Das erste Konto legt weiterhin der Administrator an.
- **2026-12-31 – Schiffe und Ausrüstung (Paket 56):** Die Schiffsklassen unterscheiden sich in Tempo, Tank, Verbrauch, Hülle und Schilden. Bergbauschiff, Frachter und Forschungsschiff kommen hinzu; das Forschungsschiff hat einen Tiefenscanner eingebaut. Größere Schiffe haben einen zweiten Zusatzplatz, die Fregatte auch einen zweiten Waffenplatz. Module derselben Art stehen in einer Vergleichstabelle, Ausrüstungen lassen sich als Set speichern und mit einem Klick einbauen. Eigene Schiffe bekommen kostenlos Farbe und Muster, eingebaute Module sind am Schiff zu sehen. Die Fregatte trägt weniger Fracht als bisher, weil der Frachter diese Aufgabe übernimmt.
- **2026-12-31 – Missionen und Kampf (Paket 55):** Vor gefährlichen Missionen stehen Gegner, Siegchance und ein Tipp zur Ausrüstung. Jägerschwärme, Panzerkorvetten, Störschiffe und Drohnen haben je eine Waffe als Schwäche; die Stärke der Gegner schwankt. Energie gilt im Kampf für Salven und Schildverstärkung, ein Reaktor beschleunigt auch den Abbau. Kämpfe laufen als kurze Animation und lassen sich erneut ansehen. Jede Fraktion erzählt eine Geschichte in vier Missionen, der letzte Teil bringt einen Bauplan. Angebote nennen Reisezeit und Lohn je Stunde, die Reise lässt sich direkt planen.
- **2026-12-31 – Galaxie und Erkundung (Paket 54):** Bewohnte Systeme tragen sprechende Namen aus Eigenname und Sektorname, unbewohnte ein Kürzel; beide folgen eindeutig aus der Lage, der Generator bleibt unverändert. Wer in einem unbewohnten System die erste Basis baut, wählt aus fünf Zufallsvorschlägen einen Namen, den es nur einmal gibt. Pulsare, Riesensterne, Dunkelwolken sowie Ring-, Vulkan-, Kristall- und Lebenswelten haben eigene Wirkungen. 15 neue Reiseereignisse mit Entscheidungen und drei Fortsetzungen kommen hinzu. Stationen nennen die nächsten unentdeckten unbewohnten Systeme, und eine Merkliste hält Systeme mit Notizen fest, auf Wunsch sichtbar für die Crew. Alle neuen Zahlen sind im Adminbereich einstellbar.
- **2026-12-31 – Spielwerte im Adminbereich (Paket 63, I2, Vorgabe von K 42):** Administratoren ändern rund 880 Werte des Spiels unter „Verwaltung“, „Spielwerte“. 15 Kategorien erscheinen als Kacheln, eine Suche findet einzelne Werte. Änderungen gelten sofort und ohne Neustart, bleiben bei Updates erhalten, verlangen eine Begründung und stehen im Protokoll. Jeder Wert hat geprüfte Grenzen und lässt sich auf den Standard zurücksetzen. Ein Test verlangt, dass jeder neue Zahlenwert einstellbar ist oder mit Begründung fest bleibt. Fest bleiben unter anderem der Aufbau der Galaxie, die Taktlängen der Weltsimulation, Anmeldefristen sowie Gewicht und Frachtraumbedarf der Gegenstände (Letzteres hängt mit E4 zusammen).
- **2026-12-31 – Einstieg und Bedienung (Paket 53):** Die Startseite zeigt Schiffe, laufende Vorgänge, neue Ereignisse und den nächsten sinnvollen Schritt. Die Einführung besteht aus fünf Schritten, die der Server selbst erkennt und einmalig belohnt; sie ersetzt die persönliche Aufgabenliste. Das Nachschlagewerk liest seine Zahlen aus den geltenden Regeln.
- **2026-12-31 – Verbesserungen entschieden (Pakete 53 bis 62):** K 42 hat alle vorgelegten Vorschläge beantwortet und weitere angenommen. Angenommenes steht in Abschnitt 28 und wird je Bereich umgesetzt. Damit sind auch der Grafikstil und die Grenzfälle der Offline-Simulation entschieden.
- **2026-12-31 – Ports von Caddy wieder einstellbar:** Der Installer nimmt für HTTP und HTTPS andere Ports als 80 und 443 an, wie schon vor dem Umbau. Der Installationstest nutzt das, weil manche Rechner der CI diese Ports selbst belegen, und prüft zusätzlich, dass ein fremder Webserver seinen Port behält.
- **2026-12-31 – Sternenkarte neu gestaltet (Wunsch von K 42):** Die Karte öffnet am eigenen Schiff statt im Sektor 0 / 0 / 0; unterwegs zeigt sie dessen momentane Position. Statt Punkten auf einem Koordinatensystem erscheinen leuchtende Sterne vor Gasnebeln, deren Farben zur Region gehören. Der eigene Standort ist hervorgehoben, Systemnamen erscheinen, sobald Platz ist. Auf Smartphones ist die Karte größer und steht vor der Sektorsuche. Alle Bilder entstehen im Browser. Der Stil folgt der Entscheidung von K 42 für leuchtende Vektorgrafik ohne Bilddateien.
- **2026-12-31 – Verbesserungsvorschläge aufgenommen (Auftrag von K 42):** Abschnitt 28 führt Vorschläge für alle Spielbereiche mit Kürzel und Stand. Das Dashboard zeigt sie in einem eigenen Bereich. Beauftragt ist bisher I2, alle übrigen warten auf eine Entscheidung.
- **2026-12-31 – Betrieb ohne Docker (Entscheidung von K 42):** Docker entfällt. Begründung: Es war nur abgeleitet und nicht gewünscht. Der Installer richtet Node.js, PostgreSQL 17 und systemd-Dienste direkt auf dem Server ein und schaltet eine frühere Installation in Docker ab. Neue Versionen entstehen neben der laufenden, ein fehlgeschlagener Build unterbricht das Spiel nicht. Hinter Cloudflare oder einem anderen Dienst mit HTTPS gibt es keine Weiterleitungsschleife mehr; ist Port 80 oder 443 belegt, bleibt der vorhandene Webserver unberührt. Am Ende nennt der Installer die richtige Adresse und den Port. Die CI installiert, aktualisiert und stellt das Spiel auf einem frischen Server wieder her.
- **2026-12-31 – Entscheidungen von K 42 umgesetzt:** Auftanken kostet an jeder Station 0,20 Credits je Einheit; Crew-Schiffe zahlt die Crew-Kasse. Reicht das Geld nicht, gibt es so viel wie bezahlbar, mindestens die kostenlose Notreserve. Die Reisevorschau nennt die Kosten unterwegs. Der Server sichert alle sechs Stunden. Der Lasttest spielt mit 50 Spielern in zehn Crews und hält alle Ziele ein. Bestätigt sind 1.000 Credits Startguthaben, eine Crew je Spieler, 30 % Verlustrisiko, die Fristen, die Moderatorenrolle, der Klangstil und alle übrigen Zahlenwerte bis zum Probespielen.
- **2026-12-31 – Schnittstellenverträge und deutsche Servermeldungen:** Server und Client teilen sich die Beschreibung aller lesenden Antworten; weicht eine Seite ab, schlägt die Typprüfung fehl. Der Abgleich deckte unter anderem Schiffe ohne Namen in der Forschungsansicht und zu enge Typen für Monde und Inventare auf. Fehlermeldungen des Servers erscheinen in der gewählten Sprache; ein Test verlangt für jede neue Meldung eine Übersetzung. Nach einem Update weist eine offene Seite auf die neue Version hin. Eigene Prüfungen bleiben statt einer Validierungsbibliothek. Damit sind alle geplanten Pakete umgesetzt; offen sind die Entscheidungen in Abschnitt 23 und die Kalibrierung der vorläufigen Werte.
- **2026-12-31 – Hintergrundaufgaben, Betrieb und Schiffe der Fraktionen:** Scheitert ein fälliger Vorgang unerwartet, stellt der Server ihn zurück und versucht es mit wachsenden Pausen erneut, ohne andere aufzuhalten. Nach zehn Versuchen entscheidet ein Administrator. Tests mit zwei Servern und einem Absturz belegen, dass nichts doppelt geschieht oder verloren geht. Der Installer fragt nach einer Domain und richtet HTTPS mit Zertifikat ein; ein tägliches Backup ist immer dabei. In bewohnten Systemen kommen und gehen Schiffe der Fraktionen. Der technische Rest ist jetzt Paket 49. **Vorläufige Annahme (noch zu bestätigen):** Wiederholungen, höchstens 24 Stunden Datenverlust, 30 Minuten Wiederherstellung, Backups für 14 Tage sowie Anzahl und Arten der Schiffe.
- **2026-12-31 – Schiffsschäden, Crew-Regeln und Benachrichtigungen:** Beschädigte Schiffsteile schwächen auch Schilde und Sensoren, und bei schwerem Schaden an der Hülle verhindert die Lebenserhaltung schnelle Reisen. Umbauten von Schiffen sind nachvollziehbar. Crews legen interne Regeln fest und können Bewerbungen abschalten; ihr Protokoll ist auch gegen Löschen geschützt. Basen lassen sich mit Schutzverträgen und einem Alarm verteidigen, der Schiffe zurückruft. Private Nachrichten zeigen ihre Zustellung. Benachrichtigungen beschränken sich auf Wichtiges und werden nach einer Abwesenheit vollständig nachgeliefert. **Vorläufige Annahme (noch zu bestätigen):** Stärke der Ausfälle, Preis und Wirkung der Schutzverträge, Auswahl der wichtigen Ereignisse und kein Hinweis auf gelesene Nachrichten.
- **2026-12-31 – Märkte in Basen und Bergung:** Ein Handelsmodul öffnet in einer Basis einen Markt, dessen Gebühr der Besitzer festlegt und erhält. Nach einer Niederlage treibt ein Teil der Ladung im Zielsystem. Zuerst dürfen nur Besitzer und Crew sie bergen, danach auch andere mit Rückkaufrecht des Besitzers und Vergütung für den Finder. Jede Fraktion betreibt eine eigene Stationsart mit einem Vorteil. **Vorläufige Annahme (noch zu bestätigen):** Baukosten des Handelsmoduls, Gebühr von 3 % (0 bis 10 % einstellbar), Anteil und Fristen der treibenden Fracht, Rückkaufpreis von 30 %, Bergungsarm als nötiges Modul sowie Arten und Vorteile der Stationen.
- **2026-12-31 – Erkundungsdaten und Inventar:** Sonden scannen nahe Systeme aus der Ferne. Spieler teilen Daten mit Freunden oder veröffentlichen sie; Stationen bezahlen nur eigene Scans. Seltene Anomalien bergen eines von sechs Relikten, die es nur einmal in der Galaxie gibt. Das persönliche Inventar ist an Stationen erweiterbar. Gegenstände lassen sich ziehen, gesammelt auswählen und gemeinsam verschieben. **Vorläufige Annahme (noch zu bestätigen):** Reichweite und Herstellung der Sonden, Häufigkeit, Bedingungen und Belohnung der Relikte sowie Größe und Preis der Erweiterungen.
- **2026-12-31 – Reisen abgerundet:** Schiffe mit beschädigtem Antrieb und im Anflug halten ihren Kurs. Notrufe gehen auch aus dem freien Raum. Flotten kaufen Vorräte an Stationen nach. Nebel und Strömungen verändern das Tempo, und schwere Ausrüstung erhöht den Mehrverbrauch bei hoher Geschwindigkeit. Fremd bebaute Landestellen sind gesperrt; unterwegs belegte Ziele führen in den Orbit und zu einer Meldung. Angehaltene Schiffe zeigen Hülle und Schäden. Paket 44 ist dafür in die Pakete 44 bis 47 aufgeteilt. **Vorläufige Annahme (noch zu bestätigen):** Anteil und Wirkung der Raumgebiete, Aufschlag für Notrufe, Preise der Vorräte und Mehrverbrauch je Modul.
- **2026-12-31 – Monde und Landestellen:** Planeten haben Monde mit eigenen Bahnen, Oberflächen, Vorkommen und Bauplätzen; jeder Mond hat einen eigenen Besitzer. Reisen können an einer Station, im Orbit, an einer Landestelle oder an einem besonderen Ort enden. Innerhalb eines Systems fliegen Schiffe sofort zu einem anderen Ort. Auf Landestellen landen Spieler, erkunden die Umgebung und bauen Basen. **Vorläufige Annahme (noch zu bestätigen):** Anzahl der Monde, halbe Gebühr und halber Ertrag, kostenlose Flüge im System und die Funde.
- **2026-12-31 – Angriffe auf Basen und Verteidigung:** Piraten greifen Basen außerhalb gesicherter Gebiete an und kündigen sich sechs Stunden vorher an. Geschütztürme, angeheuerte Wachen, Schiffe im System und Flotten der Crew wehren sie ab, sonst geht ein Teil der Waren verloren. Crews legen Regeln fest, nach denen Flotten und Wachen ohne weiteres Zutun reagieren; die Kasse zahlt. **Vorläufige Annahme (noch zu bestätigen):** Häufigkeit, Stärke, Preise und Verluste.
- **2026-12-31 – Flotten und Expeditionen der Crew:** Crews stellen aus gemeinsamen Schiffen dauerhafte Flotten zusammen und schicken sie auf Expeditionen oder gegen Piraten. Verfügbare Mitglieder mit passendem Rang nehmen automatisch teil, alle anderen können beitreten. Die Kasse zahlt alle Kosten beim Start, Funde und Kopfgelder gehören der Crew. Zwei neue Rechte regeln Zusammenstellung und Start. **Vorläufige Annahme (noch zu bestätigen):** Kosten, Erfolgsaussichten, Funde und Schäden.
- **2026-12-31 – Handelsrouten der Crew:** Freie Crew-Schiffe mit Navigationscomputer fahren Routen, ohne dass ein Mitglied sie steuert. Einkäufe, Betriebskosten und Bergung zahlt die Crew-Kasse, Erlöse gehen dorthin. Ein eigenes Recht regelt, wer Routen anlegt, anhält und beendet. Sie laufen weiter, wenn dieses Mitglied die Crew verlässt. Flotten und Expeditionen bilden jetzt ein eigenes Paket.
- **2026-12-31 – Gemeinsamer Handel der Crew:** Wer ein Crew-Schiff steuert, handelt mit dessen Fracht für die Crew. Käufe zahlt die Crew-Kasse, Erlöse gehen dorthin, und jeder Handel steht im Kassenbuch und im Aktionsprotokoll. Die Crew kann auch Angebote und Kaufgesuche für andere Spieler einstellen. Zwei neue Rechte regeln, wer handeln und wer Angebote verwalten darf. Fracht aus Crew-Schiffen gelangt nicht mehr ohne Berechtigung in private Hände. Das bisherige Paket 39 ist dafür in drei Pakete aufgeteilt.
- **2026-12-31 – Autonome Schiffsaufträge:** Schiffe mit Navigationscomputer arbeiten eine Liste von Zielen selbst ab: anfliegen, einkaufen, verkaufen und abbauen, auf Wunsch immer wieder und auch, während der Spieler offline ist. Preisgrenzen, automatisches Tanken und selbstständiger Kampf sind einstellbar. Bei Hindernissen versuchen sie es erneut und pausieren dann mit einer Meldung samt Grund. Regeln und Wartezeiten sind vorläufig.
- **2026-12-31 – Betriebskosten, Flottenvorräte und Schiffsverlust:** Reisen kosten je nach Schiffsgröße, Ausrüstung und Dauer Credits; die Vorschau nennt sie als Summe und je Schiff. Private Schiffe zahlt der Spieler, Crew-Schiffe die Kasse. Schiffe verschleißen und werden an Stationen gewartet. Reparatursätze und Treibstoffzellen lassen sich herstellen und innerhalb einer Flotte teilen, auf Wunsch automatisch; eine Bordwerkstatt verdoppelt die Reparatur. In gefährlichen Gebieten kann eine Niederlage das Schiff zerstören. Es lässt sich 14 Tage lang gegen Bezahlung wiederherstellen, bei Crew-Schiffen gemeinsam. Rettungsbake und Sicherungstresor mindern Risiko und Verlust. Alle Werte sind vorläufig. Autonome Aufträge sind jetzt ein eigenes Paket.
- **2026-12-31 – Qualität, Baupläne und eigene Forschung:** Acht Module gibt es auch fein und meisterhaft, dazu zwei besondere Varianten. Bessere Stücke gelingen zufällig oder sicher mit einem Bauplan. Baupläne sind handelbar und stammen von Stationen, gefährlichen Missionen und Anomalien; sehr seltene verkaufen Stationen nur bei gutem Ruf. Spieler erforschen sechs eigene Themen ohne letzte Stufe und wählen einen Schwerpunkt. Werte, Preise und Chancen sind vorläufig.
- **2026-12-31 – Karten mit Symbolen, Drehung und anderen Schiffen:** Sterne, Stationen, Orte und Ereignisse haben eigene Formen. Dichte Marker rücken auseinander, und die Sternkarte lässt sich mit Mausrad oder zwei Fingern vergrößern. Die Systemkarte ist drehbar und verschiebbar; Planeten, Orte und Landestellen sind direkt auf den Karten auswählbar. Schiffe anderer Spieler und Crews sind in Systemen sichtbar, in denen ein eigenes Schiff liegt. Diese Sichtweite ist vorläufig.
- **2026-12-31 – Sicherere Routen, Bordcomputer und Notruf:** Schiffe haben einen neuen Steckplatz für Bordcomputer. Ohne ihn nennt die Reisevorschau das Risiko nur grob. Ein Navigationscomputer berechnet es genau und schlägt sicherere Routen über geschützte Systeme vor, ein Expeditionsrechner zeigt dazu Risiko und Ereignisse je Abschnitt. Volle Frachträume machen Schiffe langsamer. In Systemen ohne Versorgung füllt ein kostenpflichtiger Notruf den Tank. Preise und Wirkungen sind vorläufig.
- **2026-12-31 – Klang, Browsertests und Release:** Das Spiel hat Musik, ortsabhängige Umgebungsgeräusche und Effekte mit getrennten Reglern, alles im Browser erzeugt. Automatische Tests spielen zentrale Abläufe in einem echten Browser, ein Lasttest simuliert viele Spieler gleichzeitig. Dabei fielen zwei Fehler auf und sind behoben: Die Ersteinrichtung des Servers war im Browser blockiert, und Spieler hinter derselben Adresse teilten sich ein zu enges Anfragelimit. Neu sind ein geprüftes Skript zur Wiederherstellung von Backups, Migrationstests mit vorhandenen Daten sowie Unterlagen zu Leistung, Überwachung, Release und Wartung. Der Klangstil ist vorläufig.
- **2026-12-31 – Adminbereich:** Moderatoren und Administratoren haben einen eigenen Bereich mit Spielersuche, Meldungen und Protokoll. Administratoren verwalten dort außerdem Einladungen und Rollen, überwachen die Wirtschaft, korrigieren Guthaben, lösen Ereignisse aus, ändern Stationen und Beziehungen der Fraktionen und sehen Serverstatus, Hintergrundaufgaben und Fehler. Jede Änderung braucht eine Begründung und steht im Protokoll. Moderatoren können keine Moderatoren oder Administratoren mehr sperren. Einladungen und Serverupdate sind von der Kontoseite dorthin umgezogen. Spieler können andere Spieler melden. Umfang der Meldungen und Limits sind vorläufig.
- **2026-12-31 – Kontolöschung und Sicherheitsprüfung:** Spieler beantragen die Löschung mit Name, Passwort und Zwei-Faktor-Code. Nach 14 Tagen verschwinden Konto, Besitz, Nachrichten und Name endgültig; bis dahin lässt sich der Antrag zurücknehmen. Geldbuch und Audit-Protokoll behalten nur die zufällige Kennung. Nach einem eingespielten Backup wird die Löschung wiederholt. Das letzte Administratorkonto bleibt geschützt. Dazu kommen ein Bedrohungsmodell, eine strenge Content-Security-Policy, Logs ohne persönliche Inhalte, ein Schlüsselwechsel für die Zwei-Faktor-Anmeldung und automatische Fristen für Zugangsdaten und Benachrichtigungen. Benachrichtigungen gelten als gelesen, sobald die Liste angezeigt wird, der Knopf dafür entfällt. Der Adminbereich ist jetzt ein eigenes Paket. Fristen und die Nachfolge ohne Stellvertretung sind vorläufig.
- **2026-12-31 – Forschung, Personal und Projekte für Crews:** Crews erforschen in eigenen Laboren sechs Technologien ohne letzte Stufe. Die Ergebnisse nützen allen Mitgliedern, auch bei persönlichen Vorhaben. NPC-Angestellte beschleunigen Fabriken, Forschung und Projekte oder verbilligen Reparaturen; ihr Gehalt zahlt die Kasse stündlich, ohne Geld ruhen sie. Für Projekte liefern Mitglieder Material gegen Bezahlung aus der Kasse, danach entstehen Einrichtungen mit dauerhaftem Nutzen. Eine Übersicht zeigt Vermögen und laufende Kosten, dazu kommen Wirtschaftsbericht und Warnungen bei Engpässen und hohen Ausgaben. Die Auflösung erstattet nicht verbrauchte Anteile. Kosten, Dauer und Wirkungen sind vorläufig; persönliche Forschung, Baupläne, Expeditionen, Handel und Verteidigung der Crew bleiben offen.
- **2026-12-31 – Fraktionsentwicklung, Ereignisse und weitere Missionen:** Beziehungen zwischen Fraktionen verändern sich stündlich, auch ohne Spieler. Rivalen führen Kriege und erobern Gebiete, NPC-Flotten kämpfen, jagen Piraten und werden repariert. Kriege, Piratenüberfälle, Hilfsaktionen in Krisen und Anomalien erscheinen in der Ereignisübersicht und auf der Sternkarte. Alle Spieler können sie beeinflussen und teilen sich einen Bonus nach Beitrag. Neu sind Jagd- und Eskortmissionen mit sicherem Kampf, Zusatzaufträge bei Ereignissen und ein Auftragsnetzwerk zum Annehmen aus der Ferne. Reparaturpreise richten sich nach dem Ruf. Alle Werte sind vorläufig.
- **2026-12-31 – Regionale Preise und NPC-Wirtschaft:** Jeder Sektor hat eigene Vorräte, Produktion, Verbrauch und Konjunktur. Preise folgen der Knappheit und verändern sich mit jedem Geschäft. Stationen verkaufen jetzt auch Rohstoffe und Bauteile. NPC-Händler gleichen Preisunterschiede zwischen Nachbarregionen aus, Krisen verstärken sich gegenseitig, und die Wirtschaft läuft auch ohne Spieler weiter. Für eigene Angebote gibt es Preisvorschläge. Alle Werte sind vorläufig.
- **2026-12-30 – Direkthandel, Shops und Lager an Stationen:** Spieler eröffnen Lager an Stationen und verwalten damit ihre Shops von überall. Preise lassen sich ändern, entfernte Märkte einzeln ansehen. Zwei Spieler im selben System tauschen Ware und Geld direkt. Stationen behalten eine Gebühr nach Ruf, und Verkäufe, Lieferungen und Tauschvorschläge erscheinen als Benachrichtigung. Gebühren, Lagergrößen und Preise sind vorläufig.
- **2026-12-30 – Reiseereignisse, Militär und weitere Begegnungen:** Unterwegs helfen Händler und Patrouillen, treibt Fracht vorbei und warten Trümmerfelder, Wracks oder Anomalien auf eine Entscheidung. Tiefenscanner erfassen Systeme im Vorbeiflug. Sicherheitskräfte greifen in Kämpfe ein und verfolgen Piraten nach Angriffen, starke Schiffe schrecken sie ab, und in gefährlichen Gebieten greifen Drohnen an. Das Reiseprotokoll zeigt alle Ereignisse. Häufigkeiten und Wirkungen sind vorläufig.
- **2026-12-30 – Flottenreisen und Routen mit Zwischenzielen:** Schiffe und Flotten fliegen Routen mit bis zu 20 Zielen, auf Wunsch mit Auftanken unterwegs; für zu weite Ziele schlägt die Vorschau Tankstopps vor. Flotten reisen gemeinsam im Tempo des langsamsten Schiffs, teilen Treibstoff und speichern Reiseregeln. Ein Angriff hält alle an, nach einem Ausfall wartet die Flotte auf einen Befehl. Schiffe und Flotten sind auf der Karte auswählbar. Die technische Höchstzahl der Ziele ist vorläufig; gemeinsame Vorräte, Reparaturhilfe und Crew-Flotten bleiben offen.
- **2026-12-30 – Gemeinsame Schiffe für Crews:** Crews kaufen, reparieren und verkaufen Schiffe über die Kasse. Berechtigte Mitglieder übernehmen freie Schiffe und steuern sie wie eigene. Endet Mitgliedschaft oder Recht, kehrt das Schiff samt Fracht zurück, laufende Reisen gehen weiter. Bei der Auflösung wird es verkauft. Höchstzahl und der Umgang mit Fracht sind vorläufig; gemeinsame Flotten und der vollständige Verlust von Schiffen bleiben offen.
- **2026-12-30 – Bearbeitungsstand abgeglichen:** Alle offenen Punkte wurden mit dem Code verglichen und als umgesetzt oder teilweise umgesetzt markiert. Abschnitt 24 führt jetzt die Arbeitspakete mit ihrem Stand. Das Implementation-Dashboard wird vollständig aus der Roadmap erzeugt und zeigt keine nur im Browser gespeicherten Häkchen mehr.
- **2026-12-30 – Planung für Crews:** Crews haben einen gemeinsamen Kalender mit Zu- und Absagen und Erinnerungen; Bauten und Herstellung erscheinen dort automatisch. Aufgaben für andere gelten erst nach deren Zustimmung. Abstimmungen kennen wählbare Wahlberechtigte und drei Mehrheitsregeln, ihr Ergebnis ist eine Empfehlung. Die Leitung kann Rechte auf Zeit verleihen, ausgenommen Auszahlungen. Fristen und Obergrenzen sind vorläufig.
- **2026-12-30 – Herstellung in Basen:** Ein neues Fabrikmodul stellt Waren aus dem Lager der Basis her, auch ohne Schiff vor Ort. Betriebskosten richten sich nach der Dauer. Bei Crew-Basen zahlt die Kasse, und das Recht für den Betrieb entscheidet. Module lassen sich abreißen, ihr Material ist verloren. Kosten und Zeiten sind vorläufig; Automatisierung und Produktionsketten bleiben offen.
- **2026-12-30 – Basen für Crews:** Berechtigte Mitglieder beanspruchen Planeten für die Crew, bauen Basen und steuern den Betrieb. Gebühr, Bau und laufende Kosten trägt die Crew-Kasse. Die Lager der Basen sind zusätzliche, standortgebundene Crew-Lager. Bei der Auflösung werden Planeten, Basen und Bestände verkauft und die Planeten wieder frei. Der Verkaufswert ist vorläufig. Abriss von Modulen und gemeinsame Schiffe bleiben offen.
- **2026-12-30 – Planeten und Basen:** Spieler beanspruchen freie Planeten mit einer hergestellten Besitzbake und einer Gebühr. Bis zum Abschluss ist der Planet nur reserviert, danach gehört er dauerhaft genau einem Besitzer. Auf Bauplätzen am Boden und im Orbit entstehen Basen mit Lager- und Fördermodulen, die auch offline arbeiten. Betriebskosten fallen nur bei Förderung an; ohne Geld ruht die Anlage, ohne dass Besitz verloren geht. Alle Werte sind vorläufig. Monde, Crew-Basen, Herstellung, Handel und Verteidigung bleiben offen.
- **2026-12-30 – Sofortige Aktualisierung:** Eine WebSocket-Verbindung meldet Änderungen an Ereignissen, Chat, privaten Nachrichten, Freundschaften und Crews. Sie überträgt nur Hinweise, die Daten holt der Client weiter über REST. Sitzung, Herkunft und Grenzen werden geprüft, nach Abbrüchen verbindet sich der Client neu, und ohne Verbindung fragt er wie bisher regelmäßig nach. Ein sichtbarer Zustellstatus bleibt offen.
- **2026-12-30 – Crew-Lager:** Jede Crew hat ein kleines, von überall erreichbares Lager. Den Bestand sehen alle, ein- und auslagern dürfen nur Berechtigte, und Eingelagertes gehört der Crew. Die Crew-Kasse bezahlt Erweiterungen bis zu einer Obergrenze. Bei der Auflösung wird der Bestand unter Marktpreis verkauft und der Erlös verteilt. Größe, Kosten und Preisabschlag sind vorläufig; standortgebundene Lager folgen mit Basen und Stationen.
- **2026-12-30 – Crews:** Spieler gründen kostenlos Crews, laden ein oder bewerben sich. Frei benennbare Ränge und Rollen bündeln Einzelrechte, die Kasse kennt persönliche Tageslimits, und jede Crew hat einen Chat, ein Protokoll und Mitteilungen. Ausschlüsse nennen einen Grund und erlauben einen Einspruch. Bei der Auflösung wird die Kasse nach Ranganteilen verteilt. Vorläufig gehört jeder Spieler höchstens einer Crew an. Lager, Schiffe, Kalender, Aufgaben und Abstimmungen bleiben offen.
- **2026-12-30 – Chat, private Nachrichten und Freunde:** Spieler schreiben im globalen Chat und privat, schließen Freundschaften mit beidseitiger Zustimmung, blockieren andere und wählen einen Avatar. Der Online-Status lässt sich verbergen. Nachrichten verfallen automatisch, Administratoren entfernen nur Nachrichten aus dem globalen Chat. Fristen und Grenzen sind vorläufig; WebSocket-Übermittlung und Crews bleiben offen.
- **2026-12-30 – Erkundung vor Ort:** Systeme werden von einem Schiff vor Ort gescannt. Ein Tiefenscanner zeigt zusätzlich Anomalien und Rohstoffvorkommen. Gefundene Orte bringen jedem Spieler einmalig Gegenstände oder Ruf, Stationen kaufen die Daten, und ein Logbuch sammelt die eigenen Scans. Unbewohnte Systeme zeigen bis zur ersten Entdeckung nur Grobdaten. Entdeckungen aus der Ferne entfallen. Alle Werte sind vorläufig; Sonden, Teilen von Daten und einzigartige Entdeckungen bleiben offen.
- **2026-12-30 – Kampf und Piraten:** Piraten halten reisende Schiffe je nach Gefahr am Ziel, Strecke und Fracht an. Der Spieler entscheidet rundenweise über Angriff, Zielwahl, Schilde, Rückzug oder Frachtabgabe oder überlässt den Kampf dem Schiff. Hinzu kommen drei Waffen, Schäden, Reparaturen und die Bergung besiegter Schiffe. Alle Werte sind vorläufig; vollständiger Schiffsverlust, Frachtbergung und NPC-Militär bleiben offen.
- **2026-12-30 – Fraktionen und Ruf:** Vier Fraktionen teilen sich die bewohnten Systeme. Missionen und Verkäufe verändern den persönlichen Ruf, der Stationspreise, Missionslohn und einen Zusatzauftrag bestimmt. Eine Übersicht zeigt Ruf, Beziehungen und Systeme. Namen und Werte sind vorläufig; Fraktionsentwicklung und Kriege bleiben offen.
- **2026-12-30 – Missionen von NPC-Stationen:** Stationen vergeben wechselnde Liefer-, Transport- und Erkundungsaufträge. Annahme, Fortschritt, Abschluss und Abbruch prüft der Server, Belohnungen werden genau einmal ausgezahlt. Alle Werte sind vorläufig. Ruf, Fraktions- und Kampfmissionen bleiben offen. Außerdem behoben: Gleichzeitige erste Marktaufrufe auf einem neuen Server und Lagerzugriffe während eines Schiffsverkaufs konnten mit einem Fehler enden.
- **2026-12-30 – Herstellung mit festen Rezepten:** Spieler stellen Bauteile und Module aus Rohstoffen her, an Stationen mit Werkstatt oder langsamer mit einer Bordwerkstatt. Aufträge laufen in Echtzeit und auch offline weiter. Rezepte und Zeiten sind vorläufig; Qualitätsstufen, Baupläne und Forschung bleiben offen.
- **2026-12-30 – Kaufgesuche und Schiffsverkauf:** Spieler stellen Kaufgesuche mit reserviertem Geld ein, andere liefern gegen sofortige Zahlung, und die Ware wartet an der Station. Schiffe lassen sich mit ihren Modulen an Handelsstationen verkaufen; das letzte Schiff bleibt erhalten. Der Wiederverkaufswert ist vorläufig.
- **2026-12-30 – Kurs ändern und Benachrichtigungen:** Fliegende Schiffe können umkehren, ein neues Ziel oder eine andere Geschwindigkeit wählen; berechnet wird nur die zurückgelegte Strecke. Ankünfte und automatisch beendeter Abbau erscheinen auch nach Abwesenheit im persönlichen Benachrichtigungszentrum. Zwischenziele, Anhalten und Reiseereignisse bleiben offen.
- **2026-12-30 – Schiffe und Module kaufen:** Spieler kaufen an Handelsstationen Schiffe und Module. Module liegen im Frachtraum und lassen sich ein-, um- und ausbauen; Fracht-, Schild- und Energiewerte folgen zentral daraus. Preise sind vorläufig. Schiffsverkauf, Waffenmodule und Betriebskosten bleiben offen.
- **2026-12-30 – Handel an Stationen spielbar:** Spieler erhalten einmalig ein vorläufiges Startguthaben, verkaufen Rohstoffe an NPC-Stationen und handeln über eigene Angebote mit anderen Spielern. Voraussetzung ist ein Schiff vor Ort. Startguthaben und Ankaufspreise sind Annahmen und bleiben in Abschnitt 23 offen.
- **2026-12-30 – Rohstoffabbau:** Sechs Rohstoffe kommen regional verteilt auf Planeten vor. Schiffe mit Bergbaulaser oder Gassammler bauen sie automatisch in den Frachtraum ab, auch offline. Vorkommen erschöpfen und regenerieren sich. Alle Werte sind vorläufig, die beiden Module bis zur Anbindung der Wirtschaft kostenlos.
- **2026-12-30 – Reisen zwischen Sternsystemen:** Schiffe haben einen gespeicherten Standort und reisen mit Vorschau, wählbarer Geschwindigkeit, Treibstoffabzug und Offline-Fortschritt. Sternkarte, Schiffsliste und Reiseprotokoll zeigen den Stand; Fracht wechselt nur noch zwischen Schiffen im selben System. Balancingwerte sind vorläufig. Abbruch, Zwischenziele, Gefahren, Ereignisse und Flottenreisen bleiben offen.
- **2026-12-30 – Inventar spielbar angebunden:** Persönliches Inventar und Schiffslager sind über die API und die Inventaransicht nutzbar (Anzeigen, Filtern, Verschieben, Teilen). Vorläufige Kapazitäten stehen zentral in `src/server/inventory/storage.ts`. Gegenstandsquellen, weitere Lagerarten, Drag-and-drop und Standortprüfung bleiben offen.
- **2026-12-30 – Stationsmärkte (Verkaufsangebote):** Stationsgebundene Shops, Waren-Escrow, atomare Käufe mit doppelter Geldbuchung, Inventarzustellung, Stornierung und Konkurrenzschutz ergänzt. Buy Offers, Gebühren, Marktoberflächen und dynamische Preisbildung bleiben offen.
- **2026-12-30 – Ressourcenkatalog korrigiert:** Migration 0007 war nicht im Migrationsjournal registriert und wurde übersprungen; JSON-Attribute von Gegenständen, Stapeln und Extraktionsprofilen wurden doppelt kodiert gespeichert. Beides ist behoben. Ein Test prüft nun, dass jede SQL-Migration im Journal steht.
- **2026-12-30 – Ressourcen-Katalogfundament:** Versionierte Ressourcendefinitionen mit stabilen IDs, Verknüpfung zu Gegenstandsdefinitionen, regionalen Tags, geeigneten Himmelskörpertypen und Extraktionsprofilen ergänzt. Konkrete Ressourcenverteilungen, Abbauprozesse, Erschöpfung und Regeneration bleiben offen.
- **2026-12-30 – Wirtschaftliches Kontenfundament:** Währungstypen, Besitzerkonten, ganzzahlige Minor Units, ausgeglichene unveränderliche Ledger-Buchungen, idempotente Transfers, Konkurrenzschutz und versionierte rationale Wechselkurse ergänzt. Umrechnung, Finanzierung, Preise und Handel bleiben offen.
- **2026-12-30 – Stationskern:** Stations-/Außenpostentypen, Stationsdienste und prozedurale grafische Landezonen sind implementiert und getestet. Stationspersistenz, Betreiberverwaltung und Lese-API sind als erster Backend-Schritt ergänzt; Bau, Besitz, lokale Interaktion und Wirtschaft bleiben offen.
- **2026-12-30 – Stations-Backend begonnen:** Persistente Stationsinstanzen, Betreiber-/Statusmodell, Dienstkatalog und öffentliche Lese-API als erster Umsetzungsschritt von Abschnitt 11 ergänzt. Landezonen, Bau-/Eigentumsregeln und Stationswirtschaft bleiben offen.
- **2026-12-29 – Inventartransaktionen und Stapelverwaltung konkretisiert:** Mehrfachverschiebungen unterstützen die Auswahl einzelner Gegenstände sowie ganzer Kategorien oder Stapel. Stapel lassen sich per Mengenfeld oder Schieberegler aufteilen. Gleichartige Gegenstände werden standardmäßig zusammengeführt, können aber getrennt abgelegt werden. Bei unzureichender Zielkapazität entscheidet der Spieler vor der Übertragung über den Überschuss.

- **2026-12-29 – Gegenstandsdetails und Inventaraktionen konkretisiert:** Gegenstandsdetails und mögliche Aktionen werden über das jeweilige Kontextmenü aufgerufen. Die Detailansicht enthält alle verfügbaren Angaben einschließlich Handelswert, Anforderungen und besonderer Eigenschaften. Nicht verfügbare Aktionen bleiben sichtbar und erläutern den Grund ihrer Nichtverfügbarkeit.

- **2026-12-29 – Inventar- und Lageroberflächen konkretisiert:** Persönliche Inventare kombinieren Liste und Raster abhängig von Ansicht und Bildschirmgröße. Gegenstände lassen sich per Direktauswahl oder Drag-and-drop zwischen Schiff, persönlichem Inventar und Lagern verschieben. Lager werden automatisch sortiert und bieten individuelle Sortier- und Filtermöglichkeiten; belegter und freier Lagerplatz werden angezeigt.

- **2026-12-29 – Modulumbauten und Einbauorte konkretisiert:** Bestätigte Konfigurationsänderungen werden sofort wirksam. Umbauten sind mit geeigneter Ausstattung auch an Bord möglich; ausgebaute Module werden automatisch im Schiffs- oder Stationslager abgelegt. Einfache Änderungen können unter geeigneten Bedingungen auch während einer Reise erfolgen.

- **2026-12-29 – Moduldetails und Ausrüstungsänderungen festgelegt:** Moduldetails öffnen sich über die Modulliste. Vor dem Einbau werden Leistungsdaten, Verbrauch, Kosten und Kompatibilität angezeigt. Modulaustausch wird mit einem Vorher-nachher-Wertevergleich dargestellt und muss nach Anzeige von Kosten und Auswirkungen separat bestätigt werden.

- **2026-12-29 – Phase 4 umgesetzt:** Invite-only-Konten, Einladungsverwaltung, scrypt-Passwörter, Passwort-Reset, TOTP-2FA, Rollen und Berechtigungen, persistente CSRF-geschützte Sitzungen, Wiederverbindung, Kontosperren und Auditierung implementiert. Mehrfachsitzungen sind erlaubt und einzeln widerrufbar; Sitzungen laufen nach 30 Tagen absolut oder sieben Tagen Inaktivität ab. Externe Identitätsanbieter besitzen einen Adaptervertrag, konkrete Provider sind noch nicht festgelegt.

- **2026-12-29 – Crew-Kommunikation und interne Organisation festgelegt:** Offizielle Ankündigungen, das Anheften wichtiger Nachrichten und Änderungen organisatorischer Einstellungen sind entsprechend berechtigten Mitgliedern vorbehalten. Wichtige organisatorische Entscheidungen werden automatisch für alle sichtbar protokolliert. Interne Aufgaben und Erinnerungen können für sich selbst sowie für andere Mitglieder mit deren Zustimmung erstellt werden. Die Berechtigung zum Anheften von Chat-Nachrichten wurde von der Crew-Leitung auf entsprechend berechtigte Mitglieder erweitert.

- **2026-12-29 – Crew-Handel und Handelsnetzwerke festgelegt:** Warenkäufe/-verkäufe, Handelsrouten, automatische Handelsaufträge sowie die Verwaltung gemeinsamer Bestände und Angebote sind Mitgliedern mit entsprechender Berechtigung vorbehalten. Handelsinvestitionen und laufende Ausgaben werden vollständig aus der Crew-Kasse bezahlt. Beim Austritt oder Ausschluss eines Verantwortlichen laufen Routen und Aufträge unverändert weiter und gehen in die Verantwortung der Crew über.

- **2026-12-29 – Crew-Aufträge und gemeinsame Projekte festgelegt:** Projektstart sowie Aufgabenverteilung und -änderungen sind entsprechend berechtigten Mitgliedern vorbehalten. Projektkosten werden vollständig aus der Crew-Kasse bezahlt, der Fortschritt ist für alle Mitglieder sichtbar. Beim Austritt oder Ausschluss eines Projektverantwortlichen läuft das Projekt unverändert weiter; die Verantwortung fällt an die Crew zurück.

- **2026-12-29 – Crew-Personal und NPC-Verwaltung festgelegt:** Einstellung, Entlassung und Zuweisung von gemeinsamem NPC-Personal sind Mitgliedern mit entsprechender individueller Berechtigung vorbehalten. Gehälter und laufende Personalkosten werden automatisch vollständig aus der Crew-Kasse bezahlt. Gemeinsames Personal bleibt beim Austritt oder Ausschluss eines Mitglieds unverändert bei der Crew.

- **2026-12-29 – Crew-Forschung und Technologieverwaltung festgelegt:** Gemeinsame Forschungsprojekte dürfen von individuell berechtigten Mitgliedern gestartet werden. Forschungsbudgets und -ressourcen können Berechtigte innerhalb ihrer individuellen Limits einsetzen. Forschungsergebnisse gehören ausschließlich der Crew und stehen zugleich allen Crew-Mitgliedern persönlich zur Verfügung. Gemeinsame Forschungsanlagen und Labore werden durch entsprechend berechtigte Mitglieder verwaltet und verändert. Laufende gemeinsame Forschungsprojekte werden durch Austritt oder Ausschluss eines Mitglieds nicht verändert und laufen unverändert weiter.

- **2026-12-29 – Crew-Basen und -Stationen präzisiert:** Bau, Erweiterung, Umbau/Entfernung von Modulen sowie Produktions- und Betriebsverwaltung setzen individuelle Berechtigungen voraus. Laufende Betriebskosten werden automatisch vollständig aus der Crew-Kasse bezahlt. Gemeinsame Basen und Stationen bleiben bei Austritt oder Ausschluss eines Mitglieds unverändert im Crew-Eigentum.

- **2026-12-29 – Crew-Schiffe und Flottenverwaltung festgelegt:** Steuerung/Nutzung sowie Kauf/Verkauf von Crew-Schiffen und Flottenverwaltung setzen jeweils individuelle Berechtigungen voraus. Crew-Schiffe bleiben gemeinschaftlich verfügbar und werden nicht dauerhaft einzelnen Mitgliedern zugewiesen. Beim Austritt oder Ausschluss wird ein gerade gesteuertes Crew-Schiff sofort automatisch an die Crew zurückgegeben.

- **2026-12-29 – Crew-Austritt und Ausschluss präzisiert:** Freiwilliger Austritt ist jederzeit ohne Einschränkungen möglich; übernommene Crew-Aufgaben und -Aufträge werden sofort abgebrochen. Persönliche Vermögenswerte an Crew-Standorten werden automatisch an einen sicheren persönlichen Lagerort übertragen. Ausschlüsse werden unmittelbar durch eine berechtigte Person wirksam; ein Wiedereintritt ist jederzeit über eine neue Einladung möglich.

- **2026-12-29 – Crew-Aktivität und Inaktivität festgelegt:** Crew-Mitgliedschaften bleiben unabhängig von Inaktivität bestehen; die letzte Aktivität ist für alle Crew-Mitglieder sichtbar. Berechtigungen bleiben unverändert, auch bei inaktiven Funktionsträgern. Inaktivität löst keine zusätzlichen Maßnahmen gegen die Crew-Leitung aus und hat keinerlei Auswirkungen auf Eigentum oder Vermögensanteile.

- **2026-12-29 – Crew-Auflösung und Vermögensverteilung festgelegt:** Ausschließlich die Crew-Leitung beschließt die Auflösung. Kassenvermögen wird nach Rang oder individuellen Anteilen verteilt; gemeinsame Vermögenswerte und Lagerbestände werden verkauft und die Erlöse verteilt. Laufende Projekte/Aufträge werden abgebrochen, offene Verpflichtungen abgewickelt; persönliches Eigentum bleibt unberührt.
- **2026-12-29 – Crew-Lager präzisiert:** Jede Crew erhält ein kleines, von überall erreichbares gemeinsames Lager mit begrenzter, erweiterbarer Kapazität. Weitere getrennte Lager können standortgebunden in eigenen Basen oder Stationen errichtet werden.
- **2026-12-29 – Crew-Lager und gemeinsame Ressourcen festgelegt:** Lagerzugriff nur mit individueller Berechtigung; Entnahmen innerhalb der Rechte frei. Lagerrechte werden getrennt für Lagerplätze, Kapazität und Warenverwaltung vergeben. Ein gemeinsames Crew-Lagersystem kann mehrere Lager an unterschiedlichen Standorten umfassen. Alle Mitglieder sehen Bestände, Lagerbewegungen nur Berechtigte.
- **2026-12-29 – Crew-Kasse und gemeinsames Vermögen festgelegt:** Alle Crew-Mitglieder dürfen einzahlen; Auszahlungen richten sich nach individuellen Berechtigungen und Limits. Der Kontostand ist für alle sichtbar, Transaktionsdetails nur für Berechtigte. Keine zusätzliche Freigabe oder Abstimmung für größere Ausgaben. Mit Crew-Mitteln erworbene Vermögenswerte gehören grundsätzlich der Crew.
- **2026-12-29 – Crew-Größe, Rangstruktur und Berechtigungen festgelegt:** Crews haben kein festes Mitgliederlimit; Ränge sind frei benennbar und frei sortierbar; Funktionsberechtigungen werden einzeln konfiguriert; zusätzliche Rollen sind mit Rangrechten kombinierbar; Änderungen werden sofort wirksam.
- **2026-12-29 – Stationsmärkte und Handelsangebote festgelegt:** Spieler rufen Angebote direkt an einzelnen Stationsmärkten ab, ohne zentrale galaktische Handelssuche. Angebote zeigen Preis, verfügbare Menge, Standort und Entfernung. Spieler bestimmen Preis und Menge selbst; jedes Angebot bezieht sich auf eine einzelne Warenart mit frei wählbarer Menge. Es gibt keine besonderen Warnungen oder zusätzlichen Schutzmechanismen gegen unvorteilhafte Angebote; die Verantwortung liegt bei den Spielern.
- **2026-12-29 – Spielwelt, Zeit und Ereignisse festgelegt:** Zentrale Ereignisübersicht und Markierungen betroffener Orte auf der Sternenkarte; keine gesonderte Teilnahmefunktion, Ereignisse wirken automatisch auf die Welt; offene Ereignisentwicklungen ohne festgelegten Endzeitpunkt; Einfluss durch individuelle Spieleraktionen und gemeinsame Fortschrittsziele; keine besondere Ereignis- oder Weltchronik.
- **2026-12-29 – Spielstart und Einführung festgelegt:** Überspringbare Einführung für alle zentralen Spielbereiche; jederzeit aufrufbares Nachschlagewerk; persönliche Aufgabenliste mit empfohlenen nächsten Schritten; Tutorial-Fortschritt bleibt optional und beeinflusst keine Spielinhalte.

- **2026-12-29 – Barrierefreiheit und Zugänglichkeit festgelegt:** Einstellbare Schriftgröße; keine zusätzlichen Farbprofile, besonderen Anpassungen für Farbsehschwächen, Optionen zur Reduzierung/Individualisierung visueller Effekte, visuellen Ersatzhinweise für Audioinformationen oder erweiterten Anpassungen der Bedienelemente.

- **2026-12-29 – Audio und Klanggestaltung festgelegt:** Dezente atmosphärische Sci-Fi-Hintergrundmusik; cinematischer Klangcharakter mit großen Klangflächen; ortsabhängige Umgebungsgeräusche für Stationen, Schiffe und Planeten; umfangreiche Soundeffekte für relevante Spielaktionen; getrennte Lautstärkeregler für Musik, Effekte und Umgebungsgeräusche.

- **2026-12-29 – Grafikstil und visuelle Gestaltung festgelegt:** Detaillierter Science-Fiction-Stil; Karten mit realistischer räumlicher Darstellung und stilisierten Spielelementen; detaillierte 2D-Draufsicht für Schiffe und Stationen; stilisierte Landschaften mit erkennbaren Orten; zurückhaltende realistische Farben und situationsabhängige Beleuchtung.

- **2026-12-29 – Spieloberfläche und Bedienkomfort festgelegt:** Zentrales Dashboard mit Übersicht und Schnellzugriffen; umfassende Ereignisbenachrichtigungen für Reisen, Produktion, Handel, Crew und Events; kompakte Übersichten mit aufklappbaren Details; maus-/touchorientierte Bedienung ohne eigenes umfangreiches Tastenkürzelsystem; zusätzlich speziell optimierte mobile Oberfläche.

- **2026-12-29 – Kontosicherheit und Datenschutz festgelegt:** Anmeldung per E-Mail-Adresse und Passwort sowie optional über externe Anbieter; optionale Zwei-Faktor-Authentifizierung per Authenticator-App; Passwort-Zurücksetzung per E-Mail-Link; Account-Löschung nach Wartefrist (Dauer noch offen); Speicherung nur notwendiger Kontodaten, keine öffentliche Anzeige persönlicher Kontodaten.

- **2026-12-29 – Offene Punkte aus Runde 24 geschlossen:** Kein System-Chat; keine zusätzlichen automatischen Inhaltsfilter, Meldesysteme oder abgestuften Chat-Sanktionen; keine separaten Spieler-Moderatorenrollen. Die administrative Verwaltung des globalen Chats durch Administratoren bleibt bestehen. Nachrichten werden nicht dauerhaft gespeichert.

- **2026-12-29 – Globaler Chat und Chat-Aufbewahrung festgelegt:** Ein gemeinsamer globaler Chat für alle Spieler ohne getrennte Sprach- oder Themenräume; Chat-Nachrichten werden nicht dauerhaft gespeichert und nach kurzer Zeit entfernt, die genaue Dauer bleibt offen.

- **2026-12-29 – Spielerinteraktionen und Kontakte festgelegt:** Freundschaften nur nach gegenseitiger Bestätigung; private Nachrichten an alle Spieler möglich; Blockieren unterbindet private Nachrichten; Spielersuche über exakten Spielernamen; direkte Kontaktoptionen bei Spielern im selben Sternensystem.

- **2026-12-29 – Spielerprofile und Identität präzisiert:** Spielerprofile sind für alle Spieler zugänglich. Spielernamen können jederzeit beliebig oft geändert werden; Profilbilder stammen ausschließlich aus einer vorgegebenen Avatar-Auswahl. Öffentliche Profile zeigen nur Spielername und Avatar; persönliche Beschreibungen, Statistiken und weitere Angaben sind ausgeschlossen. Spieler können ihren Online-Status jederzeit verbergen oder wieder sichtbar machen.

- **2026-12-29 – Crew-Kommunikation und Benachrichtigungen festgelegt:** Ein gemeinsamer Crew-Textchat ohne zusätzliche Kanäle; Ingame-Benachrichtigungen und persönliches Benachrichtigungszentrum; Anpinnen wichtiger Chatnachrichten durch die Crew-Leitung; keine separate Crew-Aktivitätsübersicht; frei wählbarer Mitgliederstatus mit kurzer Statusnachricht.

- **2026-12-29 – Crew-Struktur und interne Organisation festgelegt:** Kein festes Mitgliederlimit; keine Untergruppen; frei benennbare Ränge mit frei definierbarer Reihenfolge; einzeln konfigurierbare Funktionsrechte; zusätzliche Rollen unabhängig von Rängen; Änderungen werden sofort wirksam; einfache Aufgaben- und Rollenverteilung zusätzlich zur Mitgliederverwaltung.

- **2026-12-29 – Crew-Mitgliedschaft und Ausschlussregeln präzisiert:** Aufnahme, Einladungen und Ausschlüsse folgen konfigurierbaren Rollen und Verfahren; ausgeschlossene Mitglieder erhalten einen einmaligen Einspruch bei der Crew-Leitung. Persönliche Gegenstände sind von gemeinsamen Crew-Lagern ausgeschlossen. Neue Mitglieder erhalten ihre Rollenrechte ohne verpflichtende Probezeit.
- **2026-12-29 – Crew-Nachfolge und Stellvertretung präzisiert:** Eine ernannte Nachfolge übernimmt sofort; freiwilliger Rücktritt nur mit Nachfolgebestimmung. Verlässt die Leitung die Crew ohne Nachfolge, übernimmt der ranghöchste berechtigte Stellvertreter. Vorübergehende Stellvertretungen mit zeitlich begrenzten erweiterten Rechten sind möglich; bei dauerhafter Nichtverfügbarkeit übernimmt ein zuvor bestimmter Stellvertreter.
- **2026-12-29 – Crew-Führung und interne Governance festgelegt:** Die Crew-Leitung kann eine Nachfolgeperson bestimmen; Inaktivität löst weder automatische Übergabe noch Neuwahl aus. Abstimmungen sind je nach Gegenstand konfigurierbar. Eine Crew-Auflösung benötigt Mitgliederzustimmung und eine vorab geregelte Vermögensabwicklung. Wichtige Crew-Aktionen werden protokolliert und sind für die Leitung einsehbar.
- **2026-12-29 – Crew-Verwaltung und Berechtigungen festgelegt:** Kostenlose Crew-Gründung jederzeit; Beitritt per Einladung oder angenommener Bewerbung; umfassendes Rollen- und Rechtesystem für Schiffe, Lager, Geld, Gebäude, Forschung und Personal; individuelle Berechtigungen und Limits für Crew-Kassenbewegungen; Schutz persönlichen Besitzes und sofortiger Entzug von Crew-Zugriffen beim Austritt/Ausschluss sowie klare Regeln gegen Missbrauch und für Leitungswechsel.
- **2026-12-29 – Kooperation, Crew-Strukturen und Wettbewerb präzisiert:** Umfangreiche Zusammenarbeit bei Expeditionen, Flottenoperationen, Forschung und Großbauprojekten; große Crews mit Rollen, Rängen und Untergruppen; gemeinsame Flotten, Produktionsketten, Handelsnetzwerke und Forschungsanlagen neben persönlichem Besitz; Wettbewerb um Handelsrouten, seltene Ressourcen und attraktive Standorte; gemeinschaftliche Ereignisse bleiben freiwillig und können von zusammengeschlossenen Spielern bewältigt werden.
- **2026-12-29 – Forschung und Technologie präzisiert:** Komplexes Forschungsnetzwerk mit Spezialisierungen und Voraussetzungen; Technologiezugang über Kauf, Forschung, Missionen, Erkundung, Fraktionen, Experimente und wissenschaftliche Entdeckungen; Baupläne mit Qualitätsstufen, Seltenheiten und Varianten; persönliche sowie gemeinsame Crew-Forschung; fortlaufende technologische Entwicklung ohne starre Endstufe.
- **2026-12-29 – Erkundung und einzigartige Entdeckungen festgelegt:** Mehrstufige Erkundung mit Scans, Sonden und Spezialausrüstung; vielfältige Entdeckungen einschließlich Wracks, Artefakten, unbekannter Technologien und kosmischer Phänomene; Erkundungsdaten mit Qualitäts-, Aktualitäts- und Detailstufen; extrem seltene bis galaxisweit einzigartige Geheimnisse; Belohnungen aus Geld, Ressourcen, Gegenständen, Bauplänen, Forschungsdaten, Reputation, Technologiezugang und wirtschaftlichen sowie historischen Vorteilen.

- **2026-12-29 – Spielerhandel und dynamische Wirtschaft präzisiert:** Spieler erhalten regionale Preisvorschläge anhand von Nachfrage und Konkurrenz; eigene Shops besitzen Lager und Kauf-/Verkaufsangebote und können an mehreren Standorten zentral verwaltet werden; Spielerhandel erfolgt direkt im selben System oder über Shops, ohne öffentliche Börsen; seltene Waren können teuer sein und besondere Eigenschaften besitzen; Wirtschaftskrisen können sich dynamisch gegenseitig verstärken und ganze Regionen verändern.

- **2026-12-29 – Kampf, Schiffsschaden und Piratenregeln festgelegt:** Automatische PvE-Kämpfe mit taktischen Entscheidungen während des Kampfes (z. B. Rückzug, Zielwahl und Spezialfähigkeiten); umfangreiche Waffen- und Modulauswahl; spezifische Systemausfälle an Antrieb, Waffen, Schilden, Sensoren und Lebenserhaltung; zufällige Piratenangriffe auf Spieler und NPCs in gefährlichen Gebieten; keine Kopfgelder oder Fahndungen.

- **2026-12-29 – Logistik und Markttransparenz festgelegt:** Eigene automatische Transportflotten und kostenpflichtige NPC-Transportdienste; Automatisierung durch Verknüpfung von Produktionsketten, Lagergrenzen und Transportaufträgen; keine gesonderten Lieferverträge, sondern Handel über Kauf-/Verkaufsangebote; galaktisches Handelsinformationsnetz mit unterschiedlichen Informationsqualitäten und möglichen Kosten; verlorene Transportfracht kann durch geeignete Rettungsschiffe geborgen werden.

- **2026-12-29 – Regionale Wirtschaft und Währungssystem festgelegt:** Hauptwährung plus regionale/fraktionsspezifische Währungen; Produktionsketten mit mehreren Verarbeitungsschritten sowie je nach Anlage Energie, Personal, Maschinen und Logistik; NPCs betreiben eigenständige Handels-, Produktions- und Transportnetzwerke mit wirtschaftlichen Zielen; Ressourcen sind stark regional verteilt; Steuern und Gebühren variieren nach Fraktion, Ruf, Standort und wirtschaftlicher Aktivität.

- **2026-12-29 – Basenbau und Schutzregeln konkretisiert:** Beliebig viele Basen/Außenposten pro beanspruchtem Himmelskörper, soweit Bauplätze und Ressourcen reichen; laufende Kosten für Energie, Personal und Verbrauchsmaterial ohne verpflichtende regelmäßige Wartung; Bau in Echtzeit mit Ressourcen und bei großen Projekten mehreren Abschnitten/Spezialmodulen; zeitlich begrenzte Reservierung während konkurrierender Beanspruchung, Eigentum erst nach Abschluss; Schutz zusätzlich über Alarm-/Rückrufaktionen und Verträge mit Fraktionen/Stationen.

- **2026-12-29 – Besitz, Basisverteidigung und Technologiefortschritt präzisiert:** Planeten-/Mondbesitz erfordert geeignete Schiffe oder Spezialausrüstung, Ressourcen und eine Gebühr; Aufwand kann nach Größe und Attraktivität variieren. Besitz bleibt dauerhaft bestehen, ohne Inaktivitätsverfall oder Besitzgebühren. Basisverteidigung kombiniert Module/Geschütztürme, eigene Schiffe und angeheuerte NPC-Sicherheitskräfte. Forschung verbindet Zeit, Ressourcen und konkrete Projekte; Baupläne sind grundsätzlich handelbar und können extrem selten sein.

- **2026-12-29 – Galaxieform, Routen, Karte und Offline-Simulation festgelegt:** Spiralgalaxie mit Zentrum und Armen auf Basis der bestehenden 3D-Koordinaten; freie Routenplanung mit Berücksichtigung von Entfernung, Schiffsleistung, Treibstoff und räumlichen Gefahren/Hindernissen; 2D-Karte mit Zoomstufen; hybride Offline-Simulation aus Ereignisverarbeitung und regelmäßigen Updates relevanter Systeme; kleine Ereignisse regelmäßig, große Ereignisse selten.

- **2026-12-29 – Technische Grundentscheidungen, Galaxiemodell und weitere Spielregeln festgelegt:** TypeScript und modularer Monolith; React + PixiJS; PostgreSQL + Drizzle; Linuxserver mit geplantem Installations- und Updateskript, Deploymentarchitektur noch offen; mittlere Sektoren, 3D-Koordinaten mit 2D-Projektion, bedarfsorientierte deterministische Systemgenerierung und natürliche Cluster; eindeutiger Spieler-/Crew-Besitz von Planeten/Monden; NPC-Angriffe auf Basen/Lager nur in gefährlichen Gebieten; Technologie als Kombination aus Kauf, Forschung und Bauplänen; Schiffs-Betriebskosten nach Größe/Leistung und Nutzung/Wartung; Crew-Schiff-Zugriff über Leitung und berechtigte Ränge; Missionen aus festen Auftraggebern, Netzwerk und dynamischen Ereignissen; Offline-Aktivitäten laufen unbegrenzt bei erfüllten Voraussetzungen; Shops mit Kauf- und Verkaufsangeboten.

- **2026-12-29 – Fortschritt, Crew-Schiffe, Offline-Welt, Lager und Endgame präzisiert:** Fortschritt ohne klassisches Levelsystem über Ausrüstung und Besitz; Crew-Schiffe können gegen Kosten wiederhergestellt und gemeinschaftlich finanziert werden; die Welt läuft kontinuierlich in Echtzeit auch offline weiter; Lager in Schiffen, Basen und Stationen mit begrenzter, ausbaubarer Kapazität sowie zusätzlichen Crew-Lagern; langfristiges Sandbox-Spiel ohne festes Endgame mit großen Schiffen/Flotten, Megabasen/Raumstationen, Handelsnetzwerken und seltenen Entdeckungen/gefährlichen Gebieten.

- **Initiale Roadmap:** Produktentscheidungen und Architekturleitlinien aus der Anforderungsaufnahme zusammengeführt. Technologiewahl und noch offene Balancing-/Regeldetails bleiben ausdrücklich offen.
- **2026-12-29 – Wirtschafts-, Ressourcen- und NPC-Regeln präzisiert:** Regionale zyklische Wirtschaft; Spieler-Shops an Stationen und Direkthandel nur im selben Sternensystem; automatischer Modul-gestützter Ressourcenabbau mit Erschöpfung und Regeneration; Crafting mit festen Rezepten und Qualitäts-/Attributvarianten; dynamische Fraktionen mit Kriegen und Eroberungen; prozedurale Transport-, Gefahren-, Fraktions- und Eventmissionen; eigenständig wirtschaftende NPCs sowie gebietsabhängige Piraten und schützendes Militär.
- **2026-12-29 – Basen, Besitz, Crews, Kommunikation und Administration präzisiert:** Planetare und orbitale modulare Basen/Stationen; Beanspruchung einzelner Planeten oder Monde auch durch Crews; gemeinsame Crew-Kasse, Schiffe/Flotten und Infrastruktur neben persönlichem Besitz; Crew-Rangberechtigungen; globaler (administrativ verwalteter), System- und Crew-Chat, private Nachrichten, Freundesliste und Online-Status; vollständiger Umfang des Adminpanels.
- **2026-12-29 – Crew-Kommunikation und interne Organisation präzisiert:** Offizielle Crew-Ankündigungen und Änderungen interner Regeln/organisatorischer Einstellungen sind Mitgliedern mit entsprechender Berechtigung vorbehalten; berechtigte Mitglieder können wichtige Chatnachrichten anheften. Wichtige organisatorische Entscheidungen werden automatisch in einem für alle sichtbaren Crew-Protokoll dokumentiert. Mitglieder können Aufgaben und Erinnerungen für sich selbst sowie mit Zustimmung für andere erstellen.
- **2026-12-29 – Gemeinsame Crew-Expeditionen und Flotteneinsätze festgelegt:** Start und Zusammenstellung von Schiffen/Besatzungen nur durch entsprechend berechtigte Mitglieder; Teilnahme wird nach Rolle und Verfügbarkeit berücksichtigt und ist zusätzlich freiwillig offen möglich; Kosten trägt vollständig die Crew-Kasse; Belohnungen und Fundgüter werden Crew-Eigentum.
- **2026-12-29 – Crew-Verteidigung und Sicherheit festgelegt:** Organisation und Verwaltung gemeinsamer Verteidigungsmaßnahmen sowie Verteidigungsflotten nur durch entsprechend berechtigte Mitglieder; Kosten trägt vollständig die Crew-Kasse; Reaktionen auf Gefahren erfolgen automatisch nach festgelegten Verteidigungsregeln; laufende Verteidigungsaufträge bleiben bei Austritt/Ausschluss eines Verantwortlichen bestehen und gehen an die Crew über.
- **2026-12-29 – Crew-Vermögensübersicht und Finanzberichte festgelegt:** Detaillierte Finanzübersichten nur für Berechtigte; wirtschaftliche Berichte werden automatisch erstellt; die Vermögensübersicht umfasst alle gemeinsamen Vermögenswerte einschließlich Personal, Forschung und laufender Projekte; alle Mitglieder sehen Gesamtkosten und finanzielle Verpflichtungen sowie erhalten automatische Warnungen, während Details nur Berechtigten zugänglich sind.
- **2026-12-29 – Crew-Aktionsprotokolle festgelegt:** Alle wichtigen Aktionen in den Bereichen Schiffe, Gebäude, Forschung, Personal, Handel und Verteidigung werden protokolliert; Einsicht nur für Berechtigte; Aufbewahrung 30 Tage; Einträge sind unveränderlich und unlöschbar; Anzeige ausschließlich in der zentralen Ereignisübersicht.
- **2026-12-29 – Persönliche Beiträge innerhalb der Crew geregelt:** Keine individuelle Leistungsbewertung; finanzielle Beiträge und Einzahlungen werden separat erfasst; keine persönlichen Auszeichnungen; Ränge und Rechte unabhängig von Beiträgen; eigene Übersicht für jedes Mitglied, fremde Übersichten nur für Berechtigte.
- **2026-12-29 – Crew-Ränge und Zusatzrollen präzisiert:** Ränge dienen nur Hierarchie und Berechtigungen; zusätzliche Rollen werden von Berechtigten vergeben, sind beliebig kombinierbar und bleiben bis zur Änderung bestehen; vollständige Zuständigkeiten sind für alle Crew-Mitglieder sichtbar.
- **2026-12-29 – Crew-Aufnahmeverfahren präzisiert:** Keine zusätzlichen Aufnahmebedingungen; Aufnahmeentscheidungen durch jedes entsprechend berechtigte Mitglied; Bewerber können Crew-Mitglieder vorab per privater Nachricht kontaktieren; abgelehnte Bewerbungen werden sofort gelöscht; ehemalige Mitglieder können jederzeit per neuer Einladung zurückkehren.
- **2026-12-29 – Crew-Austritt und Ausschluss präzisiert:** Freiwilliger Austritt nach einfacher Bestätigung; Ausschlussentscheidung ohne verpflichtende Anhörung durch Berechtigte und stets mit Mitteilung des Ausschlussgrundes; persönliche Gegenstände werden automatisch an einen sicheren persönlichen Lagerort übertragen; Crew-Aufgaben enden, private Geschäfte und persönliche Aufträge laufen unverändert weiter.
- **2026-12-29 – Crew-Konflikte und Missbrauchsschutz geregelt:** Einsprüche gegen Ausschlüsse werden einmalig und endgültig von der Crew-Leitung entschieden; keine neutrale Überprüfung, keine Blockade von Leitungsentscheidungen, keine zusätzlichen Kassen-Schutzmechanismen über individuelle Berechtigungen und Limits hinaus, kein gesondertes internes Meldesystem und keine besondere Sperrung von Leitungsrechten außerhalb der regulären Nachfolgeregeln.
- **2026-12-29 – Crew-Auflösung und Vermögensabwicklung präzisiert:** Die Auflösung wird sofort wirksam und automatisch durch das Spielsystem abgewickelt; offene Verpflichtungen werden mit dem verfügbaren Crew-Vermögen anteilig erfüllt. Bei abgebrochenen Forschungs- und Bauprojekten werden bereits investierte Ressourcen anteilig erstattet. Ehemalige Mitglieder erhalten Zugriff auf das vollständige Abwicklungsprotokoll.
- **2026-12-29 – Crew-Identität und öffentliche Darstellung präzisiert:** Der Crew-Name ist jederzeit durch die Crew-Leitung änderbar; Logos/Wappen werden aus einer festen Symbolauswahl gewählt; öffentliche Crew-Beschreibungen sind durch Berechtigte frei bearbeitbar. Eine separate Archivierung von Crews ist nicht vorgesehen. Die spätere Reaktivierung archivierter Crews bleibt mangels Auswahl offen.
- **2026-12-29 – Crew-Reputation ausgeschlossen:** Crews besitzen keine eigene Reputation; maßgeblich bleiben ausschließlich persönliche Reputationen ihrer Mitglieder. Fragen zu Entwicklung, Auswirkungen und öffentlicher Anzeige eines Crew-Rufs entfallen.
- **2026-12-29 – Öffentliche Crew-Auszeichnungen ausgeschlossen:** Crews erhalten keine öffentlichen Auszeichnungen oder Titel für besondere Leistungen.
- **2026-12-29 – Crew-Kalender und gemeinsame Terminplanung festgelegt:** Jede Crew erhält einen für alle Mitglieder sichtbaren Kalender mit automatisch erkannten und manuell erstellten Terminen. Erstellung und Bearbeitung sind Mitgliedern mit entsprechender Berechtigung vorbehalten. Mitglieder können je Termin freiwillig zu- oder absagen; betroffene Mitglieder erhalten automatische Erinnerungen.
- **2026-12-29 – Crew-Mitteilungen präzisiert:** Der Crew-Chat und das bestehende Entscheidungsprotokoll reichen aus; ein zusätzlicher Mitteilungsbereich, Lesebestätigungen, Kategorien und gezielte Empfängergruppen sind nicht vorgesehen. Offizielle Mitteilungen richten sich an die gesamte Crew und bleiben nach Veröffentlichung unverändert und dauerhaft bestehen.
- **2026-12-29 – Kontoschutz und Accountlöschung festgelegt:** Optionale Zwei-Faktor-Authentifizierung für alle Spieler; inaktive Accounts bleiben unbegrenzt bestehen. Spieler können ihren Account jederzeit nach ausdrücklicher Bestätigung löschen lassen; dabei werden sämtliche zugehörigen Spielbesitztümer und Spieldaten endgültig gelöscht. Eine eigene Kontodaten-Ansicht oder Exportfunktion ist nicht vorgesehen.
- **2026-12-29 – Sternkarte und Kartenebenen konkretisiert:** Alle für den jeweiligen Zoom vorgesehenen verfügbaren Informationen werden ohne zusätzliche Spielerfilter angezeigt; unerforschte Bereiche zeigen grobe, durch Erkundung vervollständigte Informationen; Systemdetails passen sich an die Bildschirmgröße an und umfassen alle bekannten Handels-, NPC- und Erkundungsdaten; Ebenenwechsel erfolgt über Zoom, Kartenauswahl und separate Ebenenauswahl.
- **2026-12-29 – Routenplanung und Reiseziele präzisiert:** Alle bekannten Orte einschließlich lokaler Landezonen sind als Ziele auswählbar; die Planung bietet mehrere Routenalternativen und beliebig viele manuelle Zwischenziele. Nicht direkt erreichbare Ziele werden automatisch über erreichbare Zwischenstationen geroutet. Vor Reisebeginn gibt es eine vollständige, durch Schiffcomputer-Upgrades in Umfang und Detailtiefe bestimmte Informationsvorschau. Die Qualität der Routenberechnungen richtet sich nach Navigationssystem-Upgrades; relevante Änderungen lösen stets eine automatische Neuberechnung aus.
- **2026-12-29 – Reiseablauf und Schiffsverhalten festgelegt:** Während laufender Reisen können Kurs und Zwischenziele geändert werden; bei Hindernissen oder Gefahren hält das Schiff an und wartet auf eine Spielerentscheidung. Andere Schiffe und Aufgaben können uneingeschränkt parallel verwaltet werden. Bei Logout oder Verbindungsabbruch läuft die Reise vollständig automatisch und unverändert weiter. Wichtige Reiseereignisse werden über das Benachrichtigungszentrum angezeigt.
- **2026-12-29 – Reiseabbrüche, Rückkehr und Notfallversorgung festgelegt:** Reiseabbrüche richten sich nach Schiff und Reisesituation; Treibstoffkosten werden anhand der tatsächlich zurückgelegten Strecke berechnet. Für die Rückkehr kann ein beliebiges neues Ziel gewählt werden. Bei Treibstoffmangel steuert das Schiff nach Möglichkeit eine erreichbare Versorgungsstation an; zusätzlich ist kostenpflichtige Hilfe per Notruf möglich. Automatische Versorgung an Zwischenstationen erfolgt nur nach ausdrücklicher vorheriger Festlegung durch den Spieler.
- **2026-12-29 – Reisegeschwindigkeit und Treibstoffmanagement konkretisiert:** Geschwindigkeit richtet sich nach Antrieb, Ausrüstung und Reisesituation und kann begrenzt manuell beeinflusst werden. Höhere Geschwindigkeit verursacht abhängig von Antrieb und Ausrüstung zusätzlichen Treibstoffverbrauch. Bei Antriebsschäden wird die Reise verlangsamt fortgesetzt. Spieler können maximale Geschwindigkeit oder minimalen Verbrauch priorisieren; in gefährlichen Gebieten entscheiden sie selbst über die Geschwindigkeit.
- **2026-12-29 – Benachrichtigungen und Ereigniszustellung festgelegt:** Automatische Benachrichtigungen erfolgen nur bei besonders wichtigen Ereignissen und werden auch während der Offline-Zeit gesammelt und beim nächsten Login vollständig zugestellt. Die Anzeige erfolgt ausschließlich im Benachrichtigungszentrum. Gelesen-Markierung und Archivierung durch Spieler entfallen; Verwaltung und Aufbewahrungsdauer erfolgen automatisch und abhängig von der Benachrichtigungsart.
- **2026-12-29 – Reiseereignisse und Begegnungen konkretisiert:** Zufällige Reiseereignisse richten sich nach Strecke, Reisezeit, Region und Gefahrenstufe. Ungefährliche Begegnungen laufen automatisch ohne Unterbrechung ab; bei gefährlichen Begegnungen hält das Schiff für eine Spielerentscheidung an. Bei interessanten Entdeckungen hält es ebenfalls an und wartet auf eine Entscheidung über Besuch oder Untersuchung. Nach Reiseabschluss wird ein vollständiges Reiseprotokoll mit allen Ereignissen bereitgestellt.
- **2026-12-29 – Erkundung während laufender Reisen festgelegt:** Automatische Umgebungsscans richten sich nach Schiffsausrüstung und verfügbaren Ressourcen. Die Behandlung neu entdeckter Orte hängt von Entdeckungstyp und Schiffsausrüstung ab. Automatische Erkundungsdatensammlung setzt geeignete Sensor- und Forschungsausrüstung voraus. Bei entdeckten Gefahren hält das Schiff an und wartet auf eine Spielerentscheidung. Erkundungsdaten sind abhängig von Qualität und Art handelbar.
- **2026-12-29 – Reiseabschluss und Ankunft festgelegt:** Bei Erreichen eines Reiseziels beendet das Schiff die Reise und wartet auf weitere Anweisungen. Erfolgreiche Ankünfte werden unmittelbar im Spiel angezeigt und im Reiseprotokoll dokumentiert. Ist das Ziel nicht mehr verfügbar, hält das Schiff für eine Spielerentscheidung an. Anschlussreisen müssen manuell gestartet werden. Nach Reiseabschluss übernimmt das Spiel automatisch sinnvolle Reiseeinstellungen für die nächste Reise.
- **2026-12-29 – Schiffssteuerung und Flottenreisen festgelegt:** Mehrere reisende Schiffe werden in Gruppen und Flotten über gemeinsame Reisebefehle verwaltet. Flotten erhalten dauerhaft gespeicherte Reiseprioritäten und Regeln. Probleme werden gesammelt mit Details pro Schiff gemeldet. Schiffe können bei geeigneter Situation jederzeit während der Reise aus einer Flotte gelöst werden. Gemeinsame Flottenbefehle starten und bewegen alle Schiffe gleichzeitig.
- **2026-12-29 – Navigation und Flugsteuerung von Flotten festgelegt:** Die gemeinsame Reisegeschwindigkeit richtet sich nach dem langsamsten Schiff. Bei Ausfall eines Flottenschiffs hält die gesamte Flotte an. Bei Gefahren halten alle Schiffe an und warten auf eine Spielerentscheidung. Einzelne Schiffe können jederzeit individuelle Ziele erhalten. Flottenschiffe bleiben während der Reise möglichst eng zusammen.
- **2026-12-29 – Flottenorganisation und Zusammensetzung festgelegt:** Schiffe werden manuell einer Flotte zugeordnet. Die Flottenzusammensetzung kann während einer Reise bei geeigneter Situation geändert werden. Es gibt keine individuellen Schiffrollen. Das größte oder stärkste Schiff übernimmt automatisch die Führung. Flotten bleiben bis zur manuellen Änderung dauerhaft bestehen.
- **2026-12-29 – Flottenverwaltung und gemeinsame Ressourcen festgelegt:** Treibstoffkosten gemeinsamer Reisen richten sich danach, ob Schiffe privat oder einer Crew gehören. Jede Flotte hat gemeinsame Vorräte; Schiffe können bei Bedarf und ausreichenden Vorräten automatisch Ressourcen untereinander übertragen. Schiffe können sich mit geeigneter Ausrüstung gegenseitig reparaturseitig unterstützen. Kosten und Ressourcenverbrauch werden als Gesamtsumme und pro Schiff detailliert dargestellt.
- **2026-12-29 – Flottennavigation und Reiseübersicht konkretisiert:** Auf der Sternkarte wird nur die Position des Führungsschiffs angezeigt; die gemeinsame Ankunftszeit richtet sich nach dem langsamsten Schiff. Abweichungen werden erst bei tatsächlichem Auftreten gemeldet. Routenänderungen werden durch Vergleich von alter und neuer Route dargestellt. Die Flottenübersicht zeigt die wichtigsten Statusinformationen jedes Schiffs.
- **2026-12-29 – Sternkarteninteraktion konkretisiert:** Schiffe sind über Kartenmarker und Schiffsliste auswählbar; die Kartenansicht zentriert sich nur auf ausdrücklichen Befehl. Laufende Reisen werden als durchgehende Linie zwischen Start und Ziel dargestellt. Neue Reisen erfordern nach der Zielauswahl einen separaten Reisebefehl. Einzelne Schiffe und Flotten können direkt auf der Karte ausgewählt werden.
- **2026-12-29 – Systemansicht und lokale Orte konkretisiert:** Sternsystemdetails öffnen als eigene Ansicht und ersetzen die Sternkarte vorübergehend. Lokale Orte und Landezonen sind per Kartenauswahl oder Liste auswählbar. Die Zurück-Funktion stellt die vorherige Kartenansicht samt Kartenausschnitt wieder her.
- **2026-12-29 – Darstellung von Sternensystemen konkretisiert:** Planeten und Monde werden mit schematischen, gut erkennbaren Abständen dargestellt; alle bekannten Umlaufbahnen sind sichtbar. Himmelskörper werden nicht animiert, sondern nur bei Bedarf positionsaktualisiert. Die Systemkarte ist frei verschiebbar und drehbar.
- **2026-12-29 – Kartenmarker und Beschriftungen konkretisiert:** Kartenbeschriftungen und dichte Markeranordnungen werden automatisch anhand von Zoomlevel und Situation angepasst. Kartenobjektarten erhalten kombinierte Symbol-, Form- und Farbkennzeichnungen; ausgewählte Objekte werden deutlich markiert.
- **2026-12-29 – Bedienung der Sternkarte festgelegt:** Desktop-Zoom erfolgt über Mausrad und Schaltflächen, Touch-Zoom über Zwei-Finger-Gesten und Schaltflächen. Das Verschieben erfolgt am Desktop durch Ziehen mit linker Maustaste und auf Touch-Geräten durch Ziehen mit einem Finger auf freier Kartenfläche.
- **2026-12-29 – Lokale Ortsansichten konkretisiert:** Lokale Orte öffnen eine eigene Detailansicht anstelle der Systemansicht. Im Mittelpunkt steht eine grafische Ortsübersicht; Gebäude und Einrichtungen sind über Grafik und Liste auswählbar. Detailinformationen werden nach einzeln aufrufbaren Kategorien gegliedert.
- **2026-12-29 – Bedienung lokaler Ortsansichten festgelegt:** Lokale Ansichten verwenden eine feste Draufsicht, lassen sich per Maus oder Finger verschieben und bieten feste Zoomstufen mit Schaltflächen. Wichtige Gebäude und Einrichtungen sind dauerhaft beschriftet.
- **2026-12-29 – Interaktion mit lokalen Einrichtungen festgelegt:** Einrichtungen öffnen per einfachem Klick ihre Detailansicht. Nicht verfügbare Einrichtungen sind ausgegraut und nicht auswählbar; besondere Aktivitäten werden farblich und mit Symbolen markiert. Zurück bzw. Schließen erfolgt über eine eigene Schaltfläche.
- **2026-12-29 – Aufbau der Einrichtungsdetails festgelegt:** Detailansichten erscheinen als Seitenleiste neben der Ortsansicht, gliedern Informationen über Registerkarten und bieten Aktionen als Schaltflächen. Änderungen werden automatisch aktualisiert, ohne die Ansicht zu schließen.
- **2026-12-29 – Responsive Ortsansichten festgelegt:** Auf kleinen Bildschirmen überlagert die Detailansicht die Ortsansicht vollständig. Die Ortsansicht passt sich automatisch an Hoch- und Querformat an; Touch-Bedienelemente richten sich nach Bildschirm und Eingabemethode. Bei geöffnetem Detailbereich wird die Ortsansicht bei Platzmangel verkleinert.
- **2026-12-29 – Schiffsübersicht und Schiffsverwaltung konkretisiert:** Eigene Schiffe werden in einer kompakten Statusliste dargestellt; getrennte Registerkarten trennen Schiffe und Flotten. Der Informationsumfang passt sich automatisch an Platz und Ansicht an. Ein Klick auf einen Schiffseintrag öffnet direkt dessen Detailverwaltung.
- **2026-12-29 – Schiff-Detailverwaltung festgelegt:** Die Schiffdetails erscheinen als Seitenleiste neben der aktuellen Spielansicht. Informationen werden in Registerkarten für Status, Ausrüstung, Ladung und weitere Bereiche gegliedert. Wichtige Zustände erhalten farbliche Statusanzeigen und Symbole; Änderungen werden automatisch aktualisiert.
- **2026-12-29 – Schiffstatus und Zustandsinformationen konkretisiert:** Betriebsressourcen werden mit grafischen Balken und Zahlenwerten angezeigt. Schäden erscheinen markiert auf einer grafischen Schiffsdarstellung. Laufende Aktivitäten zeigen Status und Fortschritt; kritische Zustände bieten Warnmeldungen mit direkt erreichbaren passenden Aktionen.
- **2026-12-29 – Schiffsausrüstung und Modulverwaltung konkretisiert:** Installierte Module werden grafisch und als Liste dargestellt; freie und belegte Plätze erscheinen schematisch. Module werden direkt über den jeweiligen Platz installiert oder ausgetauscht. Alle Module bleiben sichtbar, ihre Kompatibilität wird mit Symbolen und Hinweisen kenntlich gemacht.
- **2026-12-29 – Inventartransaktionen und Stapelverwaltung konkretisiert:** Gegenstände können per Mehrfachauswahl einzelner Objekte oder ganzer Kategorien bzw. Stapel verschoben werden. Stapel lassen sich per Mengenfeld oder Schieberegler aufteilen. Gleichartige Gegenstände werden beim Einlagern automatisch zusammengeführt, können aber getrennt abgelegt werden. Bei unzureichender Lagerkapazität wählen Spieler vor der Übertragung, wie mit dem Überschuss verfahren werden soll.
- **2026-12-29 – Stationshandel und Marktübersicht konkretisiert:** Handelsangebote erscheinen in einer Gesamtübersicht sowie getrennt nach Kauf- und Verkaufsangeboten. Kategorien und Filter für Preis, Menge und Gegenstandsart erleichtern die Suche. Ausgewählte Angebote besitzen eine Detailansicht; Handelsvorgänge werden in einer separaten Maske mit Bestätigung von Menge und Preis abgeschlossen.
- **2026-12-29 – Handelsabschluss und Transaktionsinformationen festgelegt:** Gebühren und Steuern sind im Gesamtpreis enthalten. Erfolgreiche Vorgänge werden kurz in der Handelsansicht bestätigt. Fehlendes Guthaben oder Waren werden mit einer verständlichen Fehlermeldung und konkretem Fehlbetrag bzw. Fehlmenge angezeigt. Eigene frühere Vorgänge sind in einer chronologischen Transaktionsliste einsehbar.
- **2026-12-29 – Handelsoberfläche anhand bisheriger Antwortmuster ergänzt:** Als vorläufige, aus den bisherigen UI-Entscheidungen abgeleitete Festlegungen werden Aktualität und Verlässlichkeit von Marktdaten kenntlich gemacht, nicht verfügbare Angebote mit Gründen versehen, Übersichten kompakt mit vollständigen Detailansichten kombiniert und relevante Marktänderungen automatisch aktualisiert.
- **2026-12-29 – Missionsoberfläche anhand bisheriger Antwortmuster abgeleitet:** Eine zentrale Missionsübersicht trennt verfügbare, laufende und abgeschlossene Missionen. Kategorien und Filter orientieren sich an den bereits definierten Missionsarten und vorhandenen Angaben. Kompakte Listen werden durch vollständige Detailansichten ergänzt; Aktionen, Verfügbarkeitsgründe, automatische Fortschrittsaktualisierung und eine chronologische Missionshistorie folgen den etablierten UI-Mustern.
- **2026-12-29 – Fraktions- und Logbuchoberflächen anhand bisheriger Antwortmuster abgeleitet:** Fraktionen erhalten eine zentrale Übersicht mit kompakten Einträgen und vollständigen Detailansichten zu Kontrolle, Beziehungen, Konflikten, Ruf und Diensten; relevante Änderungen aktualisieren sich automatisch. Das persönliche Logbuch wird chronologisch, nach Eintragsarten gegliedert und nach Zeitraum bzw. Art filterbar geführt; Einträge öffnen ihre verfügbaren Details.
- **2026-12-29 – Stations- und Basenverwaltung anhand bisheriger Antwortmuster abgeleitet:** Eigene Standorte werden zentral mit Standort, Typ, Zustand und Betriebsdaten aufgelistet. Die Detailverwaltung gliedert verfügbare Bereiche und Funktionen, zeigt Ressourcen, Lager, Kosten sowie laufende Vorgänge, aktualisiert sich automatisch und bietet Aktionen mit vorheriger Anzeige von Ressourcenbedarf, Kosten und Auswirkungen.
- **2026-12-29 – Lade-, Leer- und Fehlerzustände anhand bisheriger Antwortmuster abgeleitet:** Ladezustände erscheinen kontextbezogen und lassen gültige Bestandsdaten sichtbar. Leere Ansichten erklären den Zustand und bieten passende nächste Aktionen. Fehler unterscheiden vorübergehende Störungen von nicht verfügbaren Aktionen; sichere Wiederholung und Abgleich mit autoritativen Serverdaten verhindern falsche Erfolgsmeldungen oder doppelte wirtschaftliche Aktionen.
- **2026-12-29 – Hauptnavigation anhand bisheriger UI-Muster abgeleitet:** Die Hauptnavigation bietet dauerhaft erreichbare und klar markierte Einstiege in zentrale Spielbereiche, passt sich zwischen Desktop und mobilen Geräten an und ergänzt die Dashboard-Schnellzugriffe. Beim Wechsel zwischen Ansichten bleibt der vorherige Kontext soweit sinnvoll erhalten.
- **2026-12-29 – Persönliche Aufgabenliste anhand bisheriger Entscheidungen abgeleitet:** Empfehlungen werden nach Spielbereichen gegliedert, zeigen Ziel, Erklärung und Erledigungsstatus und verlinken möglichst direkt zur passenden Ansicht oder Aktion. Aufgaben bleiben überspringbar und Empfehlungen passen sich dem Spielfortschritt an, ohne Inhalte zu sperren.
- **2026-12-29 – Nachschlagewerk anhand bisheriger UI-Muster abgeleitet:** Das jederzeit verfügbare Nachschlagewerk wird nach Spielbereichen gegliedert, durchsuchbar und mit vollständigen Artikeln, Querverweisen sowie direkten Verweisen auf passende Spielbereiche ausgestattet.
- **2026-12-29 – Backend- und Clienttechnologien festgelegt (Runde 105, teilweise fehlerhaft):** Vite als React-Build-System sowie REST/WebSocket wurden festgehalten. Der Fastify-Vermerk war ein Dokumentationsfehler; ADR-0003 und der aktuelle Server verwenden `node:http`, das die verbindliche Backend-Entscheidung bleibt.
- **2026-12-29 – Räumliches Galaxie- und Sektormodell festgelegt (Runde 106):** Kartesische X-/Y-/Z-Koordinaten mit dem galaktischen Zentrum als Ursprung, regelmäßige würfelförmige 3D-Sektoren gleicher Größe und eine 2D-Draufsicht mit visueller Projektion der Z-Höhe.
- **2026-12-29 – Erstentdecker-Definition bereinigt:** Die Definition eines zuvor „bevölkerten“ Systems ist bereits festgelegt: Für die Erstentdecker-Auszeichnung muss zuvor keine dauerhafte NPC- oder Fraktionspräsenz bestanden haben. Der redundante offene Eintrag wurde entfernt.
- **2026-12-29 – 2D-Projektion der Galaxie festgelegt (Runde 107):** Die X-/Y-Koordinaten bestimmen die Grundposition auf der Sternenkarte; die Z-Höhe wird durch eine zusätzliche Verschiebung in fester Richtung als schräge Projektion sichtbar.
- **2026-12-29 – Räumliches Koordinatenmodell als geklärt markiert:** Kartesisches X-/Y-/Z-System, galaktischer Ursprung, regelmäßige würfelförmige Sektoren und schräge 2D-Projektion sind durch die Runden 106 und 107 festgelegt. Der entsprechende offene Koordinatenpunkt wurde entfernt; konkrete Sektorgrößen und Dichteparameter bleiben separat offen.
- **2026-12-29 – Reisegeschwindigkeit und Treibstoffmodell konkretisiert (Runde 108):** Kontinuierliche Geschwindigkeitsberechnung anhand von Antriebsleistung, Schiffsmasse, Ausrüstung und Reisebedingungen; Treibstoffverbrauch anhand tatsächlicher Strecke und Reisezeit, Antriebsleistung und gewählter Geschwindigkeit mit überproportionalem Mehrverbrauch bei hoher Geschwindigkeit. Antriebe erhalten eigene Leistungs- und Effizienzkennwerte, die durch Module nachvollziehbar verändert werden.
- **2026-12-29 – Deployment-Grundarchitektur abgeleitet:** Für den Start wird der modulare Monolith auf einem einzelnen Linux-Server betrieben. Docker Compose verwaltet getrennte Dienste/Container für Anwendung und PostgreSQL; ein Reverse Proxy übernimmt HTTPS sowie REST-/WebSocket-Weiterleitung. Persistenz, wiederholbare Updates, Backups und Integritätsprüfungen sind verbindliche Betriebsanforderungen. Eine spätere Aufteilung erfolgt nur bei nachgewiesenem Bedarf. Diese Festlegung ist aus dem gewählten modularen Monolithen und dem anfänglichen Skalierungsziel abgeleitet.
- **2026-12-29 – Bergung verlorener Fracht geregelt (Runde 109):** Eigentümer und Crew erhalten zunächst eine Schutzfrist; danach dürfen auch andere Spieler bergen. Bei Fremdbergung erhält der Eigentümer eine Rückkaufmöglichkeit und der Retter eine Vergütung. Die Schutz-/Bergungsfrist hängt von Gebiet, Gefahrenstufe und Frachtart ab; nach Fristablauf verfällt die Fracht und wird entfernt.
- Änderungen an verbindlichen Produktentscheidungen müssen hier mit Datum, Begründung und Auswirkung ergänzt werden.

---

## 28. Verbesserungsvorschläge

Vorschläge aus der Durchsicht aller Spielbereiche vom 2026-12-31. K 42 hat über alle Vorschläge bis J4 entschieden,
weitere (Gruppe K) werden einzeln besprochen. Umgesetzt wird in der Reihenfolge der Kürzel. Diese Tabelle erscheint im Implementation-Dashboard. Erlaubte Stände: Entscheidung offen,
Angenommen, In Arbeit, Umgesetzt (mit PR), Zurückgestellt, Abgelehnt. Angenommene Vorschläge werden Arbeitspakete in Abschnitt 24.

| Kürzel | Bereich | Vorschlag | Stand |
| --- | --- | --- | --- |
| A1 | Einstieg und Bedienung | Startseite als Kommandozentrale mit Schiffen, laufenden Vorgängen und Ereignissen seit dem letzten Besuch | Umgesetzt (PR 86) |
| A2 | Einstieg und Bedienung | Geführter Einstieg mit fünf vom Server erkannten Aufträgen statt Textseiten | Umgesetzt (PR 86) |
| A3 | Einstieg und Bedienung | Menü in Gruppen ordnen, auf dem Handy fünf feste Einträge und „Mehr“ | Umgesetzt (PR 86) |
| A4 | Einstieg und Bedienung | Guthaben, aktives Schiff und ungelesene Nachrichten in der Kopfzeile | Umgesetzt (PR 86) |
| A5 | Einstieg und Bedienung | Techniktexte und interne Kennungen entfernen, Nachschlagewerk mit echten Spielerklärungen | Umgesetzt (PR 86) |
| A6 | Einstieg und Bedienung | Schiffsseite kürzen, Bilder der Klassen zum Schiffskauf verschieben | Umgesetzt (PR 86) |
| B1 | Galaxie, Reisen und Erkundung | Bewohnte Systeme und Planeten bekommen aussprechbare Namen, unbewohnte bleiben kryptisch. Wer dort als Erstes eine Station oder Basis baut, benennt das System mit einem von mehreren Zufallsvorschlägen. Kein Name kommt zweimal vor, die Galaxie bleibt unverändert | Umgesetzt (PR 88) |
| B2 | Galaxie, Reisen und Erkundung | Besondere Sterne und Planeten mit eigener Wirkung | Umgesetzt (PR 88) |
| B3 | Galaxie, Reisen und Erkundung | Etwa 15 weitere Reiseereignisse mit Entscheidungen | Umgesetzt (PR 88) |
| B4 | Galaxie, Reisen und Erkundung | Hinweise der Stationen auf unbewohnte Systeme | Umgesetzt (PR 88) |
| B5 | Galaxie, Reisen und Erkundung | Merkliste für Systeme mit Notizen | Umgesetzt (PR 88) |
| C1 | Kampf und Missionen | Siegchance und Tipp zur Ausrüstung vor gefährlichen Missionen | Umgesetzt (PR 89) |
| C2 | Kampf und Missionen | Energie und Kompaktreaktor bekommen eine Wirkung | Umgesetzt (PR 89) |
| C3 | Kampf und Missionen | Gegnertypen mit Schwächen für mehr Taktik | Umgesetzt (PR 89) |
| C4 | Kampf und Missionen | Kampfbericht als kurze Animation | Umgesetzt (PR 89) |
| C5 | Kampf und Missionen | Missionsketten der Fraktionen mit Geschichte | Umgesetzt (PR 89) |
| C6 | Kampf und Missionen | Mission annehmen und Reise direkt planen, Lohn je Stunde anzeigen | Umgesetzt (PR 89) |
| D1 | Schiffe und Ausrüstung | Schiffsklassen mit unterschiedlicher Geschwindigkeit, Tank und Schilden | Umgesetzt (PR 90) |
| D2 | Schiffe und Ausrüstung | Bergbauschiff, Frachter und Forschungsschiff als neue Klassen | Umgesetzt (PR 90) |
| D3 | Schiffe und Ausrüstung | Zweiter Zusatzplatz bei größeren Schiffen | Umgesetzt (PR 90) |
| D4 | Schiffe und Ausrüstung | Module vergleichen und Ausrüstung als Set speichern | Umgesetzt (PR 90) |
| D5 | Schiffe und Ausrüstung | Farben und Muster für eigene Schiffe | Umgesetzt (PR 90) |
| E1 | Abbau, Handel und Herstellung | Dauer bis zum vollen Frachtraum und Erlös vor dem Abbau anzeigen | Umgesetzt (PR 92) |
| E2 | Abbau, Handel und Herstellung | Ganze Ladung auf einmal verkaufen, Gewinn seit dem Einkauf anzeigen | Umgesetzt (PR 92) |
| E3 | Abbau, Handel und Herstellung | Preisverlauf und persönliches Handelsbuch besuchter Stationen | Umgesetzt (PR 92) |
| E4 | Abbau, Handel und Herstellung | Teure Waren brauchen mehr Frachtraum | Umgesetzt (PR 92) |
| E5 | Abbau, Handel und Herstellung | Warteschlange und Abbruch bei der Herstellung | Umgesetzt (PR 92) |
| E6 | Abbau, Handel und Herstellung | Transportaufträge zwischen Spielern mit hinterlegtem Lohn | Umgesetzt (PR 92) |
| F1 | Basen und Forschung | Basis als Bild auf der Planetenoberfläche | Umgesetzt (PR 94) |
| F2 | Basen und Forschung | Checkliste zur ersten Basis | Umgesetzt (PR 94) |
| F3 | Basen und Forschung | Planeten mit besonderen Eigenschaften | Umgesetzt (PR 94) |
| F4 | Basen und Forschung | Meilensteine in der Forschung schalten Neues frei | Umgesetzt (PR 94) |
| F5 | Basen und Forschung | Ausbau zur gemeinsamen Raumstation als langfristiges Ziel | Zurückgestellt |
| G1 | Fraktionen, Crews und Gemeinschaft | Belohnungen für hohen Ruf: ab „Befreundet“ Titel und Lackierung, ab „Verbündet“ ein eigenes Modul jeder Fraktion | Umgesetzt (PR 95) |
| G2 | Fraktionen, Crews und Gemeinschaft | Galaxienachrichten | Umgesetzt (PR 95) |
| G3 | Fraktionen, Crews und Gemeinschaft | Erfolge und freundliche Bestenlisten | Umgesetzt (PR 95) |
| G4 | Fraktionen, Crews und Gemeinschaft | Wochenziele für Crews | Zurückgestellt |
| G5 | Fraktionen, Crews und Gemeinschaft | Liste der Mitspieler mit Abmeldemöglichkeit | Umgesetzt (PR 95) |
| G6 | Fraktionen, Crews und Gemeinschaft | Globaler Chat bleibt sieben Tage statt einer Stunde | Umgesetzt (PR 95) |
| H1 | Grafik und Erreichbarkeit | Einheitlicher Grafikstil: leuchtende Vektorgrafik, im Browser erzeugt (Entscheidung auch in Abschnitt 23) | Umgesetzt (PR 96) |
| H2 | Grafik und Erreichbarkeit | Schönere Planetenoberflächen und Planetenkugeln | Umgesetzt (PR 96) |
| H3 | Grafik und Erreichbarkeit | Bewegte Systemansicht | Umgesetzt (PR 96) |
| H4 | Grafik und Erreichbarkeit | Meldungen per Browser oder E-Mail | Umgesetzt (PR 96) |
| H5 | Grafik und Erreichbarkeit | Installation als App | Umgesetzt (PR 96) |
| I1 | Verwaltung und Balance | Balance-Übersicht für Administratoren | Umgesetzt (PR 97) |
| I2 | Verwaltung und Balance | Alle Spielparameter im Adminmenü einstellen, als Kacheln nach Kategorien (Vorgabe von K 42) | Umgesetzt (PR 87) |
| I3 | Verwaltung und Balance | Rückmeldeknopf im Spiel | Umgesetzt (PR 97) |
| I4 | Verwaltung und Balance | Offene Registrierung mit E-Mail-Adresse, Spielername und Passwort, ohne Bestätigungsmail (Vorgabe von K 42) | Umgesetzt (PR 91) |
| J1 | Frühere Entscheidungen neu prüfen | Handelssuche in besuchten Stationen (bisher: keine Suche über mehrere Stationen) | Angenommen |
| J2 | Frühere Entscheidungen neu prüfen | Freiwillige Übungsduelle ohne Verluste (bisher: kein Kampf zwischen Spielern) | Angenommen |
| J3 | Frühere Entscheidungen neu prüfen | Mehr unbewohnte Systeme in neuen Randsektoren (bisher: überall selten) | Angenommen |
| J4 | Frühere Entscheidungen neu prüfen | Kein Schiffsverlust in den ersten sieben Tagen (bisher: 30 % Risiko für alle) | Angenommen |
| K1 | Neue Vorschläge | Eilaufträge mit Frist: Bonus bei Pünktlichkeit, sonst der normale Lohn ohne Strafe | Angenommen |
| K2 | Neue Vorschläge | Passagiere mit Wünschen und Trinkgeld, dazu eine Passagierkabine als neues Modul | Angenommen |
| K3 | Neue Vorschläge | Gebrauchte Schiffe samt Modulen an Stationen zum eigenen Preis verkaufen | Angenommen |
| K4 | Neue Vorschläge | Offiziere mit Namen, Geschichte, fester Fähigkeit und Lohn, ohne Stufen | Angenommen |
| K5 | Neue Vorschläge | Piratenfestungen, die alle Spieler über mehrere Tage gemeinsam angreifen, Beute nach Beitrag | Angenommen |
| K6 | Neue Vorschläge | Schmuggel und Schwarzmarkt mit Kontrollen: Warenverlust, Strafe und Rufverlust | Angenommen |
| K7 | Neue Vorschläge | Kriege der Fraktionen verändern Preise und Warenangebot deutlich, im Kriegsgebiet auch den Treibstoffpreis | Angenommen |
| K8 | Neue Vorschläge | Berüchtigte Piraten mit Kopfgeld und Spurensuche über mehrere Systeme | Angenommen |
| K9 | Neue Vorschläge | Kometen als wandernde Abbaugebiete, Bahn und Ankunft für alle auf der Sternenkarte | Angenommen |
| K10 | Neue Vorschläge | Private Basen verteidigen sich nach eigenen Regeln selbst | Abgelehnt |
| K11 | Neue Vorschläge | Versicherung für Schiff und Fracht mit Beitrag je nach Gefahr, ohne doppelte Erstattung | Angenommen |
| K12 | Neue Vorschläge | Auktionen für seltene Gegenstände | Abgelehnt |
| K13 | Neue Vorschläge | Aktionen zu Feiertagen und Jahreszeiten, automatisch nach Kalender | Angenommen |
| K14 | Neue Vorschläge | Urlaubsmodus für 3 bis 30 Tage: keine Piratenangriffe auf Basen, halbe Förderung | Angenommen |
| K15 | Neue Vorschläge | Konvoi mit Freunden ohne gemeinsame Crew, mit gemeinsamer Verteidigung | Angenommen |
| K16 | Neue Vorschläge | Hintergrundgeschichte über eine verschwundene Zivilisation, Kapitel je Spieler im eigenen Logbuch | Angenommen |
| K17 | Neue Vorschläge | Außeneinsätze an Landestellen mit zwei bis vier Entscheidungen, Risiko und Beute | Angenommen |
| K18 | Neue Vorschläge | Sprungtore zwischen festen Sektoren gegen Gebühr, von Anfang an nutzbar, ohne Änderung bestehender Sektoren | Angenommen |
| K19 | Neue Vorschläge | Kredite der Stationen | Abgelehnt |
| K20 | Neue Vorschläge | Schiffe kostenlos an Freunde verleihen, Rückholung an einer Station | Angenommen |
