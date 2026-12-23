#!/usr/bin/env python
import base64
import json
import os
import re
import subprocess
import threading
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit


HOST = "127.0.0.1"
PORT = 8765
THRESHOLD = 3
WINDOW = timedelta(minutes=10)
COOLDOWN = timedelta(minutes=10)
UUID_PATTERN = re.compile(
    r"^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-"
    r"[89ab][0-9a-f]{3}-[0-9a-f]{12}$",
    re.IGNORECASE,
)
DYNAMIC_FIELD_NAMES = {
    "created_at",
    "expires_at",
    "id",
    "nonce",
    "request_id",
    "session_id",
    "timestamp",
    "tm",
    "token",
    "updated_at",
    "uuid",
}


def normalize_url(url: str) -> str:
    parsed = urlsplit(url)
    segments = [
        "{id}"
        if segment.isdigit() or UUID_PATTERN.fullmatch(segment)
        else segment
        for segment in parsed.path.split("/")
    ]
    query = urlencode(sorted(parse_qsl(parsed.query, keep_blank_values=True)))
    return urlunsplit(
        (parsed.scheme.lower(), parsed.netloc.lower(), "/".join(segments), query, "")
    )


def normalize_payload(value: Any) -> Any:
    if isinstance(value, list):
        return [normalize_payload(item) for item in value]
    if isinstance(value, dict):
        normalized = {}
        for key, item in value.items():
            normalized_key = str(key).lower().replace("-", "_")
            if normalized_key not in DYNAMIC_FIELD_NAMES:
                normalized[key] = normalize_payload(item)
        return normalized
    if isinstance(value, str):
        try:
            parsed = json.loads(value)
        except json.JSONDecodeError:
            return value
        if isinstance(parsed, (dict, list)):
            return normalize_payload(parsed)
    return value


def make_signature(request: dict[str, Any]) -> tuple[str, str]:
    method = str(request.get("method", "")).upper()
    url = normalize_url(str(request.get("url", "")))
    payload = normalize_payload(request.get("postData"))
    canonical_payload = json.dumps(
        payload,
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
    )
    signature = json.dumps(
        {"method": method, "url": url, "postData": canonical_payload},
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
    )
    return signature, f"{method} {url}"


class RoutineDetector:
    def __init__(
        self,
        threshold: int = THRESHOLD,
        window: timedelta = WINDOW,
        cooldown: timedelta = COOLDOWN,
    ) -> None:
        self._threshold = threshold
        self._window = window
        self._cooldown = cooldown
        self._patterns: dict[str, dict[str, Any]] = {}
        self._lock = threading.Lock()

    def observe(self, request: dict[str, Any]) -> dict[str, Any]:
        signature, action = make_signature(request)
        now = datetime.now(timezone.utc)

        with self._lock:
            pattern = self._patterns.get(signature)
            if pattern is None or now - pattern["last_seen"] > self._window:
                occurrences = 1
            else:
                occurrences = pattern["occurrences"] + 1

            notified_at = pattern.get("notified_at") if pattern else None
            should_notify = (
                occurrences >= self._threshold
                and (
                    notified_at is None
                    or now - notified_at >= self._cooldown
                )
            )
            if should_notify:
                notified_at = now

            self._patterns[signature] = {
                "action": action,
                "occurrences": occurrences,
                "last_seen": now,
                "notified_at": notified_at,
            }

        return {
            "routineDetected": should_notify,
            "action": action,
            "occurrences": occurrences,
        }


def show_windows_notification(message: str) -> None:
    if os.name != "nt":
        print(f"[уведомление] {message}", flush=True)
        return

    encoded = base64.b64encode(message.encode("utf-8")).decode("ascii")
    script = (
        "$message=[Text.Encoding]::UTF8.GetString("
        f"[Convert]::FromBase64String('{encoded}'));"
        "Add-Type -AssemblyName System.Windows.Forms;"
        "$icon=New-Object System.Windows.Forms.NotifyIcon;"
        "$icon.Icon=[Drawing.SystemIcons]::Information;"
        "$icon.Visible=$true;"
        "$icon.ShowBalloonTip(5000,'Рутинное действие',$message,"
        "[Windows.Forms.ToolTipIcon]::Info);"
        "Start-Sleep -Milliseconds 5500;"
        "$icon.Dispose()"
    )
    subprocess.Popen(
        [
            "powershell.exe",
            "-NoProfile",
            "-STA",
            "-Command",
            script,
        ],
        creationflags=subprocess.CREATE_NO_WINDOW,
    )


class RoutineRequestHandler(BaseHTTPRequestHandler):
    detector: RoutineDetector

    def do_OPTIONS(self) -> None:
        self.send_response(204)
        self._add_cors_headers()
        self.end_headers()

    def do_POST(self) -> None:
        if self.path != "/observe":
            self.send_error(404)
            return

        try:
            content_length = int(self.headers.get("Content-Length", "0"))
            body = self.rfile.read(content_length)
            request = json.loads(body.decode("utf-8"))
            if not isinstance(request, dict):
                raise ValueError("JSON должен быть объектом")
            result = self.detector.observe(request)
        except (json.JSONDecodeError, UnicodeDecodeError, ValueError) as error:
            self.send_response(400)
            self._add_cors_headers()
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.end_headers()
            self.wfile.write(json.dumps({"error": str(error)}).encode("utf-8"))
            return

        if result["routineDetected"]:
            message = (
                f"{result['action']} повторилось {result['occurrences']} раз "
                "за последние 10 минут"
            )
            print(f"[{datetime.now().isoformat()}] {message}", flush=True)
            show_windows_notification(message)

        response = json.dumps(result, ensure_ascii=False).encode("utf-8")
        self.send_response(200)
        self._add_cors_headers()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(response)))
        self.end_headers()
        self.wfile.write(response)

    def _add_cors_headers(self) -> None:
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Methods", "POST, OPTIONS")

    def log_message(self, format_string: str, *args: Any) -> None:
        print(
            f"[{datetime.now().isoformat()}] {self.address_string()} "
            f"{format_string % args}",
            flush=True,
        )


def run_server() -> None:
    detector = RoutineDetector()
    RoutineRequestHandler.detector = detector
    server = ThreadingHTTPServer((HOST, PORT), RoutineRequestHandler)
    print(
        f"Routine service listening on http://{HOST}:{PORT}/observe",
        flush=True,
    )
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nRoutine service stopped", flush=True)
    finally:
        server.server_close()


if __name__ == "__main__":
    run_server()
