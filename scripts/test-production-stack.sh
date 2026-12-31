#!/usr/bin/env bash
set -Eeuo pipefail

: "${POSTGRES_PASSWORD:?POSTGRES_PASSWORD is required}"
: "${GALAXY_SEED:?GALAXY_SEED is required}"
: "${MAIL_WEBHOOK_TOKEN:?MAIL_WEBHOOK_TOKEN is required}"
: "${TOTP_ENCRYPTION_KEY:?TOTP_ENCRYPTION_KEY is required}"
: "${UPDATE_AGENT_TOKEN:?UPDATE_AGENT_TOKEN is required}"

cleanup() {
  docker compose --profile https down --volumes --remove-orphans
}
trap cleanup EXIT

docker compose up -d
healthy=false
for _ in $(seq 1 60); do
  if curl --fail --silent http://127.0.0.1:3000/health >/dev/null; then
    healthy=true
    break
  fi
  sleep 2
done
[[ "$healthy" == true ]] || {
  docker compose logs --no-color
  echo "Production container did not become healthy." >&2
  exit 1
}

curl --fail --silent --output /tmp/spacetravel-setup.html http://127.0.0.1:3000/setup
grep -q "SpaceTravel" /tmp/spacetravel-setup.html
curl --fail --silent --output /tmp/spacetravel-setup-status.json http://127.0.0.1:3000/api/setup/status
grep -q '"setupRequired":true' /tmp/spacetravel-setup-status.json
status_code="$(curl --silent --show-error --output /tmp/spacetravel-setup-result.json --write-out '%{http_code}' \
  --request POST \
  --header 'content-type: application/json' \
  --data '{"email":"admin@example.com","playerName":"IntegrationAdmin","password":"Test-Password-12345"}' \
  http://127.0.0.1:3000/api/setup/admin)"
[[ "$status_code" == "201" ]] || {
  cat /tmp/spacetravel-setup-result.json >&2
  echo "First administrator bootstrap returned HTTP $status_code." >&2
  exit 1
}
curl --fail --silent --output /tmp/spacetravel-setup-status.json http://127.0.0.1:3000/api/setup/status
grep -q '"setupRequired":false' /tmp/spacetravel-setup-status.json
curl --fail --silent --output /tmp/spacetravel-index.html http://127.0.0.1:3000/
grep -q '<script' /tmp/spacetravel-index.html
echo "Production container, static client, and first-admin setup smoke test passed."

# A backup is worth nothing until it has been restored.
backup="$(mktemp --suffix=.dump)"
database() { docker compose exec -T database sh -c "$1"; }
database 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$backup"
database 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -qc "INSERT INTO account_deletions VALUES (gen_random_uuid(), now(), now(), now())"'
database 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -qc "DROP TABLE audit_events, account_roles CASCADE"'
SPACETRAVEL_DIR="$PWD" bash scripts/restore.sh --confirm "$backup" | tee /tmp/spacetravel-restore.log
seconds="$(sed -n 's/^Dauer: \([0-9]*\) Sekunden.*/\1/p' /tmp/spacetravel-restore.log)"
# The target in docs/release.md is 30 minutes with real data; this one is almost empty.
[[ -n "$seconds" && "$seconds" -le 300 ]] || { echo "Restore took ${seconds:-unknown} seconds." >&2; exit 1; }
roles="$(database 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc "SELECT role FROM account_roles"')"
[[ "$roles" == "admin" ]] || { echo "Restored data is incomplete: $roles" >&2; exit 1; }
deletions="$(database 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc "SELECT count(*) FROM account_deletions"')"
[[ "$deletions" == "1" ]] || { echo "A deletion after the backup was forgotten." >&2; exit 1; }
curl --fail --silent http://127.0.0.1:3000/api/setup/status | grep -q '"setupRequired":false'
rm -f "$backup"
echo "Backup and restore test passed."

# With a domain the bundled proxy serves the game over HTTPS. For localhost it signs its own certificate.
# Build machines may already use the usual ports.
export SPACETRAVEL_DOMAIN=localhost HTTP_PORT=8080 HTTPS_PORT=8443
docker compose --profile https up -d proxy
secure=false
for _ in $(seq 1 30); do
  if curl --fail --silent --insecure https://localhost:8443/health >/dev/null; then secure=true; break; fi
  sleep 1
done
[[ "$secure" == true ]] || { docker compose --profile https logs --no-color proxy; echo "HTTPS proxy failed." >&2; exit 1; }
curl --silent --insecure --head https://localhost:8443/ | grep -qi '^strict-transport-security:'
curl --silent --output /dev/null --write-out '%{redirect_url}' http://localhost:8080/ | grep -q '^https://localhost/'
echo "HTTPS proxy test passed."
