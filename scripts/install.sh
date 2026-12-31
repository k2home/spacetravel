#!/usr/bin/env bash
set -Eeuo pipefail

REPO_URL="https://github.com/k2home/spacetravel.git"
BRANCH="${SPACETRAVEL_BRANCH:-main}"
INSTALL_DIR="${SPACETRAVEL_DIR:-/opt/spacetravel}"

log() { printf '\n[SpaceTravel] %s\n' "$*"; }
fail() { printf '\n[SpaceTravel] FEHLER: %s\n' "$*" >&2; exit 1; }
trap 'fail "Installation abgebrochen (Zeile $LINENO)." ' ERR

# Newer versions of sudo no longer pass the environment on.
if [[ $EUID -ne 0 ]]; then exec sudo env SPACETRAVEL_DIR="$INSTALL_DIR" SPACETRAVEL_BRANCH="$BRANCH" bash "$0" "$@"; fi
if ! command -v curl >/dev/null || ! command -v git >/dev/null || ! command -v openssl >/dev/null; then
  command -v apt-get >/dev/null || fail "curl, git und openssl installieren; automatische Paketinstallation unterstützt Ubuntu/Debian."
  apt-get update
  apt-get install -y curl ca-certificates git openssl
fi
if ! command -v docker >/dev/null; then
  command -v apt-get >/dev/null || fail "Automatische Docker-Installation unterstützt Ubuntu/Debian; auf anderen Distributionen Docker Engine und Compose v2 installieren."
  log "Installiere Docker Engine inklusive Compose-Plugin über das offizielle Docker-Installationsskript."
  curl -fsSL https://get.docker.com | sh
fi
docker compose version >/dev/null 2>&1 || fail "Docker Compose v2 fehlt."
systemctl enable --now docker 2>/dev/null || true

if [[ -d "$INSTALL_DIR/.git" ]]; then
  git -C "$INSTALL_DIR" fetch origin "$BRANCH"
  git -C "$INSTALL_DIR" checkout "$BRANCH"
  git -C "$INSTALL_DIR" pull --ff-only origin "$BRANCH"
else
  mkdir -p "$(dirname "$INSTALL_DIR")"
  git clone --branch "$BRANCH" --depth 1 "$REPO_URL" "$INSTALL_DIR"
fi

cd "$INSTALL_DIR"
if [[ ! -f .env ]]; then
  cat > .env <<EOF
POSTGRES_DB=spacetravel
POSTGRES_USER=spacetravel
POSTGRES_PASSWORD=$(openssl rand -hex 32)
GALAXY_SEED=$(openssl rand -hex 24)
TOTP_ENCRYPTION_KEY=$(openssl rand -hex 32)
MAIL_WEBHOOK_TOKEN=$(openssl rand -hex 32)
UPDATE_AGENT_TOKEN=$(openssl rand -hex 48)
PUBLIC_APP_URL=http://localhost:3000
APP_PORT=3000
BIND_ADDRESS=0.0.0.0
SECURE_COOKIES=false
EOF
  chmod 600 .env
fi
# Upgrade existing installations without overwriting operator-managed values.
grep -q '^UPDATE_AGENT_TOKEN=' .env || printf 'UPDATE_AGENT_TOKEN=%s\n' "$(openssl rand -hex 48)" >> .env
grep -q '^SECURE_COOKIES=' .env || printf 'SECURE_COOKIES=false\n' >> .env
chmod 600 .env

log "Baue und starte Datenbank sowie Spielserver."
docker compose up -d --build
healthy=false
for _ in $(seq 1 90); do
  if curl --fail --silent http://127.0.0.1:3000/health >/dev/null; then healthy=true; break; fi
  sleep 2
done
[[ "$healthy" == true ]] || fail "Server nicht erreichbar; docker compose logs prüfen."

set -a
# shellcheck disable=SC1091
source .env
set +a
[[ "${#UPDATE_AGENT_TOKEN}" -ge 48 ]] || fail "UPDATE_AGENT_TOKEN ist ungültig."
gateway="$(docker network inspect -f '{{range .IPAM.Config}}{{.Gateway}}{{end}}' bridge)"
[[ -n "$gateway" ]] || fail "Docker-Bridge-Gateway konnte nicht ermittelt werden."

install -d -m 700 /etc/spacetravel /var/lib/spacetravel
cat > /etc/spacetravel/update-agent.env <<EOF
UPDATE_AGENT_TOKEN=$UPDATE_AGENT_TOKEN
UPDATE_AGENT_BIND=$gateway
UPDATE_AGENT_PORT=8765
SPACETRAVEL_DIR=$INSTALL_DIR
UPDATE_AGENT_STATE_DIR=/var/lib/spacetravel
EOF
chmod 600 /etc/spacetravel/update-agent.env
sed "s|/opt/spacetravel|$INSTALL_DIR|g" "$INSTALL_DIR/scripts/spacetravel-update-agent.service" > /etc/systemd/system/spacetravel-update-agent.service
systemctl daemon-reload
systemctl enable --now spacetravel-update-agent.service
systemctl is-active --quiet spacetravel-update-agent.service || fail "Update-Agent konnte nicht gestartet werden."

log "Installation erfolgreich."
log "Server: http://<SERVER-IP>:3000"
log "Ersteinrichtung: http://<SERVER-IP>:3000/setup"
log "Lege dort das erste Administratorkonto an. Der Setup-Endpunkt wird danach dauerhaft gesperrt."
log "Hinweis: SECURE_COOKIES=false ermöglicht den LAN-Betrieb über HTTP. Vor öffentlichem Betrieb HTTPS einrichten und SECURE_COOKIES=true setzen."
