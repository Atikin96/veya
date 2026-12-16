#!/usr/bin/env python3
"""Deterministic Open Food Facts test double for the browser E2E suite (CI job "5 · E2E"); never used in production.

Serves GET /cgi/search.pl like the legacy OFF full-text search: the products of off_stub_products.json whose
product_name contains every word of `search_terms` (case-insensitive). The products are invented TEST DATA, all named
"E2E ..." so they cannot be mistaken for real records. Special query: a term "e2e-error" answers HTTP 500 (provider
failure). Standard library only.

    python3 infra/e2e/off_stub.py [port]        # default 8090
"""
import json
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

PRODUCTS = json.loads((Path(__file__).resolve().parent / "off_stub_products.json").read_text(encoding="utf-8"))


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):  # noqa: N802 (http.server API)
        url = urlparse(self.path)
        if url.path == "/health":
            return self.answer(200, {"status": "UP"})
        if url.path != "/cgi/search.pl":
            return self.answer(404, {"error": "not found"})
        terms = parse_qs(url.query).get("search_terms", [""])[0].lower().split()
        if "e2e-error" in terms:
            return self.answer(500, {"error": "stub failure"})
        found = [p for p in PRODUCTS if all(t in p.get("product_name", "").lower() for t in terms)]
        return self.answer(200, {"count": len(found), "page": 1, "products": found})

    def answer(self, status, body):
        data = json.dumps(body).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, fmt, *args):  # one line per request, no query text
        sys.stderr.write("off-stub %s %s\n" % (self.command, urlparse(self.path).path))


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8090
    ThreadingHTTPServer(("0.0.0.0", port), Handler).serve_forever()
