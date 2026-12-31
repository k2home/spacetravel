#!/usr/bin/env bash
# Replaces the database with a backup, and on request the application with an earlier version.
set -Eeuo pipefail
umask 077
usage() {
  echo "Aufruf: restore.sh --confirm <backup.dump> [Commit]" >&2
  echo "Ersetzt alle Spieldaten durch das Backup. Der aktuelle Stand wird vorher gesichert." >&2
  exit 2
}
[[ "${1:-}" == "--confirm" && -n "${2:-}" ]] || usage
INSTALL_DIR="${SPACETRAVEL_DIR:-/opt/spacetravel}"
# Newer versions of sudo no longer pass the environment on.
if [[ $EUID -ne 0 && ! -w "$INSTALL_DIR" ]]; then exec sudo env SPACETRAVEL_DIR="$INSTALL_DIR" bash "$0" "$@"; fi
[[ -r "$2" ]] || { echo "Backup nicht lesbar: $2" >&2; exit 1; }
backup="$(realpath "$2")"
taken="$(stat -c %Y "$backup")"
SECONDS=0
commit="${3:-}"
cd "$INSTALL_DIR"
if [[ -n "$commit" ]]; then
  git rev-parse --verify --quiet "$commit^{commit}" >/dev/null || { echo "Unbekannter Commit: $commit" >&2; exit 1; }
fi

in_database() { docker compose exec -T database sh -c "$1"; }

# A damaged file must be noticed before anything is replaced.
in_database 'pg_restore --list' < "$backup" >/dev/null || { echo "Backup ist beschädigt: $backup" >&2; exit 1; }

docker compose stop app
mkdir -p backups
chmod 700 backups
current="backups/pre-restore-$(date -u +%Y%m%dT%H%M%SZ).dump"
in_database 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$current"
test -s "$current"
echo "Aktueller Stand gesichert: $current"

# Accounts deleted since the backup must not come back.
deletions="$(mktemp)"
trap 'rm -f "$deletions"' EXIT
in_database 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -qc "COPY account_deletions TO STDOUT"' > "$deletions" 2>/dev/null || : > "$deletions"
keep_deletions() {
  [[ -s "$deletions" ]] || return 0
  in_database 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -q -1 -c "CREATE TEMP TABLE kept (LIKE account_deletions)" -c "COPY kept FROM STDIN" -c "INSERT INTO account_deletions SELECT * FROM kept ON CONFLICT (account_id) DO UPDATE SET completed_at = excluded.completed_at"' < "$deletions" \
    || echo "Achtung: Kontolöschungen seit dem Backup fehlen, siehe docs/security.md." >&2
}

report() {
  echo "Wiederherstellung erfolgreich."
  echo "Dauer: $SECONDS Sekunden. Stand der Daten: $(date -u -d "@$taken" +%Y-%m-%dT%H:%M:%SZ), $(( ($(date +%s) - taken) / 3600 )) Stunden alt."
}

in_database 'dropdb -U "$POSTGRES_USER" --force --if-exists "$POSTGRES_DB" && createdb -U "$POSTGRES_USER" "$POSTGRES_DB"'
in_database 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner --exit-on-error' < "$backup"
[[ -z "$commit" ]] || git checkout --detach "$commit"
docker compose up -d --build app
for _ in $(seq 1 30); do
  curl --fail --silent "http://$(docker compose port app 3000 2>/dev/null)/health" >/dev/null && { keep_deletions; report; exit 0; }
  sleep 2
done
echo "Der Server startet nicht; docker compose logs app prüfen. Vorheriger Stand: $current" >&2
exit 1
