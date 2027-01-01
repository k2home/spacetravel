# SpaceTravel

SpaceTravel ist ein browserbasiertes Multiplayer-Sandbox-Spiel im Science-Fiction-Setting.

## Projektübersicht

- [**Implementation Dashboard öffnen**](https://k2home.github.io/spacetravel/implementation-dashboard.html) – Phasen, Arbeitspakete und Umsetzungsfortschritt verfolgen.
- [Roadmap](roadmap.md) – verbindliche Produkt- und Technikentscheidungen sowie fachliche Anforderungen.
- [Browser-Client](docs/client-architecture.md) – Clientstruktur, Routing, lokale Entwicklung und Build.
- [Backend-Laufzeit](docs/backend-runtime.md) – Serverstart, Endpunkte, Middleware und Produktionsgrenzen.
- [Persistenz und Datenbetrieb](docs/persistence.md) – PostgreSQL, Migrationen, Transaktionen, Backups und Diagnose.
- [Benutzerkonten und Sitzungen](docs/accounts-and-sessions.md) – Registrierung, Einladungen, Anmeldung, Rollen, 2FA, Passwort-Reset und Sitzungsbetrieb.
- [Reisen](docs/travel.md) – Reiseablauf, Schnittstelle und vorläufige Werte.
- [Rohstoffabbau](docs/mining.md) – Vorkommen, Abbau und vorläufige Werte.
- [Märkte, Shops und Direkthandel](docs/market.md) – Angebote, Stationslager, Gebühren und Tausch.
- [Regionale Wirtschaft](docs/regional-economy.md) – Preisbildung, NPC-Händler, Konjunktur und Krisen.
- [Herstellung](docs/crafting.md) – Rezepte, Werkstätten und vorläufige Zeiten.
- [Forschung und Baupläne](docs/research.md) – eigene Forschung, Qualität und besondere Rezepte.
- [Betrieb und Verlust von Schiffen](docs/ship-care.md) – Kosten, Verschleiß, Vorräte und Wiederherstellung.
- [Autonome Schiffsaufträge](docs/ship-orders.md) – Routen, Handel und Abbau ohne Aufsicht.
- [Missionen](docs/missions.md) – Aufträge von NPC-Stationen und ihr Ablauf.
- [Fraktionen und Ruf](docs/factions.md) – Gebiete, Rufstufen, Kriege und Flotten.
- [Gemeinsame Ereignisse](docs/incidents.md) – Kriege, Überfälle, Hilfsaktionen und Anomalien.
- [Bergung verlorener Fracht](docs/salvage.md) – Schutzfristen, Sicherung, Rückkauf und Vergütung.
- [Kampf und Piraten](docs/combat.md) – Gefahrenzonen, Kampfrunden, Schaden und Reparatur.
- [Erkundung](docs/exploration.md) – Scans, Funde, Datenverkauf und Sichtbarkeit.
- [Chat und Freunde](docs/social.md) – Nachrichten, Kontakte, Aufbewahrung und Verwaltung.
- [Sofortige Aktualisierung](docs/live.md) – WebSocket-Hinweise, Schutz und Betrieb hinter einem Proxy.
- [Crews](docs/crews.md) – Ränge, Rechte, Kasse, Lager, Protokoll und Auflösung.
- [Planung für Crews](docs/crew-planning.md) – Aufgaben, Termine, Abstimmungen und Stellvertretungen.
- [Schiffe der Crew](docs/crew-ships.md) – Kauf, Steuerung, Rückgabe und Reparatur gemeinsamer Schiffe.
- [Gemeinsamer Handel der Crew](docs/crew-trade.md) – Kasse, Rechte, Angebote und Schutz der Fracht.
- [Handelsrouten der Crew](docs/crew-routes.md) – Schiffe, die ohne steuerndes Mitglied für die Kasse arbeiten.
- [Flotten und Einsätze der Crew](docs/crew-operations.md) – Expeditionen und Angriffe auf Piraten, Teilnahme und Abrechnung.
- [Monde, lokale Orte und Landestellen](docs/local-places.md) – Navigationsebenen, Landen und Erkunden.
- [Angriffe auf Basen und Verteidigung](docs/base-defense.md) – Piraten, Geschütztürme, Wachen und Regeln der Crew.
- [Forschung, Personal und Projekte der Crew](docs/crew-development.md) – Technologien, Gehälter, Einrichtungen und Wirtschaftsbericht.
- [Adminbereich](docs/administration.md) – Rechte, Meldungen, Korrekturen, Ereignisse und Serverstatus.
- [Sicherheit und Datenschutz](docs/security.md) – Bedrohungsmodell, Kontolöschung, Fristen, Logs und Schlüsselwechsel.
- [Planeten und Basen](docs/bases.md) – Beanspruchung, Bau, Lager, Förderung und Betriebskosten.
- [Schiffe, Module und Werft](docs/shipyard.md) – Kauf, Umbau und vorläufige Preise.
- [Klang](docs/audio.md) – Musik, Umgebung und Effekte ohne Klangdateien.
- [Tests](docs/testing.md) – Browsertests, Lasttest, Testwelten und Migrationen.
- [Leistung und Überwachung](docs/performance.md) – Ziele, Messwerte, Intervalle und Alarme.
- [Release und Wartung](docs/release.md) – Umgebungen, Checkliste, Update, Rückkehr und Wartungsplan.
- [Architekturentscheidungen](docs/architecture/adr/) – dokumentierte technische Entscheidungen.
- [Dashboard-Quelltext](docs/implementation-dashboard.html)

> **Statuspflege:** Die Roadmap ist die fachliche Quelle der Wahrheit. Das Dashboard wird daraus mit `npm run dashboard` erzeugt; ein Test meldet, wenn beide voneinander abweichen.

## Installation (Ubuntu / Debian)

SpaceTravel läuft direkt auf dem Server: als systemd-Dienst mit eigenem Node.js und PostgreSQL 17. Docker wird nicht gebraucht.

Voraussetzungen: ein Server mit Ubuntu oder Debian, `sudo`-Rechte, Internetzugang und mindestens 2 GB RAM.

```bash
curl -fsSL https://raw.githubusercontent.com/k2home/spacetravel/main/scripts/install.sh | sudo bash
```

Die einzige Frage ist die Domain. Am Ende nennt der Installer die Adresse des Spiels und der Ersteinrichtung.

| Antwort | Adresse | Ports |
| --- | --- | --- |
| leer (lokales Netz, ohne HTTPS) | `http://<SERVER-IP>:3000` | 3000 |
| Domain (Internet, mit HTTPS) | `https://<Domain>` | 80 und 443; 3000 ist dann nur auf dem Server selbst erreichbar |

Lege unter `/setup` sofort das erste Administratorkonto an. Danach ist die Ersteinrichtung gesperrt.

Der Installer

1. installiert PostgreSQL 17 und legt Datenbank und Zugang an,
2. lädt das Programm nach `/opt/spacetravel` und Node.js nur für das Spiel nach `/opt/spacetravel/.runtime`,
3. erzeugt `/opt/spacetravel/.env` mit zufälligen Geheimnissen, lesbar nur für root,
4. baut das Spiel und startet es als Dienst `spacetravel` unter einem eigenen Benutzer ohne weitere Rechte,
5. richtet den Update-Agenten und ein Backup alle sechs Stunden ein,
6. installiert mit einer Domain Caddy, das das Zertifikat holt und erneuert, und Postfix für den [Mailversand](docs/release.md#mailversand).

Er darf jederzeit erneut laufen. Einstellungen und Spieldaten bleiben dabei erhalten. Eine frühere Installation in
Docker schaltet er ab und ersetzt sie durch eine neue, siehe [Release und Wartung](docs/release.md#frühere-installation-in-docker).

### Einstellungen

Domain nachträglich eintragen, oder zurück ins lokale Netz ohne HTTPS:

```bash
sudo SPACETRAVEL_DOMAIN=spiel.example.org bash /opt/spacetravel/scripts/install.sh
sudo SPACETRAVEL_DOMAIN=lokal bash /opt/spacetravel/scripts/install.sh
```

Belegt schon ein anderer Webserver Port 80 oder 443, bleibt er unverändert, und Caddy entfällt. Was dort einzutragen ist,
steht unter [Eigener Proxy](docs/release.md#eigener-proxy-und-cloudflare).

Alles Weitere steht in `/opt/spacetravel/.env`. Nach einer Änderung: `sudo systemctl restart spacetravel`.

| Variable | Bedeutung |
| --- | --- |
| `PORT`, `HOST` | Port und Adresse des Spiels (Standard `3000` und `0.0.0.0`). Danach den Installer erneut starten, damit Caddy den Port kennt. |
| `PUBLIC_APP_URL` | Adresse in Links, die das Spiel verschickt |
| `MAIL_FROM` | Absender der Mails (Standard `spiel@<Domain>`) |
| `MAIL_SMTP_URL` | Mailserver, vom Installer auf das Postfix dieses Servers gesetzt. Ein anderer: `smtps://benutzer:passwort@mail.example.org` |
| `MAIL_DKIM_KEY` | Schlüssel für die Signatur der Mails, erzeugt der Installer |
| `HTTP_PORT`, `HTTPS_PORT` | Ports von Caddy (Standard `80` und `443`). Vor der ersten Installation mit Domain als `SPACETRAVEL_HTTP_PORT` und `SPACETRAVEL_HTTPS_PORT` angeben. Für Zertifikate müssen aus dem Internet trotzdem 80 und 443 dorthin führen. |
| `SECURE_COOKIES`, `TRUST_PROXY` | setzt der Installer passend zur Domain |
| `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` | Zugang zur Datenbank. Nach einer Änderung den Installer erneut starten, er erzeugt daraus `DATABASE_URL`. |

### Betrieb

```bash
systemctl status spacetravel              # läuft es?
sudo journalctl -u spacetravel -f         # Logs
sudo systemctl restart spacetravel        # neu starten
sudo bash /opt/spacetravel/scripts/update.sh
```

Updates starten auch unter Verwaltung, Serverstatus. Sie sichern zuerst die Datenbank und bauen die neue Version neben der
laufenden; schlägt der Build fehl, läuft das Spiel unverändert weiter. Backups liegen in `/opt/spacetravel/backups/`,
kopiere sie regelmäßig an einen zweiten Ort. Zurück zu einem Backup: [Release und Wartung](docs/release.md).

### Entfernen

```bash
sudo systemctl disable --now spacetravel spacetravel-update-agent spacetravel-backup.timer
```

Programm, Einstellungen, Backups und Datenbank bleiben dabei liegen.

## Entwicklungsprinzip

Die Umsetzung erfolgt in kleinen, überprüfbaren Arbeitspaketen. Ein Arbeitspaket gilt erst nach Implementierung, automatisierten Tests, Review und Dokumentation als abgeschlossen.

## Entwicklung

Voraussetzungen, lokale Befehle und Pull-Request-Regeln stehen in [CONTRIBUTING.md](CONTRIBUTING.md). Die Repository-Struktur ist unter [docs/architecture/repository-structure.md](docs/architecture/repository-structure.md) dokumentiert. Der gemeinsame Qualitätslauf ist `npm run check`. Dieser Lauf prüft Formatierung, Linting, TypeScript, Tests und den Produktionsbuild; vor einem Push sollte er lokal erfolgreich sein.
