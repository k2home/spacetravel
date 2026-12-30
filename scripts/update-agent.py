#!/usr/bin/env python3
"""Narrow, token-authenticated host agent for the fixed SpaceTravel update task."""
import hmac
import json
import os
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
        if self.path != "/status":
            return self.respond(404, {"error": "not_found"})
        if not self.authorized():
            return self.respond(401, {"error": "unauthorized"})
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
