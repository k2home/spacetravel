#!/usr/bin/env bash
# Lets the game send mail through Postfix on this server. Safe to run again, for example with each update.
# A Postfix that is already set up stays as it is: the game signs its messages itself.
set -Eeuo pipefail
# shellcheck source=scripts/lib.sh
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
if [[ $EUID -ne 0 ]]; then exec sudo env SPACETRAVEL_DIR="$INSTALL_DIR" bash "$0" "$@"; fi

# Its existence tells that Postfix belongs to the game. It contains the domain.
MARKER=/etc/spacetravel/mail-domain
# Other settings of Postfix stay in this copy.
SAVED=/etc/postfix/main.cf.before-spacetravel

log() { printf '[SpaceTravel] %s\n' "$*"; }
installed() { [[ "$(dpkg-query -W -f '${Status}' "$1" 2>/dev/null || true)" == *"ok installed" ]]; }
port_owner() { ss -H -ltnp "sport = :$1" | sed -n 's/.*users:(("\([^"]*\)".*/\1/p' | sort -u | paste -sd ' '; }

mail_domain() {
  local url
  url="$(get_env SPACETRAVEL_DOMAIN)"
  if [[ -z "$url" ]]; then
    url="$(get_env PUBLIC_APP_URL)"
    [[ "$url" == https://* ]] || return 0
    url="${url#https://}"
    url="${url%%[:/]*}"
  fi
  [[ "$url" != *.* || "$url" =~ ^[0-9.]+$ ]] || printf '%s' "$url"
}

# Debian brings a mail server for messages within the machine only. Such a one cannot send anything.
local_exim() { grep -qsE "^dc_eximconfig_configtype='(local|none)'" /etc/exim4/update-exim4.conf.conf; }
local_postfix() { [[ ! -s /etc/postfix/main.cf || "$(postconf -h default_transport 2>/dev/null)" == error* ]]; }

other_mail_server() {
  local package
  for package in exim4-daemon-light exim4-daemon-heavy sendmail-bin opensmtpd; do
    if installed "$package"; then
      [[ "$package" != exim4* ]] || ! local_exim || continue
      printf '%s' "$package"
      return 0
    fi
  done
}

install_postfix() {
  export DEBIAN_FRONTEND=noninteractive NEEDRESTART_SUSPEND=1
  log "Installiere Postfix."
  echo "postfix postfix/main_mailer_type select No configuration" | debconf-set-selections
  # An unreachable foreign package source must not stop this.
  apt-get -o DPkg::Lock::Timeout=300 update || true
  apt-get -o DPkg::Lock::Timeout=300 install -y --no-install-recommends postfix ca-certificates
}

configure_postfix() {
  local domain="$1" port="$2"
  [[ -f /etc/postfix/main.cf ]] || touch /etc/postfix/main.cf
  if [[ ! -f "$MARKER" && -s /etc/postfix/main.cf && ! -e "$SAVED" ]]; then cp -p /etc/postfix/main.cf "$SAVED"; fi
  install -d -m 700 /etc/spacetravel
  printf '%s\n' "$domain" > "$MARKER"
  # Only this machine may hand in messages. Answers to the sender have no mailbox and are dropped.
  postconf -e \
    "compatibility_level = 3.6" "myhostname = $domain" "myorigin = localhost" "mydestination = localhost" \
    "inet_interfaces = loopback-only" "mynetworks = 127.0.0.0/8 [::1]/128" \
    "smtpd_relay_restrictions = permit_mynetworks, reject" \
    "smtpd_recipient_restrictions = permit_mynetworks, reject" \
    "relayhost =" "default_transport = smtp" "relay_transport = relay" \
    "transport_maps = inline:{ $domain=discard: }" \
    "smtp_tls_security_level = may" "smtp_tls_CApath = /etc/ssl/certs" "smtp_address_preference = ipv4" \
    "smtpd_banner = \$myhostname ESMTP" "disable_vrfy_command = yes"
  if [[ "$port" != 25 ]]; then
    postconf -MX smtp/inet 2>/dev/null || true
    postconf -Me "127.0.0.1:$port/inet=127.0.0.1:$port inet n - y - - smtpd"
  fi
  systemctl enable postfix.service
  systemctl restart postfix.service
}

wait_for_port() {
  for _ in $(seq 1 30); do
    [[ -z "$(port_owner "$1")" ]] || return 0
    sleep 1
  done
  log "Auf Port $1 antwortet kein Mailserver; journalctl -u 'postfix*' prüfen."
  return 1
}

main() {
  local domain previous other port=25 owner from
  # Someone else's choice of a mail server counts.
  if [[ -n "$(get_env MAIL_SMTP_URL)" && ! "$(get_env MAIL_SMTP_URL)" =~ ^smtp://127\.0\.0\.1:(25|2525)$ ]]; then return 0; fi
  if [[ -n "$(get_env MAIL_WEBHOOK_URL)" && "$(get_env MAIL_WEBHOOK_URL)" != http://localhost:8025/send ]]; then return 0; fi
  domain="$(mail_domain)"
  if [[ -z "$domain" ]]; then
    log "Ohne Domain kann das Spiel keine Mails verschicken."
    return 0
  fi
  previous="$(cat "$MARKER" 2>/dev/null || true)"
  other="$(other_mail_server)"
  if [[ -n "$other" ]]; then
    log "Nutze den vorhandenen Mailserver ($other) auf Port 25."
  elif [[ -z "$previous" ]] && installed postfix && ! local_postfix; then
    log "Nutze das bereits eingerichtete Postfix auf Port 25, ohne es zu ändern."
  else
    # Something else on port 25, such as a container, keeps it. Messages leave the server the same way.
    owner="$(port_owner 25)"
    if [[ "$(get_env MAIL_SMTP_URL)" == *:2525 ]] || [[ -n "$owner" && "$owner" != master && "$owner" != exim4 ]]; then port=2525; fi
    installed postfix || install_postfix
    configure_postfix "$domain" "$port"
    log "Postfix verschickt Mails für $domain."
  fi
  wait_for_port "$port"

  [[ -n "$(get_env MAIL_DKIM_KEY)" ]] || set_env MAIL_DKIM_KEY "$(openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 2>/dev/null | base64 -w 0)"
  from="$(get_env MAIL_FROM)"
  if [[ -z "$from" || ( -n "$previous" && "$from" == "spiel@$previous" ) ]]; then set_env MAIL_FROM "spiel@$domain"; fi
  set_env MAIL_SMTP_URL "smtp://127.0.0.1:$port"
  log "Mails kommen von $(get_env MAIL_FROM). Den nötigen DNS-Eintrag zeigt das Spiel unter Verwaltung, Serverstatus, Mailversand."
}

main "$@"
