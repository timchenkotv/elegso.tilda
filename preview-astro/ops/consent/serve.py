"""Anonymous cookie preferences for the Astro host, using the shared receipt format."""
import json
import sqlite3
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import privacy_consent


class Server(ThreadingHTTPServer):
    allowed_origin = "https://site.elegso.ru"
    privacy_version = privacy_consent.CURRENT_VERSION
    privacy_db_path = Path("/var/lib/elegso-preview-consent/receipts.sqlite3")
    legal_public_root = Path("/srv/www/elegso.ru/generated-legal/current")
    next_prune = 0

    def service_actions(self):
        now = time.monotonic()
        if now >= self.next_prune:
            try:
                privacy_consent.prune(self.privacy_db_path)
                self.next_prune = now + 86400
            except (sqlite3.Error, OSError):
                self.next_prune = now + 300


class Handler(BaseHTTPRequestHandler):
    timeout = 10

    @property
    def app(self):
        return self.server

    def send_json(self, data, status=200):
        body = json.dumps(data).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        privacy_consent.handle(self)

    def do_GET(self):
        if self.path == "/health":
            self.send_json({"ok": True})
        else:
            self.send_json({"error": "not_found"}, 404)

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    with Server(("127.0.0.1", 8785), Handler) as server:
        server.serve_forever(poll_interval=3)
