# shellcheck shell=bash
# Shared by install.sh, update.sh, backup.sh and restore.sh. Not meant to be started.
INSTALL_DIR="${SPACETRAVEL_DIR:-/opt/spacetravel}"
ENV_FILE="$INSTALL_DIR/.env"
SERVICE_USER=spacetravel
NODE_MAJOR=22
NODE_DIR="$INSTALL_DIR/.runtime/node"
POSTGRES_MAJOR=17
POSTGRES_BIN="/usr/lib/postgresql/$POSTGRES_MAJOR/bin"

# .env is read, never executed, so special characters in values are harmless.
get_env() {
  local value
  value="$(sed -n "s/^$1=//p" "$ENV_FILE" | tail -n 1)"
  if [[ "$value" =~ ^\"(.*)\"$ || "$value" =~ ^\'(.*)\'$ ]]; then value="${BASH_REMATCH[1]}"; fi
  printf '%s' "${value:-${2:-}}"
}
set_env() {
  local temp
  temp="$(mktemp "$ENV_FILE.XXXXXX")"
  grep -v "^$1=" "$ENV_FILE" > "$temp" || true
  printf '%s=%s\n' "$1" "$2" >> "$temp"
  chmod 600 "$temp"
  mv "$temp" "$ENV_FILE"
}
unset_env() { sed -i "/^$1=/d" "$ENV_FILE"; }

# --- Node.js, only for the game. Other versions on the server stay as they are.

install_node() {
  local arch sums file version temp
  case "$(uname -m)" in
    x86_64) arch=x64 ;;
    aarch64) arch=arm64 ;;
    *) echo "Nicht unterstützter Prozessor: $(uname -m)" >&2; return 1 ;;
  esac
  if ! sums="$(curl -fsSL --retry 3 "https://nodejs.org/dist/latest-v$NODE_MAJOR.x/SHASUMS256.txt")"; then
    [[ -x "$NODE_DIR/bin/node" ]] || { echo "Node.js konnte nicht geladen werden." >&2; return 1; }
    echo "nodejs.org ist nicht erreichbar, die vorhandene Version $("$NODE_DIR/bin/node" --version) bleibt." >&2
    return 0
  fi
  file="$(sed -n "s/^[0-9a-f]*  \(node-v[0-9.]*-linux-$arch\.tar\.gz\)$/\1/p" <<< "$sums")"
  version="${file#node-}"
  version="${version%%-linux*}"
  [[ -n "$file" ]] || { echo "Keine passende Version von Node.js gefunden." >&2; return 1; }
  [[ "$("$NODE_DIR/bin/node" --version 2>/dev/null || true)" != "$version" ]] || return 0
  mkdir -p "$INSTALL_DIR/.runtime"
  temp="$(mktemp -d "$INSTALL_DIR/.runtime/download.XXXXXX")"
  curl -fsSL --retry 3 -o "$temp/$file" "https://nodejs.org/dist/$version/$file" || return 1
  (cd "$temp" && grep "  $file\$" <<< "$sums" | sha256sum --check --quiet) || return 1
  mkdir "$temp/node"
  tar -xzf "$temp/$file" -C "$temp/node" --strip-components=1 --no-same-owner || return 1
  chmod 755 "$INSTALL_DIR/.runtime" "$temp/node"
  rm -rf "$NODE_DIR.old"
  [[ ! -d "$NODE_DIR" ]] || mv "$NODE_DIR" "$NODE_DIR.old"
  mv "$temp/node" "$NODE_DIR"
  rm -rf "$temp" "$NODE_DIR.old"
}

# --- Releases. Each version is built in its own folder, so a failed build never touches the running game.

current_release() { basename "$(readlink "$INSTALL_DIR/current" 2>/dev/null || true)"; }

build_release() {
  local commit target temp home
  commit="$(git -C "$INSTALL_DIR" rev-parse "$1^{commit}")" || return 1
  target="$INSTALL_DIR/releases/$commit"
  [[ ! -f "$target/.complete" ]] || return 0
  mkdir -p "$INSTALL_DIR/releases"
  chmod 755 "$INSTALL_DIR/releases"
  rm -rf "$target" "$INSTALL_DIR"/releases/build.*
  temp="$(mktemp -d "$INSTALL_DIR/releases/build.XXXXXX")"
  home="$(mktemp -d)"
  git -C "$INSTALL_DIR" archive "$commit" | tar -x -C "$temp" || return 1
  chmod 755 "$temp"
  chown -R "$SERVICE_USER:" "$temp" "$home"
  # Building runs code from packages, so it happens without root and without the secrets.
  if ! (
    umask 022
    cd "$temp"
    env -i HOME="$home" LANG=C.UTF-8 PATH="$NODE_DIR/bin:/usr/bin:/bin" \
      ${HTTPS_PROXY:+HTTPS_PROXY="$HTTPS_PROXY"} ${NODE_EXTRA_CA_CERTS:+NODE_EXTRA_CA_CERTS="$NODE_EXTRA_CA_CERTS"} \
      setpriv --reuid="$SERVICE_USER" --regid="$SERVICE_USER" --clear-groups \
      sh -c 'npm ci --no-audit --no-fund && npm run build && npm prune --omit=dev --no-audit --no-fund' < /dev/null
  ); then
    rm -rf "$temp" "$home"
    echo "Der Build ist fehlgeschlagen. Die laufende Version bleibt unverändert." >&2
    return 1
  fi
  rm -rf "$home"
  chown -R root:root "$temp"
  touch "$temp/.complete"
  mv "$temp" "$target"
}

activate_release() {
  local commit previous
  commit="$(git -C "$INSTALL_DIR" rev-parse "$1^{commit}")" || return 1
  previous="$(current_release)"
  ln -sfn "releases/$commit" "$INSTALL_DIR/current.new"
  mv -T "$INSTALL_DIR/current.new" "$INSTALL_DIR/current"
  # The previous version stays for a quick return.
  if [[ "$previous" != "$commit" ]]; then
    find "$INSTALL_DIR/releases" -mindepth 1 -maxdepth 1 ! -name "$commit" ! -name "${previous:-none}" -exec rm -rf {} +
  fi
}

# --- Server

health_url() {
  local host
  host="$(get_env HOST 0.0.0.0)"
  [[ "$host" != 0.0.0.0 && "$host" != "::" ]] || host=127.0.0.1
  printf 'http://%s:%s/health' "$host" "$(get_env PORT 3000)"
}
wait_for_server() {
  for _ in $(seq 1 60); do
    if systemctl is-active --quiet spacetravel.service && curl --fail --silent --noproxy '127.0.0.1' --max-time 5 "$(health_url)" >/dev/null; then return 0; fi
    sleep 2
  done
  journalctl -u spacetravel.service --no-pager -n 30 >&2 || true
  return 1
}

# --- Database

database_port() { pg_lsclusters --no-header | awk -v major="$POSTGRES_MAJOR" '$1 == major && $2 == "main" { print $3 }'; }
as_postgres() { (cd / && setpriv --reuid=postgres --regid=postgres --init-groups "$@"); }

# Connection of the game, without the password on any command line.
as_game() {
  PGHOST=127.0.0.1 PGPORT="$(database_port)" PGUSER="$(get_env POSTGRES_USER spacetravel)" \
    PGDATABASE="$(get_env POSTGRES_DB spacetravel)" PGPASSWORD="$(get_env POSTGRES_PASSWORD)" \
    "$POSTGRES_BIN/$1" "${@:2}"
}

create_database() {
  # Sorting and case rules come from PostgreSQL itself, so an upgrade of the system cannot change them.
  as_postgres env GAME_PASSWORD="$(get_env POSTGRES_PASSWORD)" "$POSTGRES_BIN/psql" -X -q -v ON_ERROR_STOP=1 \
    -p "$(database_port)" -d postgres -v name="$(get_env POSTGRES_DB spacetravel)" -v role="$(get_env POSTGRES_USER spacetravel)" <<'SQL'
\getenv password GAME_PASSWORD
SELECT format('CREATE ROLE %I LOGIN', :'role') WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'role') \gexec
ALTER ROLE :"role" PASSWORD :'password';
SELECT format('CREATE DATABASE %I OWNER %I TEMPLATE template0 ENCODING ''UTF8'' LOCALE ''C'' LOCALE_PROVIDER builtin BUILTIN_LOCALE ''C.UTF-8''', :'name', :'role')
  WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = :'name') \gexec
SQL
}

restore_dump() { as_game pg_restore -d "$(get_env POSTGRES_DB spacetravel)" --no-owner --no-privileges --exit-on-error "$1"; }

dump_database() { as_game pg_dump -Fc > "$1" && "$POSTGRES_BIN/pg_restore" --list "$1" >/dev/null; }

# Earlier installations ran in Docker. install.sh replaces them.
is_legacy() { [[ -f "$ENV_FILE" ]] && ! grep -q '^SPACETRAVEL_RUNTIME=systemd$' "$ENV_FILE"; }
