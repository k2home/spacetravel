#!/usr/bin/env bash
set -Eeuo pipefail

REPO_URL="https://github.com/k2home/spacetravel.git"
BRANCH="phase-6/client-foundation"
INSTALL_DIR="${SPACETRAVEL_DIR:-/opt/spacetravel}"

log() { printf '\n[SpaceTravel] %s\n' "$*"; }
fail() { printf '\n[SpaceTravel] FEHLER: %s\n' "$*" >&2; exit 1; }
trap 'fail "Installation abgebrochen (Zeile $LINENO)."' ERR

if [[ $EUID -ne 0 ]]; then exec sudo -E bash "$0" "$@"; fi
if ! command -v curl >/dev/null || ! command -v git >/dev/null || ! command -v openssl >/dev/null; then
  if command -v apt-get >/dev/null; then
    apt-get update
    apt-get install -y curl ca-certificates git openssl
  else
    fail "curl, git und openssl installieren; erneut starten."
  fi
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
  git clone --branch "$BRANCH" --depth 1 https://github.com/k2home/spacetravel.git "$INSTALL_DIR"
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
PUBLIC_APP_URL=http://localhost:3000
APP_PORT=3000
BIND_ADDRESS=0.0.0.0
EOF
  chmod 600 .env
fi

docker compose up -d --build
for _ in $(seq 1 30); do
  curl --fail --silent http://127.0.0.1:3000/health >/dev/null && break
  sleep 2
done
curl --fail http://127.0.0.1:3000/health >/dev/null || fail "Server nicht erreichbar; docker compose logs prüfen."
log "Server läuft unter http://<SERVER-IP>:3000"
log "ACHTUNG: Browser-Setup-Wizard/Adminanlage ist noch nicht enthalten."
