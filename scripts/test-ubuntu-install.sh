#!/usr/bin/env bash
set -Eeuo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
INSTALL_DIR="${SPACETRAVEL_DIR:-/opt/spacetravel-ci-test}"
export SPACETRAVEL_DIR="$INSTALL_DIR"
# The installer clones from GitHub, so a pull request tests its own branch.
export SPACETRAVEL_BRANCH="${SPACETRAVEL_BRANCH:-${GITHUB_HEAD_REF:-main}}"

cleanup() {
  systemctl disable --now spacetravel-update-agent.service spacetravel-backup.timer >/dev/null 2>&1 || true
  rm -f /etc/systemd/system/spacetravel-backup.service /etc/systemd/system/spacetravel-backup.timer
  rm -f /etc/systemd/system/spacetravel-update-agent.service /etc/spacetravel/update-agent.env
  systemctl daemon-reload >/dev/null 2>&1 || true
  if [[ -f "$INSTALL_DIR/compose.yaml" ]]; then
    (cd "$INSTALL_DIR" && docker compose down --volumes --remove-orphans) || true
  fi
  rm -rf "$INSTALL_DIR" /var/lib/spacetravel
}
trap cleanup EXIT

if [[ $EUID -ne 0 ]]; then
  exec sudo -E env SPACETRAVEL_DIR="$INSTALL_DIR" SPACETRAVEL_BRANCH="$SPACETRAVEL_BRANCH" bash "$0"
fi
command -v systemctl >/dev/null || {
  echo "systemd is required for the Ubuntu installer integration test." >&2
  exit 1
}

bash "$SCRIPT_DIR/install.sh"
systemctl is-active --quiet spacetravel-update-agent.service
cd "$INSTALL_DIR"
systemctl is-enabled --quiet spacetravel-backup.timer
systemctl start spacetravel-backup.service
[[ -s "$(find backups -name 'daily-*.dump' | head -n 1)" ]] || { echo "The daily backup is missing." >&2; exit 1; }
curl --fail --silent http://127.0.0.1:3000/health >/dev/null
curl --fail --silent --output /tmp/spacetravel-install-setup.html http://127.0.0.1:3000/setup
grep -q "SpaceTravel" /tmp/spacetravel-install-setup.html

if ! docker compose exec -T app node -e 'fetch(process.env.UPDATE_AGENT_URL + "/status", { headers: { Authorization: "Bearer " + process.env.UPDATE_AGENT_TOKEN } }).then(async response => { const state = await response.json(); if (!response.ok || state.status !== "idle") process.exit(1); }).catch(() => process.exit(1));'; then
  systemctl status --no-pager --full spacetravel-update-agent.service || true
  journalctl -u spacetravel-update-agent.service --no-pager -n 50 || true
  docker compose logs --no-color app || true
  exit 1
fi

echo "Ubuntu installer, systemd update agent, Docker stack, and setup wizard smoke test passed."
