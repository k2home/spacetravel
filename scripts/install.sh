#!/usr/bin/env bash
# Installs SpaceTravel as a systemd service with its own Node.js and PostgreSQL. Safe to run again:
# settings and game data stay. An earlier installation in Docker is switched off and replaced.
set -Eeuo pipefail

REPO_URL="https://github.com/k2home/spacetravel.git"
BRANCH="${SPACETRAVEL_BRANCH:-main}"
DOMAIN="${SPACETRAVEL_DOMAIN:-}"
PROXY="${SPACETRAVEL_PROXY:-}"
HTTP_PORT="${SPACETRAVEL_HTTP_PORT:-}"
HTTPS_PORT="${SPACETRAVEL_HTTPS_PORT:-}"
INSTALL_DIR="${SPACETRAVEL_DIR:-/opt/spacetravel}"

log() { printf '\n[SpaceTravel] %s\n' "$*"; }
fail() { printf '\n[SpaceTravel] FEHLER: %s\n' "$*" >&2; exit 1; }

port_owner() { ss -H -ltnp "sport = :$1" | sed -n 's/.*users:(("\([^"]*\)".*/\1/p' | sort -u | paste -sd ' '; }

install_packages() {
  export DEBIAN_FRONTEND=noninteractive NEEDRESTART_SUSPEND=1
  local missing=()
  for package in curl ca-certificates git openssl python3 iproute2 postgresql-common; do
    [[ "$(dpkg-query -W -f '${Status}' "$package" 2>/dev/null || true)" == *"ok installed" ]] || missing+=("$package")
  done
  if [[ ${#missing[@]} -gt 0 ]]; then
    apt-get update
    apt-get install -y "${missing[@]}"
  fi
  if [[ ! -x /usr/lib/postgresql/17/bin/postgres ]]; then
    # Not every distribution has this version, the PostgreSQL project offers it for all of them.
    if ! grep -q 'Candidate: [0-9]' <<< "$(apt-cache policy postgresql-17)"; then
      /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y
    fi
    apt-get install -y postgresql-17
  fi
}

ask_domain() {
  # The only question. An earlier installation has answered it already. Without a terminal, for example in automation, SPACETRAVEL_DOMAIN answers it.
  if [[ -z "$DOMAIN" && ! -f "$INSTALL_DIR/.env" ]] && { exec 3<>/dev/tty; } 2>/dev/null; then
    printf '\n[SpaceTravel] Domain für den Betrieb im Internet, z. B. spiel.example.org.\n' >&3
    printf 'Sie muss bereits auf diesen Server zeigen.\n' >&3
    printf 'Leer lassen für den Betrieb im lokalen Netz ohne HTTPS: ' >&3
    read -r DOMAIN <&3 || DOMAIN=""
    exec 3>&-
  fi
  DOMAIN="${DOMAIN,,}"
  [[ -z "$DOMAIN" || "$DOMAIN" == lokal || "$DOMAIN" =~ ^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$ ]] || fail "Ungültige Domain: $DOMAIN"
  [[ -z "$PROXY" || "$PROXY" == eigener || "$PROXY" == mitgeliefert ]] || fail "SPACETRAVEL_PROXY ist eigener oder mitgeliefert, nicht: $PROXY"
  [[ "$HTTP_PORT$HTTPS_PORT" =~ ^[0-9]*$ ]] || fail "Ungültiger Port: $HTTP_PORT $HTTPS_PORT"
}

load_program() {
  if [[ -d "$INSTALL_DIR/.git" ]]; then
    git -C "$INSTALL_DIR" fetch origin "$BRANCH"
    git -C "$INSTALL_DIR" checkout "$BRANCH"
    git -C "$INSTALL_DIR" pull --ff-only origin "$BRANCH"
  else
    mkdir -p "$(dirname "$INSTALL_DIR")"
    git clone --branch "$BRANCH" --depth 1 "$REPO_URL" "$INSTALL_DIR"
  fi
  chmod 755 "$INSTALL_DIR"
}

write_settings() {
  if [[ ! -f "$ENV_FILE" ]]; then
    (umask 077; cat > "$ENV_FILE" <<SETTINGS
SPACETRAVEL_RUNTIME=systemd
POSTGRES_DB=spacetravel
POSTGRES_USER=spacetravel
POSTGRES_PASSWORD=$(openssl rand -hex 32)
GALAXY_SEED=$(openssl rand -hex 24)
TOTP_ENCRYPTION_KEY=$(openssl rand -hex 32)
UPDATE_AGENT_TOKEN=$(openssl rand -hex 48)
PUBLIC_APP_URL=http://localhost:3000
HOST=0.0.0.0
PORT=3000
SECURE_COOKIES=false
SETTINGS
    )
  fi
  chmod 600 "$ENV_FILE"
  set_env NODE_ENV production
  set_env UPDATE_AGENT_URL http://127.0.0.1:8765
  [[ "$(get_env UPDATE_AGENT_TOKEN | wc -c)" -ge 48 ]] || fail "UPDATE_AGENT_TOKEN ist ungültig."
}

write_database_url() {
  local url
  # shellcheck disable=SC2016
  url="$(DB_USER="$(get_env POSTGRES_USER spacetravel)" DB_PASSWORD="$(get_env POSTGRES_PASSWORD)" DB_NAME="$(get_env POSTGRES_DB spacetravel)" DB_PORT="$(database_port)" \
    "$NODE_DIR/bin/node" -p 'const { DB_USER, DB_PASSWORD, DB_NAME, DB_PORT } = process.env, e = encodeURIComponent; `postgres://${e(DB_USER)}:${e(DB_PASSWORD)}@127.0.0.1:${DB_PORT}/${e(DB_NAME)}`')"
  set_env DATABASE_URL "$url"
}

start_cluster() {
  [[ -n "$(database_port)" ]] || pg_createcluster 17 main
  systemctl enable postgresql.service
  systemctl start postgresql@17-main.service
  for _ in $(seq 1 30); do
    "$POSTGRES_BIN/pg_isready" -q -h 127.0.0.1 -p "$(database_port)" && return 0
    sleep 1
  done
  fail "PostgreSQL startet nicht; journalctl -u postgresql@17-main prüfen."
}

# The old containers, their database volume and settings stay, but nothing starts them again.
retire_docker() {
  local containers
  is_legacy || return 0
  log "Schalte die bisherige Installation in Docker ab. Sie wird durch eine neue ersetzt, ihr Volume bleibt liegen."
  if command -v docker >/dev/null; then
    containers="$(docker ps -aq --filter "label=com.docker.compose.project.working_dir=$INSTALL_DIR")"
    if [[ -n "$containers" ]]; then
      # shellcheck disable=SC2086
      docker update --restart=no $containers >/dev/null
      # shellcheck disable=SC2086
      docker stop $containers >/dev/null
    fi
  fi
  [[ -n "$DOMAIN" ]] || DOMAIN="$(get_env SPACETRAVEL_DOMAIN)"
  mv "$ENV_FILE" "$INSTALL_DIR/.env.docker"
}

remove_site() {
  [[ -f /etc/caddy/spacetravel.caddy ]] || return 0
  rm -f /etc/caddy/spacetravel.caddy
  sed -i '\|^import /etc/caddy/spacetravel.caddy$|d' /etc/caddy/Caddyfile
  systemctl reload caddy.service || true
}

install_caddy() {
  if ! command -v caddy >/dev/null; then
    install -d -m 755 /etc/apt/keyrings
    curl -fsSL https://dl.cloudsmith.io/public/caddy/stable/gpg.key -o /etc/apt/keyrings/caddy.asc
    chmod 644 /etc/apt/keyrings/caddy.asc
    echo "deb [signed-by=/etc/apt/keyrings/caddy.asc] https://dl.cloudsmith.io/public/caddy/stable/deb/debian any-version main" > /etc/apt/sources.list.d/caddy.list
    apt-get update
    apt-get install -y caddy
    printf '{\n\thttp_port %s\n\thttps_port %s\n}\n' "$(get_env HTTP_PORT 80)" "$(get_env HTTPS_PORT 443)" > /etc/caddy/Caddyfile
  fi
  sed "s|DOMAIN|$1|g; s|PORT|$(get_env PORT 3000)|g" "$INSTALL_DIR/scripts/spacetravel.caddy" > /etc/caddy/spacetravel.caddy
  # Other sites of the same Caddy stay as they are.
  grep -qxF 'import /etc/caddy/spacetravel.caddy' /etc/caddy/Caddyfile || echo 'import /etc/caddy/spacetravel.caddy' >> /etc/caddy/Caddyfile
  chmod 644 /etc/caddy/spacetravel.caddy
  caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1 || fail "Die Konfiguration von Caddy ist ungültig: caddy validate --config /etc/caddy/Caddyfile"
  systemctl enable caddy.service
  systemctl reload-or-restart caddy.service
}

# Decides who answers for the domain. Runs after the old containers have released their ports.
configure_access() {
  local domain busy=""
  if [[ "$DOMAIN" == lokal ]]; then
    remove_site
    unset_env SPACETRAVEL_DOMAIN
    unset_env SPACETRAVEL_PROXY
    set_env PUBLIC_APP_URL "http://localhost:$(get_env PORT 3000)"
    set_env SECURE_COOKIES false
    set_env TRUST_PROXY false
    set_env HOST 0.0.0.0
    return 0
  fi
  [[ -z "$DOMAIN" ]] || set_env SPACETRAVEL_DOMAIN "$DOMAIN"
  [[ -z "$PROXY" ]] || set_env SPACETRAVEL_PROXY "$PROXY"
  [[ -z "$HTTP_PORT" ]] || set_env HTTP_PORT "$HTTP_PORT"
  [[ -z "$HTTPS_PORT" ]] || set_env HTTPS_PORT "$HTTPS_PORT"
  domain="$(get_env SPACETRAVEL_DOMAIN)"
  [[ -n "$domain" ]] || return 0
  set_env PUBLIC_APP_URL "https://$domain"
  set_env SECURE_COOKIES true
  set_env TRUST_PROXY true
  busy="$(printf '%s %s' "$(port_owner "$(get_env HTTP_PORT 80)")" "$(port_owner "$(get_env HTTPS_PORT 443)")" | tr ' ' '\n' | { grep -vx caddy || true; } | sort -u | paste -sd ' ' | sed 's/^ *//')"
  if [[ "$(get_env SPACETRAVEL_PROXY)" == eigener || -n "$busy" ]]; then
    remove_site
    own_proxy="${busy:-eigener Proxy}"
    # A proxy on another machine or in a container cannot reach 127.0.0.1 of this server.
    if [[ "$(get_env SPACETRAVEL_PROXY)" == eigener || "$busy" == *docker-proxy* ]]; then set_env HOST 0.0.0.0; else set_env HOST 127.0.0.1; fi
  else
    # Only the proxy is reachable from outside, so its word about the address of a visitor counts.
    set_env HOST 127.0.0.1
    install_caddy "$domain"
  fi
}
own_proxy=""

install_services() {
  local unit
  install -d -m 700 /etc/spacetravel /var/lib/spacetravel
  (umask 077; cat > /etc/spacetravel/update-agent.env <<SETTINGS
UPDATE_AGENT_TOKEN=$(get_env UPDATE_AGENT_TOKEN)
UPDATE_AGENT_BIND=127.0.0.1
UPDATE_AGENT_PORT=8765
SPACETRAVEL_DIR=$INSTALL_DIR
SPACETRAVEL_BRANCH=$BRANCH
UPDATE_AGENT_STATE_DIR=/var/lib/spacetravel
SETTINGS
  )
  for unit in spacetravel.service spacetravel-update-agent.service spacetravel-backup.service spacetravel-backup.timer; do
    sed "s|/opt/spacetravel|$INSTALL_DIR|g" "$INSTALL_DIR/scripts/$unit" > "/etc/systemd/system/$unit"
  done
  systemctl daemon-reload
}

start_services() {
  local owner
  systemctl stop spacetravel.service 2>/dev/null || true
  owner="$(port_owner "$(get_env PORT 3000)")"
  [[ -z "$owner" ]] || fail "Port $(get_env PORT 3000) ist bereits belegt von: $owner. Einen anderen PORT in $ENV_FILE eintragen und erneut starten."
  systemctl enable --now spacetravel.service || true
  wait_for_server || fail "Der Server startet nicht; journalctl -u spacetravel prüfen."
}

report() {
  local port domain address
  port="$(get_env PORT 3000)"
  domain="$(get_env SPACETRAVEL_DOMAIN)"
  log "Installation erfolgreich. Backups alle sechs Stunden: $INSTALL_DIR/backups. Kopiere sie regelmäßig an einen zweiten Ort."
  if [[ -n "$domain" ]]; then
    log "Spiel: https://$domain   Ersteinrichtung: https://$domain/setup"
    if [[ -n "$own_proxy" ]]; then
      log "Port $(get_env HTTP_PORT 80) oder $(get_env HTTPS_PORT 443) gehört bereits: $own_proxy. Richte dort die Weiterleitung von https://$domain auf Port $port dieses Servers ein. Beispiele: $INSTALL_DIR/docs/release.md"
    else
      log "Port $(get_env HTTP_PORT 80) und $(get_env HTTPS_PORT 443) müssen aus dem Internet erreichbar sein. Port $port ist absichtlich nur auf dem Server selbst erreichbar."
      log "Das Zertifikat kommt beim ersten Aufruf. Bei Fehlern: journalctl -u caddy"
    fi
    log "Doch nur im lokalen Netz ohne HTTPS: sudo SPACETRAVEL_DOMAIN=lokal bash $INSTALL_DIR/scripts/install.sh"
  else
    address="$(hostname -I | awk '{ print $1 }')"
    log "Spiel: http://${address:-<SERVER-IP>}:$port   Ersteinrichtung: http://${address:-<SERVER-IP>}:$port/setup"
  fi
  if command -v ufw >/dev/null && [[ "$(ufw status)" == *"Status: active"* ]]; then
    if [[ -n "$domain" && -z "$own_proxy" ]]; then log "Die Firewall ist aktiv. Falls noch nicht geschehen: sudo ufw allow $(get_env HTTP_PORT 80),$(get_env HTTPS_PORT 443)/tcp"
    elif [[ "$(get_env HOST)" == 0.0.0.0 ]]; then log "Die Firewall ist aktiv. Falls noch nicht geschehen: sudo ufw allow $port/tcp"; fi
  fi
  log "Bei einer neuen Installation sofort das erste Administratorkonto anlegen. Danach ist die Ersteinrichtung gesperrt."
}

main() {
  # Newer versions of sudo no longer pass the environment on.
  if [[ $EUID -ne 0 ]]; then
    [[ -f "$0" ]] || fail "Bitte mit sudo starten."
    exec sudo env SPACETRAVEL_DIR="$INSTALL_DIR" SPACETRAVEL_BRANCH="$BRANCH" SPACETRAVEL_DOMAIN="$DOMAIN" SPACETRAVEL_PROXY="$PROXY" SPACETRAVEL_HTTP_PORT="$HTTP_PORT" SPACETRAVEL_HTTPS_PORT="$HTTPS_PORT" bash "$0" "$@"
  fi
  umask 022
  trap 'fail "Installation abgebrochen (Zeile $LINENO)."' ERR
  command -v apt-get >/dev/null || fail "Der Installer unterstützt Ubuntu und Debian."
  [[ -d /run/systemd/system ]] || fail "systemd wird benötigt."
  ask_domain
  log "Installiere PostgreSQL und Hilfsprogramme."
  install_packages < /dev/null
  load_program
  # shellcheck source=scripts/lib.sh
  source "$INSTALL_DIR/scripts/lib.sh"
  id "$SERVICE_USER" >/dev/null 2>&1 || useradd --system --user-group --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin "$SERVICE_USER"
  retire_docker
  write_settings
  log "Baue das Spiel. Das dauert einige Minuten."
  install_node
  build_release HEAD
  start_cluster
  create_database
  write_database_url
  configure_access < /dev/null
  bash "$INSTALL_DIR/scripts/mail.sh" < /dev/null || log "Der Mailversand ließ sich nicht einrichten. Das Spiel läuft trotzdem, Einladungen kommen aber nicht an. Erneut versuchen: sudo bash $INSTALL_DIR/scripts/mail.sh"
  install_services
  activate_release HEAD
  start_services
  systemctl enable spacetravel-update-agent.service spacetravel-backup.timer
  systemctl restart spacetravel-update-agent.service spacetravel-backup.timer
  systemctl is-active --quiet spacetravel-update-agent.service || fail "Update-Agent konnte nicht gestartet werden."
  report
}

# Everything is read before anything runs, so the script also works through a pipe.
main "$@"
