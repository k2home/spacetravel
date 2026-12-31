# SpaceTravel

SpaceTravel ist ein browserbasiertes Multiplayer-Sandbox-Spiel im Science-Fiction-Setting.

## Projektübersicht

- [**Implementation Dashboard öffnen**](https://k2home.github.io/spacetravel/implementation-dashboard.html) – Phasen, Arbeitspakete und Umsetzungsfortschritt verfolgen.
- [Roadmap](roadmap.md) – verbindliche Produkt- und Technikentscheidungen sowie fachliche Anforderungen.
- [Browser-Client](docs/client-architecture.md) – Clientstruktur, Routing, lokale Entwicklung und Build.
- [Backend-Laufzeit](docs/backend-runtime.md) – Serverstart, Endpunkte, Middleware und Produktionsgrenzen.
- [Persistenz und Datenbetrieb](docs/persistence.md) – PostgreSQL, Migrationen, Transaktionen, Backups und Diagnose.
- [Benutzerkonten und Sitzungen](docs/accounts-and-sessions.md) – Einladungen, Anmeldung, Rollen, 2FA, Passwort-Reset und Sitzungsbetrieb.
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

SpaceTravel can be installed on a fresh Ubuntu or Debian server with Docker Engine and the Docker Compose v2 plugin. The installer installs missing prerequisites, creates protected secrets, starts PostgreSQL and the application, and registers the host update agent as a systemd service.

### Voraussetzungen

- Ubuntu or Debian server with internet access and a working DNS configuration.
- A user with `sudo` privileges (the installer requests root privileges).
- At least 2 GB RAM and sufficient disk space for Docker images and PostgreSQL data.
- TCP port **3000** reachable from the client computers on the local network. The update agent uses the Docker bridge gateway on port 8765 and does not need to be exposed to the LAN.

### Installation

Run the following command on the server:

```bash
curl -fsSL https://raw.githubusercontent.com/k2home/spacetravel/main/scripts/install.sh | sudo bash
```

The installer:

1. Installs `curl`, `git`, `openssl` and Docker Engine (if missing).
2. Clones the `main` branch into `/opt/spacetravel` (or updates an existing checkout).
3. Creates `/opt/spacetravel/.env` with cryptographically random database, world, TOTP and update-agent secrets. The file is restricted to the root user (`0600`).
4. Builds and starts the app and PostgreSQL using Docker Compose.
5. Waits for the health endpoint and installs/enables the token-protected update agent through systemd.
6. Sets up a database backup every six hours (`spacetravel-backup.timer`).

Its only question is the domain. Leave it empty for a server in the local network. For unattended installations pass it as `SPACETRAVEL_DOMAIN`.

When the script finishes, open the following address from a computer on the same network:

```text
http://<SERVER-IP>:3000/setup
```

Replace `<SERVER-IP>` with the server's LAN IP address. The setup wizard creates the first administrator account. The first-admin endpoint is automatically disabled once an account exists; no installation password or setup secret is required. After setup, sign in through the application.

### Firewall and network

Allow inbound TCP port **3000** from the trusted LAN (for example with UFW):

```bash
sudo ufw allow from 192.168.1.0/24 to any port 3000 proto tcp
```

Adjust the subnet to match your LAN. Do not expose the update-agent port 8765 publicly. The installer binds that agent to the Docker bridge gateway and authenticates requests with a randomly generated bearer token.

### Configuration

The installer creates `.env` automatically. Do not commit or share this file. To edit configuration:

```bash
cd /opt/spacetravel
sudoedit .env
```

Useful settings:

| Variable | Purpose |
| --- | --- |
| `APP_PORT` | Host port for the web app (default `3000`). |
| `BIND_ADDRESS` | Host bind address (default `0.0.0.0`). |
| `PUBLIC_APP_URL` | Public base URL used when generating links. |
| `MAIL_WEBHOOK_URL` | Mail delivery webhook endpoint. Configure a real reachable provider before using email-based account recovery/invitations. |
| `MAIL_WEBHOOK_TOKEN` | Bearer token for the mail webhook. |
| `HTTP_PORT`, `HTTPS_PORT` | Host ports of the HTTPS proxy (default `80` and `443`). Certificates need the default ports to be reachable from the internet. |
| `SPACETRAVEL_DOMAIN`, `COMPOSE_PROFILES`, `TRUST_PROXY` | Set by the installer when a domain is given, see below. |
| `SECURE_COOKIES` | Keep `false` for initial LAN access over HTTP. Set to `true` when HTTPS is correctly configured. |

After changing environment settings, recreate the app container:

```bash
cd /opt/spacetravel
sudo docker compose up -d --build
```

### Updates and operations

Administrators can start an update from the application administration area. The host update agent runs the fixed update script, creates a PostgreSQL backup under `/opt/spacetravel/backups/`, fast-forwards the configured Git branch, rebuilds the containers and checks server health. The update agent does not accept arbitrary shell commands.

For manual maintenance:

```bash
cd /opt/spacetravel
sudo docker compose ps
sudo docker compose logs -f app
sudo docker compose logs -f database
sudo docker compose restart
```

The update script can also be run directly:

```bash
cd /opt/spacetravel
sudo bash scripts/update.sh
```

To return to a backup, and if needed to the matching earlier version, see [Release und Wartung](docs/release.md) (`scripts/restore.sh`).

Backups are stored in `/opt/spacetravel/backups/`; copy them to separate storage regularly. The PostgreSQL Docker volume persists across ordinary container rebuilds. **Do not use** `docker compose down -v` on a production installation because it deletes the database volume.

### HTTPS and production exposure

The initial setup is intended for a trusted LAN and uses HTTP with `SECURE_COOKIES=false`. To expose SpaceTravel to the internet, point a domain to the server, open TCP ports 80 and 443 and enter the domain during the installation, or add it later:

```bash
cd /opt/spacetravel
sudo SPACETRAVEL_DOMAIN=game.example.org bash scripts/install.sh
```

This starts the bundled Caddy proxy, which obtains and renews the certificate, and sets `PUBLIC_APP_URL`, `SECURE_COOKIES`, `TRUST_PROXY` and `BIND_ADDRESS`. Port 3000 is then only reachable on the server itself. If you use a proxy of your own, set these values yourself and forward WebSocket upgrades for `/api/live`; without them the game falls back to polling. Set `TRUST_PROXY=true` only if the proxy sets `X-Forwarded-For` itself and is the only way to the server. Restrict access to the server and keep the `.env` file and database backups private.

### Uninstall

To stop and remove the containers while preserving the database volume:

```bash
cd /opt/spacetravel
sudo docker compose down
```

This does not delete the checkout, `.env`, backups or PostgreSQL volume. Removing the volume is destructive and should only be done intentionally after a verified backup.

## Entwicklungsprinzip

Die Umsetzung erfolgt in kleinen, überprüfbaren Arbeitspaketen. Ein Arbeitspaket gilt erst nach Implementierung, automatisierten Tests, Review und Dokumentation als abgeschlossen.

## Entwicklung

Voraussetzungen, lokale Befehle und Pull-Request-Regeln stehen in [CONTRIBUTING.md](CONTRIBUTING.md). Die Repository-Struktur ist unter [docs/architecture/repository-structure.md](docs/architecture/repository-structure.md) dokumentiert. Der gemeinsame Qualitätslauf ist `npm run check`. Dieser Lauf prüft Formatierung, Linting, TypeScript, Tests und den Produktionsbuild; vor einem Push sollte er lokal erfolgreich sein.
