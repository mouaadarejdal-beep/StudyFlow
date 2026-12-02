"""Publish a dedicated Studio V3 database while keeping its source available."""

import fcntl
import json
import os
import sqlite3
import tempfile
from contextlib import closing
from pathlib import Path
from uuid import uuid4

from .store import connect, initialize


VERSION = 3
STORAGE_SETTING = "studio.storage.v3"
STORAGE_SETTING_V4 = "studio.storage.v4"


def _validate(db):
    if db.execute("PRAGMA foreign_key_check").fetchone() or db.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
        raise ValueError("The upgraded database failed its integrity check.")


def upgrade(target, source):
    target, source = Path(target), Path(source)
    if target.resolve() == source.resolve():
        raise ValueError("Choose a V3 database path separate from V2.")
    target.parent.mkdir(parents=True, exist_ok=True)
    with target.with_name(target.name + ".lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        if target.exists():
            with closing(sqlite3.connect(target.resolve().as_uri() + "?mode=ro", uri=True)) as db:
                if db.execute("PRAGMA user_version").fetchone()[0] != VERSION:
                    raise ValueError("V3 destination already exists with an incompatible schema.")
            return target

        with tempfile.TemporaryDirectory(prefix=".studio-upgrade-", dir=target.parent) as temp:
            staging = Path(temp, "workspace.db")
            imported_v2 = source.exists()
            if imported_v2:
                with closing(sqlite3.connect(source.resolve().as_uri() + "?mode=ro", uri=True)) as previous:
                    if previous.execute("PRAGMA user_version").fetchone()[0] != 2:
                        raise ValueError("Expected a V2 source database.")
                    with closing(sqlite3.connect(staging)) as copy:
                        previous.backup(copy)
            else:
                initialize(staging)

            with closing(connect(staging)) as db, db:
                db.execute("BEGIN IMMEDIATE")
                db.execute("INSERT INTO settings(key,value) VALUES(?,?)", (
                    STORAGE_SETTING, json.dumps({"scope": uuid4().hex, "importV2": imported_v2}),
                ))
                db.execute("""
                    UPDATE jobs SET state=CASE WHEN kind='grade' AND result!='' THEN 'partial' ELSE 'failed' END,
                    error='This job was interrupted by the V3 upgrade. Retry when ready.'
                    WHERE state IN ('queued','running')
                """)
                db.execute(f"PRAGMA user_version={VERSION}")
                _validate(db)
            os.replace(staging, target)
    return target


def upgrade_v4(target, source, v2_source):
    target, source = Path(target), Path(source)
    if target.resolve() in (source.resolve(), Path(v2_source).resolve()):
        raise ValueError("Choose a V4 database path separate from V2 and V3.")
    target.parent.mkdir(parents=True, exist_ok=True)
    with target.with_name(target.name + ".lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        if target.exists():
            with closing(sqlite3.connect(target.resolve().as_uri() + "?mode=ro", uri=True)) as db:
                if db.execute("PRAGMA user_version").fetchone()[0] != 4:
                    raise ValueError("V4 destination already exists with an incompatible schema.")
            return target

        with tempfile.TemporaryDirectory(prefix=".studio-v4-upgrade-", dir=target.parent) as temp:
            staging = Path(temp, "workspace.db")
            if source.exists():
                with closing(sqlite3.connect(source.resolve().as_uri() + "?mode=ro", uri=True)) as old:
                    if old.execute("PRAGMA user_version").fetchone()[0] != VERSION:
                        raise ValueError("Expected a V3 source database.")
                    with closing(sqlite3.connect(staging)) as copy:
                        old.backup(copy)
            else:
                upgrade(staging, v2_source)
            with closing(connect(staging)) as db:
                db.executescript("BEGIN IMMEDIATE;\n" + Path(__file__).with_name("schema_v4.sql").read_text())
                with db:
                    old_config = db.execute("SELECT value FROM settings WHERE key=?", (STORAGE_SETTING,)).fetchone()
                    config = json.loads(old_config["value"]) if old_config else {}
                    db.execute("INSERT INTO settings(key,value) VALUES(?,?)", (
                        STORAGE_SETTING_V4, json.dumps({
                            "version": 4, "scope": uuid4().hex,
                            "previousScope": config.get("scope") if source.exists() else None,
                            "importV2": bool(config.get("importV2")),
                        }),
                    ))
                    db.execute("""
                        UPDATE jobs SET state=CASE WHEN kind='grade' AND result!='' THEN 'partial' ELSE 'failed' END,
                        error='This job was interrupted by the V4 upgrade. Retry when ready.'
                        WHERE state IN ('queued','running')
                    """)
                    _validate(db)
            os.replace(staging, target)
    return target
