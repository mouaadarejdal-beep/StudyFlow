import json
import os
import sqlite3
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def connect(path=None):
    path = Path(
        path or os.environ.get("STUDYFLOW_DB", ROOT.parent / "data/studyflow.db")
    )
    path.parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(path, timeout=15)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys=ON")
    version = db.execute("PRAGMA user_version").fetchone()[0]
    if version > 1:
        db.close()
        raise ValueError("This database requires a newer StudyFlow version.")
    if version == 0:
        db.execute("PRAGMA journal_mode=WAL")
        db.executescript((ROOT / "schema.sql").read_text())
    return db


def rows(db, sql, *params):
    return [dict(row) for row in db.execute(sql, params)]


def one(db, sql, *params):
    result = db.execute(sql, params).fetchone()
    return dict(result) if result else None


def export(db):
    with db:
        db.execute("BEGIN")
        tables = rows(
            db,
            "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'",
        )
        return json.dumps(
            {
                t["name"]: rows(
                    db, 'SELECT * FROM "' + t["name"].replace('"', '""') + '"'
                )
                for t in tables
            },
            ensure_ascii=False,
            indent=2,
        )
