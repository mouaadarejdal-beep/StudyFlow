"""V2 is a one-time branch of the V1 database. Publish complete migrations atomically."""

import fcntl
import os
import sqlite3
import tempfile
from contextlib import closing
from pathlib import Path

from studyflow import learning, planner
from studyflow.db import ROOT, one, rows

BASE = Path(__file__).parent


def v2_path():
    return Path(os.environ.get("STUDYFLOW_V2_DB", ROOT.parent / "data/studyflow-v2.db"))


def v3_path():
    return Path(os.environ.get("STUDYFLOW_V3_DB", ROOT.parent / "data/studyflow-v3.db"))


def path():
    v4 = os.environ.get("STUDYFLOW_V4_DB")
    if v4:
        return Path(v4)
    return v3_path() if os.environ.get("STUDYFLOW_V3_DB") else v2_path()


def initialize(target=None, source=None):
    dst = Path(target or v2_path())
    src = Path(
        source or os.environ.get("STUDYFLOW_DB", ROOT.parent / "data/studyflow.db")
    )
    if dst.resolve() == src.resolve():
        raise ValueError("Choose a separate V2 database path.")
    dst.parent.mkdir(parents=True, exist_ok=True)
    with (dst.parent / (dst.name + ".lock")).open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        if dst.exists():
            with closing(sqlite3.connect(dst)) as db:
                if db.execute("PRAGMA user_version").fetchone()[0] != 2:
                    raise ValueError(
                        "V2 destination already exists with an incompatible schema."
                    )
            return dst
        fd, name = tempfile.mkstemp(dir=dst.parent, prefix=".migration-")
        os.close(fd)
        try:
            with closing(sqlite3.connect(name)) as db:
                if src.exists():
                    with closing(
                        sqlite3.connect(src.resolve().as_uri() + "?mode=ro", uri=True)
                    ) as old:
                        if old.execute("PRAGMA user_version").fetchone()[0] != 1:
                            raise ValueError("Expected V1 source database.")
                        old.backup(db)
                    backup = dst.parent / "checkpoints"
                    backup.mkdir(exist_ok=True)
                    fd, bname = tempfile.mkstemp(
                        prefix="v1-snapshot-", suffix=".db", dir=backup
                    )
                    os.close(fd)
                    with closing(sqlite3.connect(bname)) as saved:
                        db.backup(saved)
                        if (
                            saved.execute("PRAGMA integrity_check").fetchone()[0]
                            != "ok"
                        ):
                            raise ValueError("V1 snapshot failed its integrity check.")
                else:
                    db.executescript((ROOT / "schema.sql").read_text())
                db.execute("PRAGMA foreign_keys=ON")
                db.executescript((BASE / "schema.sql").read_text())
                if (
                    db.execute("PRAGMA foreign_key_check").fetchone()
                    or db.execute("PRAGMA integrity_check").fetchone()[0] != "ok"
                ):
                    raise ValueError("Migration integrity check failed.")
            os.replace(name, dst)
        finally:
            Path(name).unlink(missing_ok=True)
    return dst


def connect(target=None):
    db = sqlite3.connect(target or path(), timeout=12, check_same_thread=False)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys=ON")
    return db


def workspace(db, wid):
    w = one(
        db,
        "SELECT w.*,s.objective,s.minutes,s.level,s.depth FROM workspaces w JOIN subjects s ON w.subject_id=s.id WHERE w.id=?",
        wid,
    )
    if not w:
        raise LookupError("Workspace unavailable.")
    return w


def scoped(db, wid, kind, ident):
    queries = {
        "concept": learning.CONTEXT
        + " JOIN workspaces w ON w.subject_id=s.id WHERE w.id=? AND c.id=?",
        "module": "SELECT m.* FROM modules m JOIN workspaces w ON m.subject_id=w.subject_id WHERE w.id=? AND m.id=?",
        "chunk": "SELECT c.*,r.title,r.id AS resource_id FROM chunks c JOIN resources r ON r.document_id=c.document_id WHERE r.wid=? AND c.id=?",
        "question": "SELECT q.* FROM questions q JOIN concepts c ON c.id=q.concept_id JOIN modules m ON m.id=c.module_id JOIN workspaces w ON w.subject_id=m.subject_id WHERE w.id=? AND q.id=?",
        **{
            k: f"SELECT * FROM {table} WHERE wid=? AND id=?"
            for k, table in {
                "note": "notes",
                "resource": "resources",
                "task": "tasks",
                "card": "cards",
                "job": "jobs",
                "proposal": "proposals",
                "exam": "exams",
            }.items()
        },
    }
    item = one(db, queries[kind], wid, ident)
    if not item:
        raise LookupError("Item unavailable in this workspace.")
    return item


def add_workspace(db, name, template, objective, minutes, level, depth, starter=False):
    with db:
        sid = db.execute(
            "INSERT INTO subjects(name,level,objective,minutes,depth) VALUES(?,?,?,?,?)",
            (name, level, objective or name, minutes, depth),
        ).lastrowid
        wid = db.execute(
            "INSERT INTO workspaces(subject_id,name,template) VALUES(?,?,?)",
            (sid, name, template),
        ).lastrowid
        if starter:
            headings = {
                "University subject": [
                    "Course objectives",
                    "Lecture notes",
                    "Reading list",
                ],
                "Concept study": ["Definition", "Worked example", "Open questions"],
                "Learning project": ["Learning objective", "Milestones", "Reflection"],
                "Programming project": ["Problem statement", "Design", "Experiments"],
                "Exam preparation": ["Syllabus", "Topics to revisit", "Exam dates"],
                "Independent research": ["Research question", "Sources", "Findings"],
            }[template]
            db.execute(
                "INSERT INTO notes(wid,title,body) VALUES(?,?,?)",
                (wid, name + " notebook", "\n\n".join("## " + h for h in headings)),
            )
        return wid


def state(db, wid):
    w = workspace(db, wid)
    return dict(
        workspace=w,
        modules=rows(
            db,
            "SELECT * FROM modules WHERE subject_id=? ORDER BY position",
            w["subject_id"],
        ),
        concepts=[
            c for c in planner.inventory(db) if c["subject_id"] == w["subject_id"]
        ],
        notes=rows(
            db,
            "SELECT id,title,folder,tags,language,version,concept_id,resource_id,anchor,updated_at FROM notes WHERE wid=? ORDER BY updated_at DESC,id DESC",
            wid,
        ),
        resources=rows(
            db,
            "SELECT id,title,kind,url,folder,tags,document_id,created_at FROM resources WHERE wid=? ORDER BY id DESC",
            wid,
        ),
        tasks=rows(
            db, "SELECT * FROM tasks WHERE wid=? ORDER BY done,due='',due,id", wid
        ),
        cards=rows(db, "SELECT * FROM cards WHERE wid=? ORDER BY due,id", wid),
        focus=rows(db, "SELECT * FROM focus WHERE wid=? ORDER BY id DESC", wid),
        exams=rows(db, "SELECT * FROM exams WHERE wid=? ORDER BY id DESC", wid),
        jobs=rows(
            db,
            "SELECT id,kind,state,error,created_at FROM jobs WHERE wid=? ORDER BY id DESC LIMIT 40",
            wid,
        ),
        jobs_pending=bool(one(db, "SELECT 1 FROM jobs WHERE wid=? AND state IN ('queued','running') LIMIT 1", wid)),
        proposals=rows(
            db,
            "SELECT * FROM proposals WHERE wid=? AND state='pending' ORDER BY id DESC",
            wid,
        ),
    )
