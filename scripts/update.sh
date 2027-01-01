#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
# shellcheck source=scripts/lib.sh
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
# Newer versions of sudo no longer pass the environment on.
if [[ $EUID -ne 0 ]]; then exec sudo env SPACETRAVEL_DIR="$INSTALL_DIR" SPACETRAVEL_BRANCH="${SPACETRAVEL_BRANCH:-main}" bash "$0" "$@"; fi
[[ -d "$INSTALL_DIR/.git" ]] || { echo "Installation fehlt: $INSTALL_DIR" >&2; exit 1; }
cd "$INSTALL_DIR"
if is_legacy; then
  echo "SpaceTravel läuft nicht mehr in Docker. Einmalig neu installieren:" >&2
  echo "  sudo bash $INSTALL_DIR/scripts/install.sh" >&2
  exit 1
fi

if [[ "${1:-}" != "--deploy" ]]; then
  branch="$(git branch --show-current)"
  expected_branch="${SPACETRAVEL_BRANCH:-main}"
  [[ "$branch" == "$expected_branch" ]] || { echo "Unerwarteter Branch: $branch (erwartet: $expected_branch)" >&2; exit 1; }
  mkdir -p backups
  chmod 700 backups
  previous="$(current_release)"
  # The name tells which version of the application fits the backup.
  backup="backups/pre-update-$(date -u +%Y%m%dT%H%M%SZ)-${previous:0:10}.dump"
  dump_database "$backup"
  (umask 022; git pull --ff-only origin "$branch")
  # The new version knows best how it is built.
  exec bash "$INSTALL_DIR/scripts/update.sh" --deploy "$backup" "$previous"
fi

backup="$2"
previous="$3"
install_node
build_release HEAD
# The update agent may only write to the folders of the game, so systemd installs Postfix on its behalf.
if ! systemd-run --quiet --wait --collect --pipe --setenv=SPACETRAVEL_DIR="$INSTALL_DIR" \
  /bin/bash "$INSTALL_DIR/scripts/mail.sh" < /dev/null; then
  echo "Der Mailversand ließ sich nicht einrichten, das Update geht weiter. Erneut versuchen: sudo bash $INSTALL_DIR/scripts/mail.sh" >&2
fi
activate_release HEAD
systemctl restart spacetravel.service || true
# The agent starts this script, so it can only switch to its own new version afterwards.
systemd-run --quiet --collect --on-active=15 /bin/systemctl try-restart spacetravel-update-agent.service || true
wait_for_server && { echo "Update erfolgreich. Backup: $backup"; exit 0; }
echo "Update fehlgeschlagen; journalctl -u spacetravel prüfen. Backup: $backup" >&2
echo "Zurück zur vorherigen Version: sudo bash scripts/restore.sh --confirm $backup $previous" >&2
exit 1
