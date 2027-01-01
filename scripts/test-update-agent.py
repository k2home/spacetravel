#!/usr/bin/env python3
"""Black-box smoke test for the restricted host update agent."""
import json
import os
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TOKEN = "test-token-" + ("0123456789abcdef" * 3)

def call(url, method="GET", token=None):
    headers = {"Authorization": "Bearer " + token} if token else {}
    request = urllib.request.Request(url, method=method, headers=headers, data=b"" if method == "POST" else None)
    try:
        with urllib.request.urlopen(request, timeout=2) as response:
            return response.status, json.loads(response.read())
    except urllib.error.HTTPError as error:
        return error.code, json.loads(error.read())

with tempfile.TemporaryDirectory(prefix="spacetravel-agent-test-") as directory:
    root = Path(directory)
    (root / "scripts").mkdir()
    marker = root / "updated.marker"
    update_script = root / "scripts" / "update.sh"
    update_script.write_text('#!/bin/bash\nset -eu\nprintf done > "$UPDATE_TEST_MARKER"\n', encoding="utf-8")
    update_script.chmod(0o700)
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    env = {
        **os.environ,
        "SPACETRAVEL_DIR": str(root),
        "UPDATE_AGENT_STATE_DIR": str(root / "state"),
        "UPDATE_AGENT_BIND": "127.0.0.1",
        "UPDATE_AGENT_PORT": str(port),
        "UPDATE_AGENT_TOKEN": TOKEN,
        "UPDATE_TEST_MARKER": str(marker),
    }
    process = subprocess.Popen([sys.executable, str(ROOT / "scripts" / "update-agent.py")], env=env)
    base = f"http://127.0.0.1:{port}"
    try:
        deadline = time.monotonic() + 10
        while True:
            try:
                status, state = call(base + "/status", token=TOKEN)
                break
            except (OSError, TimeoutError):
                if time.monotonic() >= deadline:
                    raise RuntimeError("Update agent did not start")
                time.sleep(0.1)
        assert status == 200 and state["status"] == "idle", state
        status, _ = call(base + "/status")
        assert status == 401, "Status endpoint must require authentication"
        status, _ = call(base + "/mail")
        assert status == 401, "Mail endpoint must require authentication"
        status, _ = call(base + "/update", method="POST")
        assert status == 401, "Update endpoint must require authentication"
        status, state = call(base + "/update", method="POST", token=TOKEN)
        assert status == 202 and state["status"] == "queued", state
        deadline = time.monotonic() + 10
        while time.monotonic() < deadline:
            status, state = call(base + "/status", token=TOKEN)
            if state.get("status") in ("succeeded", "failed"):
                break
            time.sleep(0.1)
        assert status == 200 and state["status"] == "succeeded", state
        assert marker.read_text(encoding="utf-8") == "done"
        print("Update agent smoke test passed.")
    finally:
        process.terminate()
        try:
            process.wait(timeout=3)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait(timeout=3)
