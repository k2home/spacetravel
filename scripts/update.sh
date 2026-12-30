#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
INSTALL_DIR="${SPACETRAVEL_DIR:-/opt/spacetravel}"
if [[ $EUID -ne 0 ]]; then exec sudo -E bash "$0" "$@"; fi
[[ -d "$INSTALL_DIR/.git" ]] || { echo "Installation fehlt: $INSTALL_DIR" >&2; exit 1; }
cd "$INSTALL_DIR"
branch="$(git branch --show-current)"
expected_branch="${SPACETRAVEL_BRANCH:-main}"
[[ "$branch" == "$expected_branch" ]] || { echo "Unerwarteter Branch: $branch (erwartet: $expected_branch)" >&2; exit 1; }

mkdir -p backups
chmod 700 backups
backup="backups/pre-update-$(date -u +%Y%m%dT%H%M%SZ).dump"
docker compose exec -T database sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$backup"
test -s "$backup"
git fetch origin "$branch"
git pull --ff-only origin "$branch"
docker compose up -d --build
for _ in $(seq 1 30); do
  curl --fail --silent http://127.0.0.1:3000/health >/dev/null && { echo "Update erfolgreich. Backup: $backup"; exit 0; }
  sleep 2
done
echo "Update fehlgeschlagen; docker compose logs app prüfen. Backup: $backup" >&2
exit 1
