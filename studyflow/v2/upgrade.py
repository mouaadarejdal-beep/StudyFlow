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


def _validate(db):
    if db.execute("PRAGMA foreign_key_check").fetchone() or db.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
        raise ValueError("V3 database failed its integrity check.")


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
