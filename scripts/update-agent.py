#!/usr/bin/env python3
"""Narrow, token-authenticated host agent for the fixed SpaceTravel update task."""
import hmac
import json
import os
import re
import smtplib
import socket
import subprocess
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

INSTALL_DIR = Path(os.environ.get("SPACETRAVEL_DIR", "/opt/spacetravel")).resolve()
SCRIPT = INSTALL_DIR / "scripts" / "update.sh"
STATE_DIR = Path(os.environ.get("UPDATE_AGENT_STATE_DIR", "/var/lib/spacetravel"))
STATE_FILE = STATE_DIR / "update-status.json"
TOKEN = os.environ.get("UPDATE_AGENT_TOKEN", "")
BIND = os.environ.get("UPDATE_AGENT_BIND", "127.0.0.1")
PORT = int(os.environ.get("UPDATE_AGENT_PORT", "8765"))
LOCK = threading.Lock()
RUNNING = False

if len(TOKEN) < 48:
    raise SystemExit("UPDATE_AGENT_TOKEN must contain at least 48 characters")
if not SCRIPT.is_file():
    raise SystemExit(f"Update script not found: {SCRIPT}")
STATE_DIR.mkdir(mode=0o700, parents=True, exist_ok=True)

def write_state(status, message):
    temp = STATE_FILE.with_suffix(".tmp")
    temp.write_text(json.dumps({"status": status, "message": message}), encoding="utf-8")
    os.chmod(temp, 0o600)
    temp.replace(STATE_FILE)

def run_update():
    global RUNNING
    log_path = STATE_DIR / "update.log"
    try:
        write_state("running", "Update läuft; Datenbank-Backup wird erstellt.")
        with log_path.open("ab") as log:
            result = subprocess.run(
                ["/bin/bash", str(SCRIPT)], cwd=str(INSTALL_DIR),
                stdin=subprocess.DEVNULL, stdout=log, stderr=subprocess.STDOUT,
                check=False, timeout=1800,
                env={**os.environ, "SPACETRAVEL_DIR": str(INSTALL_DIR)},
            )
        write_state("succeeded" if result.returncode == 0 else "failed",
                    "Update erfolgreich abgeschlossen." if result.returncode == 0
                    else f"Update fehlgeschlagen (Exit-Code {result.returncode}); Protokoll: {log_path}")
    except Exception as error:
        write_state("failed", f"Update fehlgeschlagen: {type(error).__name__}")
    finally:
        with LOCK:
            RUNNING = False

def run_tool(*command):
    try:
        return subprocess.run(command, stdin=subprocess.DEVNULL, capture_output=True, text=True,
                              errors="replace", check=False, timeout=8).stdout
    except (OSError, subprocess.TimeoutExpired):
        return ""

def check_outgoing(host="gmail-smtp-in.l.google.com", port=25):
    """Many providers block port 25. Gmail also greets with the address it sees."""
    try:
        address = socket.getaddrinfo(host, port, socket.AF_INET, socket.SOCK_STREAM)[0][4][0]
        with smtplib.SMTP(address, port, timeout=8) as connection:
            greeting = connection.ehlo()[1].decode(errors="replace")
        found = re.search(r"\[([0-9a-fA-F.:]+)\]", greeting)
        return {"open": True, "address": found.group(1) if found else None}
    except (OSError, smtplib.SMTPException):
        return {"open": False, "address": None}

def mail_sender():
    try:
        lines = (INSTALL_DIR / ".env").read_text(encoding="utf-8").splitlines()
    except OSError:
        return ""
    values = [line.split("=", 1)[1].strip("\"'") for line in lines if line.startswith("MAIL_FROM=")]
    return values[-1].lower() if values else ""

def mail_state():
    # Other programs may use the same Postfix. Their messages are nobody's business here.
    sender = mail_sender()
    waiting = []
    for line in run_tool("postqueue", "-j").splitlines():
        try:
            message = json.loads(line)
            if not sender or message.get("sender", "").lower() != sender:
                continue
            for recipient in message.get("recipients", []):
                waiting.append({"to": recipient.get("address", ""), "reason": recipient.get("delay_reason", "")})
        except ValueError:
            continue
    log = run_tool("journalctl", "-t", "postfix/smtp", "-t", "postfix/qmgr", "-n", "4000", "--no-pager", "-o", "cat")
    own = {key for key, address in re.findall(r"^(\w+): from=<([^>]*)>", log, re.MULTILINE)
           if sender and address.lower() == sender}
    rejected = [{"to": to, "reason": reason} for key, to, reason in
                re.findall(r"^(\w+): to=<([^>]*)>.*?status=bounced \((.*)\)$", log, re.MULTILINE) if key in own]
    if not Path("/usr/sbin/postfix").exists():
        kind = "missing"
    else:
        kind = "own" if Path("/etc/spacetravel/mail-domain").exists() else "existing"
    return {"postfix": kind, "outgoing": check_outgoing(), "waiting": waiting[:20], "rejected": rejected[-5:][::-1]}

class Handler(BaseHTTPRequestHandler):
    server_version = "SpaceTravelUpdateAgent/1"
    def respond(self, code, payload):
        data = json.dumps(payload).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)
    def authorized(self):
        value = self.headers.get("Authorization", "")
        supplied = value[7:] if value.startswith("Bearer ") else ""
        return hmac.compare_digest(supplied.encode(), TOKEN.encode())
    def do_GET(self):
        if self.path not in ("/status", "/mail"):
            return self.respond(404, {"error": "not_found"})
        if not self.authorized():
            return self.respond(401, {"error": "unauthorized"})
        if self.path == "/mail":
            return self.respond(200, mail_state())
        try:
            state = json.loads(STATE_FILE.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            state = {"status": "idle", "message": "Noch kein Update ausgeführt."}
        self.respond(200, state)
    def do_POST(self):
        if self.path != "/update":
            return self.respond(404, {"error": "not_found"})
        if not self.authorized():
            return self.respond(401, {"error": "unauthorized"})
        if self.headers.get("Content-Length", "0") != "0":
            return self.respond(400, {"error": "body_not_allowed"})
        global RUNNING
        with LOCK:
            if RUNNING:
                return self.respond(409, {"status": "running", "message": "Ein Update läuft bereits."})
            RUNNING = True
            write_state("queued", "Update wurde angenommen.")
            threading.Thread(target=run_update, daemon=True).start()
        self.respond(202, {"status": "queued", "message": "Update wurde angenommen."})
    def log_message(self, fmt, *args):
        print("update-agent:", fmt % args, flush=True)

ThreadingHTTPServer((BIND, PORT), Handler).serve_forever()
