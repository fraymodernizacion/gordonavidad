"""Export the local SQLite database without modifying it."""

import json
import os
import sqlite3
import sys
from pathlib import Path

if len(sys.argv) != 2:
    raise SystemExit("Uso: python3 deploy/exportar-respaldo.py /ruta/respaldo.json")

source = Path(__file__).resolve().parent.parent / ".gordo-operativo.sqlite3"
with sqlite3.connect(source.as_uri() + "?mode=ro", uri=True) as db:
    raw, = db.execute("SELECT datos FROM operativo").fetchone()

os.umask(0o077)
with Path(sys.argv[1]).open("x", encoding="utf-8") as dest:
    json.dump({"version": 1, "datos": json.loads(raw)}, dest, ensure_ascii=False)
