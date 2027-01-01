#!/usr/bin/env bash
# Installs the game for real, so it only belongs on a machine that is thrown away afterwards.
set -Eeuo pipefail
[[ $EUID -eq 0 ]] || { echo "Root is required." >&2; exit 1; }
[[ ! -e /opt/spacetravel ]] || { echo "This server already runs the game." >&2; exit 1; }

SCRIPTS="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
export SPACETRAVEL_DIR=/opt/spacetravel-ci-test
# The installer clones from GitHub, so a pull request tests its own branch.
export SPACETRAVEL_BRANCH="${SPACETRAVEL_BRANCH:-main}"
# The last version that ran in Docker.
DOCKER_VERSION=ae86d82
APP=http://127.0.0.1:3000

step() { printf '\n=== %s\n' "$*"; }
die() {
  echo "FAILED: $*" >&2
  journalctl -u spacetravel -u spacetravel-update-agent -u caddy --no-pager -n 60 >&2 || true
  tail -n 60 /var/lib/spacetravel/update.log >&2 2>/dev/null || true
  exit 1
}
trap 'die "line $LINENO"' ERR
healthy() { curl --fail --silent "$APP/health" >/dev/null; }
setup_required() { [[ "$(curl --fail --silent "$APP/api/setup/status")" == *"\"setupRequired\":$1"* ]]; }
create_admin() {
  local code
  code="$(curl --silent --output /tmp/setup.json --write-out '%{http_code}' --header 'content-type: application/json' \
    --data '{"email":"admin@example.com","playerName":"IntegrationAdmin","password":"Test-Password-12345"}' "$APP/api/setup/admin")"
  [[ "$code" == 201 ]] || die "First administrator: HTTP $code $(cat /tmp/setup.json)"
}
load_lib() {
  # shellcheck source=scripts/lib.sh
  source "$SPACETRAVEL_DIR/scripts/lib.sh"
}
query() { as_game psql -X -Atc "$1"; }

step "An earlier installation in Docker blocks the port"
git clone --quiet --branch "$SPACETRAVEL_BRANCH" https://github.com/k2home/spacetravel.git "$SPACETRAVEL_DIR"
git -C "$SPACETRAVEL_DIR" reset -q --hard "$DOCKER_VERSION"
printf 'POSTGRES_PASSWORD=old\nAPP_PORT=3000\n' > "$SPACETRAVEL_DIR/.env"
docker run -d --restart=unless-stopped --label "com.docker.compose.project.working_dir=$SPACETRAVEL_DIR" -p 3000:80 nginx:alpine >/dev/null
if bash "$SCRIPTS/update.sh"; then die "The update should ask for the installer."; fi

step "Installation"
bash "$SCRIPTS/install.sh"
load_lib
healthy
[[ -z "$(docker ps -q)" ]]
[[ "$(curl --fail --silent "$APP/setup")" == *"<script"* ]]
setup_required true
create_admin
setup_required false
[[ "$(ps -o user= -p "$(systemctl show -p MainPID --value spacetravel)")" == spacetr* ]]
[[ "$(stat -c %a "$ENV_FILE")" == 600 ]]
[[ "$(curl --silent --output /dev/null --write-out '%{http_code}' "http://$(hostname -I | awk '{ print $1 }'):3000/health")" == 200 ]]

step "Update through the agent"
systemctl is-enabled --quiet spacetravel-backup.timer
before="$(current_release)"
token="Authorization: Bearer $(get_env UPDATE_AGENT_TOKEN)"
git -C "$SPACETRAVEL_DIR" -c user.name=test -c user.email=test@example.invalid commit -q --allow-empty -m "New version"
run_update() {
  curl --fail --silent --request POST --header "$token" http://127.0.0.1:8765/update >/dev/null
  for _ in $(seq 1 120); do
    state="$(curl --fail --silent --header "$token" http://127.0.0.1:8765/status)"
    [[ "$state" == *succeeded* || "$state" == *failed* ]] && break
    sleep 3
  done
  [[ "$state" == *succeeded* ]] || die "Update: $state"
}
run_update
[[ "$(current_release)" != "$before" ]]
healthy
compgen -G "$SPACETRAVEL_DIR/backups/pre-update-*.dump" >/dev/null

step "Backup and restore"
systemctl start spacetravel-backup.service
backup="$(find "$SPACETRAVEL_DIR/backups" -name 'daily-*.dump' | head -n 1)"
query "INSERT INTO account_deletions VALUES (gen_random_uuid(), now(), now(), now())" >/dev/null
query "DROP TABLE audit_events, account_roles CASCADE" >/dev/null 2>&1
bash "$SPACETRAVEL_DIR/scripts/restore.sh" --confirm "$backup" "$before" | tee /tmp/restore.log
seconds="$(sed -n 's/^Dauer: \([0-9]*\) Sekunden.*/\1/p' /tmp/restore.log)"
# The target in docs/release.md is 30 minutes with real data; this one is almost empty.
[[ -n "$seconds" && "$seconds" -le 300 ]]
[[ "$(current_release)" == "$before" ]]
[[ "$(query "SELECT role FROM account_roles")" == admin ]]
# A deletion after the backup must not be forgotten.
[[ "$(query "SELECT count(*) FROM account_deletions")" == 1 ]]
setup_required false

# Build machines may already use the usual ports for themselves.
export SPACETRAVEL_HTTP_PORT=8080 SPACETRAVEL_HTTPS_PORT=8443
site=spiel.localhost

step "Another web server keeps its port"
python3 -m http.server 8080 --bind 127.0.0.1 --directory "$(mktemp -d)" >/dev/null 2>&1 &
other=$!
for _ in $(seq 1 20); do curl --silent --output /dev/null http://127.0.0.1:8080/ && break; sleep 0.5; done
SPACETRAVEL_DOMAIN=$site bash "$SCRIPTS/install.sh"
[[ "$(get_env HOST)" == 127.0.0.1 && ! -e /etc/caddy/spacetravel.caddy ]]
kill -0 "$other"
kill "$other"
wait "$other" || true

step "Domain with HTTPS"
# For localhost Caddy signs its own certificate.
SPACETRAVEL_DOMAIN=$site bash "$SCRIPTS/install.sh"
secure=false
for _ in $(seq 1 30); do
  if curl --fail --silent --insecure "https://$site:8443/health" >/dev/null; then secure=true; break; fi
  sleep 1
done
[[ "$secure" == true ]]
curl --silent --insecure --head "https://$site:8443/" | grep -i '^strict-transport-security:' >/dev/null
[[ "$(curl --silent --output /dev/null --write-out '%{redirect_url}' "http://$site:8080/setup")" == "https://$site/setup" ]]
# A proxy in front that already speaks HTTPS must not be sent in circles.
[[ "$(curl --silent --output /dev/null --write-out '%{http_code}' --header 'X-Forwarded-Proto: https' "http://$site:8080/setup")" == 200 ]]
setup_required false

step "The update agent adds the mail server to an older installation"
[[ "$(get_env MAIL_SMTP_URL)" == smtp://127.0.0.1:25 && "$(get_env MAIL_FROM)" == "spiel@$site" ]]
apt-get purge -y postfix >/dev/null 2>&1
rm -rf /etc/postfix /etc/spacetravel/mail-domain
unset_env MAIL_SMTP_URL
unset_env MAIL_FROM
unset_env MAIL_DKIM_KEY
# Like the templates of many providers: Postfix is there, but only for messages within the machine.
echo "postfix postfix/main_mailer_type select Local only" | debconf-set-selections
DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends postfix >/dev/null 2>&1
[[ "$(postconf -h default_transport)" == error ]]
git -C "$SPACETRAVEL_DIR" -c user.name=test -c user.email=test@example.invalid commit -q --allow-empty -m "Version with mail"
run_update
[[ "$(get_env MAIL_SMTP_URL)" == smtp://127.0.0.1:25 && "$(get_env MAIL_FROM)" == "spiel@$site" ]]
[[ -s /etc/postfix/main.cf.before-spacetravel && "$(postconf -h default_transport)" == smtp ]]
ss -H -ltn 'sport = :25' | grep -F 127.0.0.1:25 >/dev/null
[[ "$(ss -H -ltn 'sport = :25')" != *0.0.0.0:25* ]]

step "Messages are signed and wait with a reason"
# Nothing leaves the test machine.
postconf -e "defer_transports = smtp"
postfix reload
send_test() {
  (
    cd "$SPACETRAVEL_DIR/current"
    MAIL_SMTP_URL="$(get_env MAIL_SMTP_URL)" MAIL_FROM="$(get_env MAIL_FROM)" MAIL_DKIM_KEY="$(get_env MAIL_DKIM_KEY)" \
      "$NODE_DIR/bin/node" --input-type=module -e '
        const { SmtpAccountMailer } = await import(process.cwd() + "/dist/server/accounts/smtpMailer.js");
        const { MAIL_SMTP_URL: smtpUrl, MAIL_FROM: from, MAIL_DKIM_KEY: dkimKey } = process.env;
        await new SmtpAccountMailer({ smtpUrl, from, dkimKey }).sendTest("player@example.net");'
  )
}
send_test
sleep 2
id="$(postqueue -j | python3 -c 'import json, sys; print(json.loads(sys.stdin.readline())["queue_id"])')"
postcat -q "$id" | tr -d '\n' | grep -F "d=$site;" >/dev/null
# The agent runs the new version by now, still without any right to write to the system.
# It restarts a few seconds after the update, so a refused connection only means waiting.
sleep 20
mail="$(curl --fail --silent --retry 10 --retry-delay 2 --retry-connrefused --header "$token" http://127.0.0.1:8765/mail)"
[[ "$mail" == *'"postfix": "own"'* && "$mail" == *player@example.net* ]] || die "Mail state: $mail"

step "Another Postfix stays untouched"
rm /etc/spacetravel/mail-domain
before_mail="$(sha256sum /etc/postfix/main.cf)"
unset_env MAIL_SMTP_URL
bash "$SPACETRAVEL_DIR/scripts/mail.sh"
[[ "$(sha256sum /etc/postfix/main.cf)" == "$before_mail" && "$(get_env MAIL_SMTP_URL)" == smtp://127.0.0.1:25 ]]

step "Another program keeps port 25"
apt-get purge -y postfix >/dev/null 2>&1
rm -rf /etc/postfix
unset_env MAIL_SMTP_URL
python3 -m http.server 25 --bind 127.0.0.1 --directory "$(mktemp -d)" >/dev/null 2>&1 &
other=$!
sleep 1
bash "$SPACETRAVEL_DIR/scripts/mail.sh"
[[ "$(get_env MAIL_SMTP_URL)" == smtp://127.0.0.1:2525 ]]
kill -0 "$other"
kill "$other"
wait "$other" || true
postconf -e "defer_transports = smtp"
postfix reload
send_test

step "Own proxy, then back to the local network"
SPACETRAVEL_PROXY=eigener bash "$SCRIPTS/install.sh"
[[ "$(get_env HOST)" == 0.0.0.0 && ! -e /etc/caddy/spacetravel.caddy ]]
SPACETRAVEL_DOMAIN=lokal bash "$SCRIPTS/install.sh"
[[ "$(get_env SECURE_COOKIES)" == false && -z "$(get_env SPACETRAVEL_DOMAIN)" ]]
healthy
setup_required false

echo "Installation test passed."
