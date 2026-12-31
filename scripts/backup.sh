#!/usr/bin/env bash
# Backup of all game data every six hours. spacetravel-backup.timer starts it.
set -Eeuo pipefail
umask 077
# shellcheck source=scripts/lib.sh
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"
[[ "$KEEP_DAYS" =~ ^[1-9][0-9]*$ ]] || { echo "BACKUP_KEEP_DAYS ist ungültig: $KEEP_DAYS" >&2; exit 1; }
cd "$INSTALL_DIR"
mkdir -p backups
chmod 700 backups
version="$(current_release)"
backup="backups/daily-$(date -u +%Y%m%dT%H%M%SZ)-${version:0:10}.dump"
trap 'rm -f "$backup.part"' EXIT
# Only a readable backup gets its final name, and only then old ones go.
dump_database "$backup.part"
mv "$backup.part" "$backup"
find backups -maxdepth 1 -type f -name 'daily-*.dump' -mtime "+$KEEP_DAYS" -delete
echo "Backup erstellt: $backup"
