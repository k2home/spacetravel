#!/usr/bin/env bash
# Replaces the database with a backup, and on request the application with an earlier version.
set -Eeuo pipefail
umask 077
# shellcheck source=scripts/lib.sh
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
usage() {
  echo "Aufruf: restore.sh --confirm <backup.dump> [Commit]" >&2
  echo "Ersetzt alle Spieldaten durch das Backup. Der aktuelle Stand wird vorher gesichert." >&2
  exit 2
}
[[ "${1:-}" == "--confirm" && -n "${2:-}" ]] || usage
# Newer versions of sudo no longer pass the environment on.
if [[ $EUID -ne 0 ]]; then exec sudo env SPACETRAVEL_DIR="$INSTALL_DIR" bash "$0" "$@"; fi
if is_legacy; then
  echo "SpaceTravel läuft nicht mehr in Docker. Zuerst neu installieren: sudo bash $INSTALL_DIR/scripts/install.sh" >&2
  exit 1
fi
[[ -r "$2" ]] || { echo "Backup nicht lesbar: $2" >&2; exit 1; }
backup="$(realpath "$2")"
taken="$(stat -c %Y "$backup")"
SECONDS=0
commit="${3:-}"
cd "$INSTALL_DIR"

# A damaged file or a broken build must be noticed before anything is replaced.
"$POSTGRES_BIN/pg_restore" --list "$backup" >/dev/null || { echo "Backup ist beschädigt: $backup" >&2; exit 1; }
if [[ -n "$commit" ]]; then
  git rev-parse --verify --quiet "$commit^{commit}" >/dev/null || { echo "Unbekannter Commit: $commit" >&2; exit 1; }
  build_release "$commit"
fi

systemctl stop spacetravel.service
mkdir -p backups
chmod 700 backups
current="backups/pre-restore-$(date -u +%Y%m%dT%H%M%SZ).dump"
dump_database "$current"
echo "Aktueller Stand gesichert: $current"

# Accounts deleted since the backup must not come back.
deletions="$(mktemp)"
trap 'rm -f "$deletions"' EXIT
as_game psql -X -v ON_ERROR_STOP=1 -qc "COPY account_deletions TO STDOUT" > "$deletions" 2>/dev/null || : > "$deletions"
keep_deletions() {
  [[ -s "$deletions" ]] || return 0
  as_game psql -X -v ON_ERROR_STOP=1 -q -1 \
    -c "CREATE TEMP TABLE kept (LIKE account_deletions)" \
    -c "COPY kept FROM STDIN" \
    -c "INSERT INTO account_deletions SELECT * FROM kept ON CONFLICT (account_id) DO UPDATE SET completed_at = excluded.completed_at" < "$deletions" \
    || echo "Achtung: Kontolöschungen seit dem Backup fehlen, siehe docs/security.md." >&2
}

as_postgres "$POSTGRES_BIN/dropdb" -p "$(database_port)" --force --if-exists "$(get_env POSTGRES_DB spacetravel)"
create_database
restore_dump "$backup"
[[ -z "$commit" ]] || activate_release "$commit"
systemctl start spacetravel.service || true
if wait_for_server; then
  keep_deletions
  echo "Wiederherstellung erfolgreich."
  echo "Dauer: $SECONDS Sekunden. Stand der Daten: $(date -u -d "@$taken" +%Y-%m-%dT%H:%M:%SZ), $(( ($(date +%s) - taken) / 3600 )) Stunden alt."
  exit 0
fi
echo "Der Server startet nicht; journalctl -u spacetravel prüfen. Vorheriger Stand: $current" >&2
exit 1
