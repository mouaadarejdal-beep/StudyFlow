#!/usr/bin/env python3
"""Live verifier. Parent and child use separate Python processes and a temporary SQLite DB."""

import hashlib
import json
import os
import subprocess
import sys
import tempfile
from contextlib import closing
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from studyflow import assessment, learning, planner
from studyflow.ai import Engine, Ollama
from studyflow.db import connect, export, one, rows


def require(ok, message):
    if not ok:
        raise RuntimeError(message)


def digest(db):
    return hashlib.sha256(export(db).encode()).hexdigest()


def run_live():
    provider = Ollama()
    require(
        provider.status() == "Ready",
        "Cannot reach qwen3:4b at 127.0.0.1:11434. Check ollama list and ollama serve.",
    )
    with tempfile.TemporaryDirectory(prefix="studyflow-live-") as folder:
        path = Path(folder) / "verification.db"
        with closing(connect(path)) as db:
            ai = Engine(db, provider)
            print("Generating Python learning path…", flush=True)
            sid = learning.subject(
                db,
                "Python programming",
                "Beginner",
                "Use Python to analyze a list of measurements",
                20,
                "Core",
            )
            learning.outline(db, ai, sid)
            mod = one(
                db, "SELECT id FROM modules WHERE subject_id=? ORDER BY position", sid
            )
            learning.expand(db, ai, mod["id"])
            cid = planner.recommend(db)["id"]
            learning.visit(db, cid, "Understand")
            print("Generating lesson and exercise…", flush=True)
            lesson = learning.material(db, ai, cid, "Understand")
            require(bool(lesson.strip()), "Empty lesson")
            qid = assessment.question(db, ai, cid, "Multiple choice", "Practice")
            q = one(db, "SELECT * FROM questions WHERE id=?", qid)
            wrong = next(x for x in json.loads(q["options"]) if x != q["expected"])
            require(
                assessment.evaluate(db, ai, qid, wrong)["score"] == 0,
                "Incorrect response was accepted",
            )
            require(
                assessment.evaluate(db, ai, qid, q["expected"])["score"] == 100,
                "Correct response was rejected",
            )
            require(
                one(db, "SELECT score FROM mastery")["score"] == 100,
                "Missing mastery update",
            )
            require(one(db, "SELECT id FROM mistakes"), "Missing recorded mistake")
            rec = planner.recommend(db)
            explanation = ai.generate("recommendation", rec)["markdown"]
            print("Next session:", rec["title"], "—", explanation, flush=True)
            require(
                len(rows(db, "SELECT id FROM generations WHERE success=1")) >= 5,
                "Missing live generation records",
            )
            expected = digest(db)
        subprocess.run(
            [sys.executable, __file__, "--reopen", str(path), expected],
            check=True,
            env=dict(os.environ, STUDYFLOW_DB=str(path)),
        )
    print("Live Qwen workflow and fresh-process persistence checks passed.")


def reopen(path, expected):
    with closing(connect(path)) as db:
        require(digest(db) == expected, "Export changed across restart")
        require(not rows(db, "PRAGMA foreign_key_check"), "Broken foreign key")
        last = one(db, "SELECT concept_id,stage FROM sessions")
        require(last["stage"] == "Practice", "Saved session stage lost")
    from streamlit.testing.v1 import AppTest

    app = AppTest.from_file(str(ROOT / "app.py")).run(timeout=30)
    require(not app.exception and not app.error, "Dashboard failed after restart")
    next(b for b in app.sidebar.button if b.label == "Learning Workspace").click().run(
        timeout=30
    )
    require(not app.exception and not app.error, "Workspace failed after restart")
    require(
        any(r.label == "Session stage" and r.value == "Practice" for r in app.radio),
        "Application failed to resume Practice",
    )


if __name__ == "__main__":
    try:
        if len(sys.argv) == 4 and sys.argv[1] == "--reopen":
            reopen(sys.argv[2], sys.argv[3])
        else:
            run_live()
    except (RuntimeError, OSError, ValueError, subprocess.CalledProcessError) as exc:
        print(f"Verification failed: {exc}", file=sys.stderr)
        sys.exit(1)
