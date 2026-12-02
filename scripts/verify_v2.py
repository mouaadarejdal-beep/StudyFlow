"""Start a disposable local workspace, exercise Chrome and optionally real Qwen."""

import json
import os
import sqlite3
import subprocess
import sys
import tempfile
import time
from contextlib import closing
from pathlib import Path
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]


def call(origin, path, body=None):
    req = Request(
        origin + "/api" + path,
        data=json.dumps(body).encode() if body is not None else None,
        headers={"Content-Type": "application/json", "X-StudyFlow": "local"},
    )
    with urlopen(req, timeout=12) as r:
        return json.load(r)


def main(live):
    with tempfile.TemporaryDirectory(prefix="studyflow-v2-verify-") as d:
        env = dict(
            os.environ,
            STUDYFLOW_V2_DB=d + "/new.db",
            STUDYFLOW_DB=d + "/unused.db",
            STUDYFLOW_FRONTEND_PORT="5175",
            STUDYFLOW_BACKEND_PORT="8766",
        )
        env.pop("STUDYFLOW_V3_DB", None)
        env.pop("STUDYFLOW_V4_DB", None)
        origin = "http://127.0.0.1:5175"
        import socket

        for port in (5175, 8766):
            with socket.socket() as probe:
                probe.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
                probe.bind(("127.0.0.1", port))
        proc = subprocess.Popen([str(ROOT / "launch_v2.sh")], cwd=ROOT, env=env)
        try:
            for _ in range(100):
                if proc.poll() is not None:
                    raise RuntimeError("Verifier servers stopped during startup.")
                try:
                    if call(origin, "/workspaces") == []:
                        break
                except OSError:
                    pass
                time.sleep(0.15)
            else:
                raise RuntimeError("Disposable workspace did not start.")
            wid = call(
                origin,
                "/workspaces",
                {"name": "Browser verification", "objective": "Study Python functions"},
            )["id"]
            if os.environ.get("STUDYFLOW_STYLE_CAPTURE"):
                import pymupdf

                # A generated two-page fixture only enters the verifier's temporary database.
                with pymupdf.open() as document:
                    for title, text in [
                        ("Sampling a function", "A sample pairs an input value with a measured output."),
                        ("Linear regression", "A least-squares line minimizes the sum of squared residuals."),
                    ]:
                        page = document.new_page()
                        page.insert_text((60, 85), title, fontsize=22)
                        page.insert_text((60, 125), text)
                    request = Request(
                        origin + f"/api/workspaces/{wid}/files?name=Regression.pdf",
                        data=document.tobytes(),
                        headers={"X-StudyFlow": "local", "Content-Type": "application/pdf"},
                    )
                    with urlopen(request, timeout=12) as response:
                        resource_id = json.load(response)["id"]
            else:
                resource_id = ""
            subprocess.run(
                ["node", "scripts/walkthrough.mjs", origin, str(wid), str(resource_id)],
                cwd=ROOT,
                check=True,
                timeout=160,
            )
            review = call(origin, "/workspaces", {"name": "Numerical methods"})["id"]
            notes = f"/workspaces/{review}/notes"
            code = call(origin, notes, {"title": "least_squares_residual_analysis.py", "language": "python",
                                         "body": "def square(x):\n    return x * x"})["id"]
            note = call(origin, notes, {"title": "Lecture notes", "body": "Review the normal equation."})["id"]
            with closing(sqlite3.connect(env["STUDYFLOW_V2_DB"])) as db, db:
                # An explicitly seeded stream exercises SSE, cancellation and history offline.
                partial = "\n".join(f"Observation {n}: browser stream fixture." for n in range(180))
                job_id = db.execute(
                    "INSERT INTO jobs(wid,kind,params,state,partial) VALUES(?,'companion',?,'running',?)",
                    (review, json.dumps({"prompt": "Summarize the observations."}), partial),
                ).lastrowid
                legacy = db.execute(
                    "INSERT INTO jobs(wid,kind,params,state,result,sources) VALUES(?,'companion',?,'done',?,?)",
                    (review, json.dumps({"prompt": "hey"}), json.dumps("Original fixture output."),
                     json.dumps([{"source": "Workspace excerpt", "text": "Original source fixture."}])),
                ).lastrowid
                empty = db.execute(
                    "INSERT INTO jobs(wid,kind,params,state,result) VALUES(?,'companion',?,'done',?)",
                    (review, json.dumps({"prompt": "Empty fixture"}), json.dumps({"thinking":"unpublished"})),
                ).lastrowid
            subprocess.run(
                ["node", "scripts/review-workbench.mjs", origin, str(review), str(code), str(note), str(job_id), str(legacy), str(empty)],
                cwd=ROOT, env=env, check=True, timeout=180,
            )
            if live:
                if call(origin, "/status")["status"] != "Ready":
                    raise RuntimeError("qwen3:4b unavailable at 127.0.0.1:11434")
                base = f"/workspaces/{wid}"

                def generate(**args):
                    jid = call(origin, base + "/jobs", args)["id"]
                    print(f"Waiting for Qwen · {args['kind']} #{jid}", flush=True)
                    for _ in range(1000):
                        j = call(origin, base + f"/jobs/{jid}")
                        if j["state"] == "done":
                            return json.loads(j["result"])
                        if j["state"] in ("cancelled", "failed"):
                            raise RuntimeError(j["error"] or j["state"])
                        time.sleep(1)
                    raise RuntimeError("Generation exceeded verification deadline")

                generate(kind="outline")
                mod = call(origin, base)["modules"][0]
                generate(kind="module", module_id=mod["id"])
                cid = call(origin, base)["concepts"][0]["id"]
                generate(kind="lesson", concept_id=cid)
                qid = generate(kind="question", concept_id=cid, stage="Practice")
                with closing(sqlite3.connect(env["STUDYFLOW_V2_DB"])) as db:
                    key = db.execute(
                        "SELECT expected FROM questions WHERE id=?", (qid,)
                    ).fetchone()[0]
                grade = generate(kind="grade", question_id=qid, prompt=key)
                if grade["score"] != 100:
                    raise RuntimeError("Objective grading failed")
                result = generate(
                    kind="companion",
                    concept_id=cid,
                    prompt="Explain this concept with one Python example.",
                )
                if not result.strip():
                    raise RuntimeError("Empty response")
                print(
                    "Live Qwen path, lesson, practice, grading and streaming companion passed."
                )
        finally:
            proc.terminate()
            proc.wait(timeout=18)


if __name__ == "__main__":
    try:
        main("--offline" not in sys.argv)
    except (OSError, RuntimeError, subprocess.SubprocessError) as exc:
        sys.exit(f"Verification failed: {exc}")
