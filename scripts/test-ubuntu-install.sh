#!/usr/bin/env bash
set -Eeuo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
INSTALL_DIR="${SPACETRAVEL_DIR:-${RUNNER_TEMP:-/tmp}/spacetravel-install-test}"
export SPACETRAVEL_DIR="$INSTALL_DIR"

cleanup() {
  systemctl disable --now spacetravel-update-agent.service >/dev/null 2>&1 || true
  rm -f /etc/systemd/system/spacetravel-update-agent.service /etc/spacetravel/update-agent.env
  systemctl daemon-reload >/dev/null 2>&1 || true
  if [[ -f "$INSTALL_DIR/compose.yaml" ]]; then
    (cd "$INSTALL_DIR" && docker compose down --volumes --remove-orphans) || true
  fi
  rm -rf "$INSTALL_DIR" /var/lib/spacetravel
}
trap cleanup EXIT

if [[ $EUID -ne 0 ]]; then
  exec sudo -E env SPACETRAVEL_DIR="$INSTALL_DIR" bash "$0"
fi
command -v systemctl >/dev/null || {
  echo "systemd is required for the Ubuntu installer integration test." >&2
  exit 1
}

bash "$SCRIPT_DIR/install.sh"
systemctl is-active --quiet spacetravel-update-agent.service
curl --fail --silent http://127.0.0.1:3000/health >/dev/null
curl --fail --silent --output /tmp/spacetravel-install-setup.html http://127.0.0.1:3000/setup
grep -q "SpaceTravel" /tmp/spacetravel-install-setup.html

set -a
# shellcheck disable=SC1091
source "$INSTALL_DIR/.env"
set +a
gateway="$(docker network inspect -f '{{range .IPAM.Config}}{{.Gateway}}{{end}}' bridge)"
curl --fail --silent --header "Authorization: Bearer $UPDATE_AGENT_TOKEN" \
  "http://$gateway:8765/status" > /tmp/spacetravel-update-agent-status.json
grep -q '"status":"idle"' /tmp/spacetravel-update-agent-status.json

echo "Ubuntu installer, systemd update agent, Docker stack, and setup wizard smoke test passed."
