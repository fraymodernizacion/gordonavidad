import json
import os
import sqlite3
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DB = Path(os.environ.get("GORDO_DB", ROOT.parent / ".gordo-operativo.sqlite3"))
os.umask(0o077)
EMPTY = {"dirigentes": [], "bonos": {}, "movimientos": []}
LIMIT = 15 * 1024 * 1024
ASSETS = {
    "/": ("operativo.html", "text/html"),
    "/gordo.html": ("operativo.html", "text/html"),
    "/operativo.js": ("operativo.js", "text/javascript"),
    "/operativo.css": ("operativo.css", "text/css"),
    "/gordo-model.js": ("gordo-model.js", "text/javascript"),
    "/cupon-arte.webp": ("cupon-arte.webp", "image/webp"),
}


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        asset = ASSETS.get(self.path)
        if not asset:
            self.send_error(404)
            return
        filename, content_type = asset
        self.send_bytes(200, content_type, (ROOT / filename).read_bytes())

    def send_bytes(self, status, content_type, payload):
        self.send_response(status)
        self.send_header("Content-Type", content_type if content_type.startswith("image/") else content_type + "; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(payload)

    def reply(self, status, payload):
        self.send_bytes(status, "application/json", json.dumps(payload).encode())

    def do_POST(self):
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not self.headers.get("Content-Type", "").startswith("application/json") or not 0 < size <= LIMIT:
                raise ValueError()
            body = json.loads(self.rfile.read(size))
            operador = body.get("operador") if isinstance(body, dict) else None
            if not isinstance(operador, str) or len(operador) > 120 or len(operador.split()) < 2 \
                    or not all(c.isalpha() or c in " .-'’" for c in operador):
                self.reply(400, {"error": "Ingresá tu nombre y apellido."})
                return
            with sqlite3.connect(DB, timeout=10) as db:
                if self.path == "/api/estado":
                    version, raw = db.execute("SELECT version, datos FROM operativo").fetchone()
                    self.reply(200, {"version": version, "datos": json.loads(raw)})
                elif self.path == "/api/guardar":
                    data = body["datos"]
                    if not isinstance(data["bonos"], dict) or not isinstance(data["dirigentes"], list) or not isinstance(data["movimientos"], list):
                        raise ValueError()
                    # Compare-and-swap keeps stale clients from overwriting another station's work.
                    cursor = db.execute(
                        "UPDATE operativo SET datos=?, version=version+1 WHERE version=?",
                        (json.dumps(data, ensure_ascii=False), body["version"]),
                    )
                    db.commit()
                    status = 200 if cursor.rowcount else 409
                    self.reply(status, {"ok": status == 200})
                else:
                    self.reply(404, {"error": "Operación desconocida."})
        except (ValueError, KeyError, TypeError):
            self.reply(400, {"error": "La solicitud no es válida."})
        except sqlite3.Error:
            self.reply(503, {"error": "No se pudo acceder a la base. Volvé a intentar."})


if __name__ == "__main__":
    with sqlite3.connect(DB) as db:
        db.execute("CREATE TABLE IF NOT EXISTS operativo (version INTEGER NOT NULL, datos TEXT NOT NULL)")
        if db.execute("SELECT COUNT(*) FROM operativo").fetchone()[0] == 0:
            db.execute("INSERT INTO operativo VALUES (0, ?)", (json.dumps(EMPTY),))
    host = os.environ.get("GORDO_BIND", "127.0.0.1")
    port = int(os.environ.get("GORDO_PORT", "5176"))
    server = ThreadingHTTPServer((host, port), Handler)
    print(f"Operativo en {host}:{port}", flush=True)
    server.serve_forever()
