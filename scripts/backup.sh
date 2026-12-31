#!/usr/bin/env bash
# Backup of all game data every six hours. spacetravel-backup.timer starts it.
set -Eeuo pipefail
umask 077
INSTALL_DIR="${SPACETRAVEL_DIR:-/opt/spacetravel}"
KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"
[[ "$KEEP_DAYS" =~ ^[1-9][0-9]*$ ]] || { echo "BACKUP_KEEP_DAYS ist ungültig: $KEEP_DAYS" >&2; exit 1; }
cd "$INSTALL_DIR"
mkdir -p backups
chmod 700 backups
backup="backups/daily-$(date -u +%Y%m%dT%H%M%SZ)-$(git rev-parse --short HEAD).dump"
trap 'rm -f "$backup.part"' EXIT
docker compose exec -T database sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$backup.part"
# Only a readable backup gets its final name, and only then old ones go.
docker compose exec -T database sh -c 'pg_restore --list' < "$backup.part" >/dev/null
mv "$backup.part" "$backup"
find backups -maxdepth 1 -type f -name 'daily-*.dump' -mtime "+$KEEP_DAYS" -delete
echo "Backup erstellt: $backup"
