import asyncio
import json
import os
import tempfile
import threading
import time
import unittest
from contextlib import closing
from pathlib import Path
from unittest.mock import patch

import httpx
import pymupdf

from studyflow import assessment, learning
from studyflow.ai import AIError
from studyflow.db import connect as v1
from studyflow.db import export, one, rows
from studyflow.v2 import tools
from studyflow.v2.api import app
from studyflow.v2.models import RequestJob
from studyflow.v2.queue import ANSWER_FORMAT, Queue, StreamProvider
from studyflow.v2.store import add_workspace, connect, initialize


class Migration(unittest.TestCase):
    def test_full_history_and_unlinked_document(self):
        with tempfile.TemporaryDirectory() as d:
            old = Path(d) / "old.db"
            new = Path(d) / "new.db"
            with closing(v1(old)) as db:
                sid = learning.subject(
                    db, "Python", "Beginner", "Learn lists", 20, "Core"
                )
                with db:
                    mid = db.execute(
                        "INSERT INTO modules(subject_id,title,position) VALUES(?,'Lists',0)",
                        (sid,),
                    ).lastrowid
                    cid = learning.insert_concept(
                        db, mid, "Indexing", "Read items", 5, "Tables"
                    )
                    db.execute(
                        "INSERT INTO materials(concept_id,kind,content) VALUES(?,'Understand','Lesson')",
                        (cid,),
                    )
                    q = db.execute(
                        "INSERT INTO questions(concept_id,stage,kind,prompt,options,expected,rationale) VALUES(?,'Practice','Mathematics','2+3','[]','5','Addition')",
                        (cid,),
                    ).lastrowid
                    db.execute(
                        "INSERT INTO documents(name,format,pages) VALUES('legacy.txt','.txt',1)"
                    )
                    db.execute(
                        "INSERT INTO chunks(document_id,page,position,content) VALUES(1,1,0,'excerpt')"
                    )
                assessment.evaluate(db, None, q, "4")
                data = json.loads(export(db))
            initialize(new, old)
            initialize(new, old)
            with closing(connect(new)) as db:
                for table, original in data.items():
                    actual = rows(db, "SELECT * FROM " + table)
                    self.assertTrue(all(row in actual for row in original), table)
                self.assertEqual(one(db, "SELECT count(*) n FROM resources")["n"], 1)
                self.assertFalse(rows(db, "PRAGMA foreign_key_check"))
            with closing(v1(old)) as db:
                self.assertEqual(data, json.loads(export(db)))
            self.assertEqual(len(list((Path(d) / "checkpoints").glob("*.db"))), 1)
            with self.assertRaises(ValueError):
                initialize(old, old)


class Api(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.patch = patch.dict(
            os.environ,
            STUDYFLOW_DB=self.tmp.name + "/old",
            STUDYFLOW_V2_DB=self.tmp.name + "/new",
            STUDYFLOW_V3_DB="",
            STUDYFLOW_V4_DB="",
        )
        self.patch.start()

        # Sandboxed selectors may not receive cross-thread wakeup bytes.
        async def heartbeat():
            while True:
                await asyncio.sleep(0.01)

        self.beat = asyncio.create_task(heartbeat())
        self.life = app.router.lifespan_context(app)
        await self.life.__aenter__()
        self.client = httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://testserver",
            headers={"X-StudyFlow": "local"},
        )
        for n in ("Python", "Private research"):
            r = await self.client.post("/api/workspaces", json={"name": n})
            self.assertEqual(r.status_code, 200, r.text)
        self.w = "/api/workspaces/1"

    async def asyncTearDown(self):
        await self.client.aclose()
        await self.life.__aexit__(None, None, None)
        self.beat.cancel()
        self.patch.stop()
        self.tmp.cleanup()

    async def test_scoped_autosave_and_search(self):
        c = self.client
        w = self.w
        nid = (
            await c.post(w + "/notes", json=dict(title="Draft", body="original"))
        ).json()["id"]
        p = dict(title="Draft", body="updated phrase", version=1, tags="algorithms")
        self.assertEqual(
            (await c.put(w + f"/notes/{nid}", json=p)).json()["version"], 2
        )
        self.assertEqual((await c.put(w + f"/notes/{nid}", json=p)).status_code, 409)
        self.assertEqual(
            (await c.get("/api/workspaces/2/notes/" + str(nid))).status_code, 404
        )
        self.assertEqual((await c.get("/api/search?q=updated")).json()[0]["id"], nid)
        self.assertEqual(
            (
                await c.post(
                    "/api/workspaces/2/jobs",
                    json=dict(kind="companion", prompt="read", note_id=nid),
                )
            ).status_code,
            404,
        )
        self.assertEqual(
            (await c.patch(w, json=dict(name="Archive", archived=True))).status_code,
            200,
        )
        self.assertEqual((await c.get("/api/search?q=updated")).json(), [])

    async def test_resource_readers_and_markdown(self):
        with pymupdf.open() as doc:
            doc.new_page().insert_text((72, 72), "First page")
            doc.new_page().insert_text((72, 72), "Second page")
            raw = doc.tobytes()
        c = self.client
        w = self.w
        rid = (await c.post(w + "/files?name=course.pdf", content=raw)).json()["id"]
        resource = (await c.get(w + f"/resources/{rid}")).json()
        self.assertTrue(resource["has_file"])
        excerpt = (
            await c.get(w + "/chunks/" + str(resource["chunks"][1]["id"]))
        ).json()
        self.assertEqual((excerpt["content"], excerpt["page"]), ("Second page", 2))
        self.assertEqual((await c.get(w + f"/resources/{rid}/file")).content, raw)
        self.assertEqual(
            (
                await c.post(
                    w + "/links", json=dict(title="Bad", url="javascript:alert(1)")
                )
            ).status_code,
            422,
        )
        html = (
            await c.post(
                "/api/preview", json="<script>bad</script>\n\n$x^2$\n\n- [x] done"
            )
        ).json()["html"]
        self.assertNotIn("<script>", html)
        self.assertIn('class="tex"', html)
        self.assertIn("checkbox", html)

    async def test_offline_tasks_focus_cards_and_scoped_api(self):
        c = self.client
        w = self.w
        for path, p in [
            ("/tasks", dict(title="Assignment", due="2026-12-01")),
            ("/cards", dict(front="Stack?", back="LIFO")),
        ]:
            self.assertEqual((await c.post(w + path, json=p)).status_code, 200)
        self.assertEqual(
            (await c.post(w + "/cards/1/review?remembered=true")).status_code, 200
        )
        self.assertEqual(
            (await c.post(w + "/cards/1/review?remembered=true")).status_code, 422
        )
        await c.post(w + "/focus?minutes=15")
        self.assertEqual((await c.post("/api/workspaces/2/focus")).status_code, 409)
        with closing(connect()) as db:
            self.assertIsNone(one(db, "SELECT ended FROM focus")["ended"])
        await c.post(w + "/focus/stop")
        self.assertIsNotNone((await c.get(w)).json()["focus"][0]["ended"])
        self.assertEqual(
            (await c.get(w + "/plan")).json()["task"]["title"], "Assignment"
        )
        self.assertEqual(
            (
                await c.post(
                    w + "/tasks",
                    json=dict(title="x"),
                    headers={"Origin": "https://external.example"},
                )
            ).status_code,
            403,
        )

    async def test_path_to_revision_through_job_api(self):
        from tests.test_core import CONCEPT, MC

        responses = iter(
            [
                {"modules": ["Fundamentals"]},
                {"concepts": [CONCEPT]},
                {"markdown": "Fixture lesson"},
                MC,
                {"tool": "task", "args": {"title": "Review indexing"}},
            ]
        )

        class Fixture:
            model = "explicit test fixture"

            def __init__(self, check, emit):
                self.check = check

            def chat(self, messages, schema, settings):
                self.check()
                return json.dumps(next(responses))

        app.state.queue.provider = Fixture

        async def run(**payload):
            res = await self.client.post(self.w + "/jobs", json=payload)
            self.assertEqual(res.status_code, 202, res.text)
            for _ in range(100):
                job = (
                    await self.client.get(self.w + "/jobs/" + str(res.json()["id"]))
                ).json()
                if job["state"] not in ("running", "queued"):
                    break
                await asyncio.sleep(0.01)
            self.assertEqual(job["state"], "done", job["error"])
            return json.loads(job["result"])

        await run(kind="outline")
        await run(kind="module", module_id=1)
        self.assertEqual(await run(kind="lesson", concept_id=1), "Fixture lesson")
        self.assertEqual(await run(kind="lesson", concept_id=1), "Fixture lesson")
        qid = await run(kind="question", concept_id=1, stage="Practice")
        attempt = await run(kind="grade", question_id=qid, prompt="{}")
        self.assertEqual(attempt["score"], 0)
        view = (await self.client.get(self.w)).json()
        c = view["concepts"][0]
        self.assertEqual((c["status"], c["mistakes"]), ("Needs review", 1))
        plan = (await self.client.get(self.w + "/plan")).json()
        self.assertEqual(plan["concept"]["id"], c["id"])
        proposed = await run(
            kind="proposal",
            role="Study planner",
            prompt="Draft a review task",
            concept_id=c["id"],
        )
        self.assertFalse((await self.client.get(self.w)).json()["tasks"])
        await self.client.post(
            self.w + f"/proposals/{proposed['proposal']}?approve=true"
        )
        self.assertEqual(
            (await self.client.get(self.w)).json()["tasks"][0]["title"],
            "Review indexing",
        )

    async def test_completed_job_event_stream(self):
        with closing(connect()) as db, db:
            jid = db.execute(
                "INSERT INTO jobs(wid,kind,params,state,result) VALUES(1,'companion','{}','done',?)",
                (json.dumps("saved response"),),
            ).lastrowid
        response = await self.client.get(self.w + f"/jobs/{jid}/stream")
        self.assertEqual(response.status_code, 200)
        self.assertIn("text/event-stream", response.headers["content-type"])
        event = json.loads(response.text.removeprefix("data: ").strip())
        self.assertEqual(json.loads(event["result"]), "saved response")

    async def test_template_notes_and_code_history(self):
        c = self.client
        w = await c.post(
            "/api/workspaces",
            json={
                "name": "Compiler",
                "template": "Programming project",
                "starter": True,
            },
        )
        p = "/api/workspaces/" + str(w.json()["id"])
        s = (await c.get(p)).json()
        n = (await c.get(p + "/notes/" + str(s["notes"][0]["id"]))).json()
        self.assertIn("Problem statement", n["body"])
        fid = (
            await c.post(
                p + "/notes",
                json=dict(
                    title="sample.c", language="c", body="int main(void) { return 0; }"
                ),
            )
        ).json()["id"]
        runs = p + f"/notes/{fid}/runs"
        await c.post(runs, json={"stdin": "", "stdout": "exit 0"})
        self.assertEqual((await c.get(runs)).json()[0]["stdout"], "exit 0")
        r = await c.post(
            p + "/links",
            json={
                "title": "Class recording",
                "kind": "Video",
                "url": "https://example.org/lecture",
            },
        )
        rpath = p + "/resources/" + str(r.json()["id"])
        await c.patch(
            rpath,
            json={"title": "Lecture 1", "body": "Supplied transcript", "tags": "loops"},
        )
        self.assertEqual((await c.get(rpath)).json()["body"], "Supplied transcript")

    async def test_exams_enforce_time_and_deterministic_scoring(self):
        with closing(connect()) as db, db:
            db.execute(
                "INSERT INTO modules(subject_id,title,position) VALUES(1,'Intro',0)"
            )
            learning.insert_concept(db, 1, "Count", "Count items", 5, "Count samples")
            db.execute(
                "INSERT INTO questions(concept_id,kind,stage,prompt,options,expected,rationale) VALUES(1,'Mathematics','Evaluate','4+1','[]','5','Sum')"
            )
            db.execute("INSERT INTO exams(wid,title,minutes) VALUES(1,'Timed',1)")
            db.execute("INSERT INTO exam_items(exam_id,qid) VALUES(1,1)")
        p = self.w + "/exams/1"
        c = self.client
        self.assertEqual((await c.put(p + "/answers/1", json="5")).status_code, 422)
        await c.post(p + "/start")
        self.assertEqual((await c.put(p + "/answers/1", json="5.00")).status_code, 200)
        with closing(connect()) as db, db:
            db.execute("UPDATE exams SET started=started-65")
        self.assertEqual((await c.put(p + "/answers/1", json="4")).status_code, 422)
        j = (await c.post(p + "/finish")).json()["id"]
        for _ in range(100):
            if (await c.get(self.w + "/jobs/" + str(j))).json()["state"] == "done":
                break
            await asyncio.sleep(0.02)
        self.assertEqual((await c.get(p)).json()["items"][0]["score"], 100)
        await c.post(p + "/finish")
        await asyncio.sleep(0.2)
        with closing(connect()) as db:
            self.assertEqual(
                db.execute("SELECT count(*) FROM answers").fetchone()[0], 1
            )


class AgentAndQueue(unittest.TestCase):
    def setUp(self):
        t = tempfile.TemporaryDirectory()
        self.addCleanup(t.cleanup)
        self.path = initialize(Path(t.name) / "v2", Path(t.name) / "absent")
        self.db = connect(self.path)
        self.addCleanup(self.db.close)
        for name in ("A", "B"):
            add_workspace(self.db, name, "Concept study", name, 20, "Beginner", "Core")

    def test_arguments_permissions_and_atomic_approval(self):
        d = self.db
        for role, t, args in [
            ("Tutor", "task", {"title": "invalid"}),
            ("Study planner", "task", {"title": "t", "sql": "x"}),
            ("Research assistant", "note", {"id": 900}),
        ]:
            with self.assertRaises((ValueError, LookupError)):
                tools.execute(d, 1, None, role, t, args)
        self.assertEqual(
            len(rows(d, "SELECT * FROM tool_log WHERE status='failed'")), 3
        )
        p = tools.execute(
            d, 1, None, "Study planner", "task", {"title": "Study loops"}
        )["proposal"]
        self.assertFalse(rows(d, "SELECT * FROM tasks"))
        with self.assertRaises(LookupError):
            tools.decide(d, 2, p, True)
        tools.decide(d, 1, p, True)
        tools.decide(d, 1, p, True)
        self.assertEqual(len(rows(d, "SELECT * FROM tasks")), 1)
        p = tools.execute(
            d, 1, None, "Tutor", "flashcards", {"cards": [{"front": "a", "back": "b"}]}
        )["proposal"]
        tools.decide(d, 1, p, False)
        self.assertFalse(rows(d, "SELECT * FROM cards"))
        with d:
            d.execute(
                "INSERT INTO notes(wid,title,body) VALUES(2,'secret','private body')"
            )
        with self.assertRaises(LookupError):
            tools.context(d, 1, RequestJob(kind="companion", note_id=1, prompt="read"))
        sources = tools.context(
            d, 1, RequestJob(kind="companion", selected="x" * 2400, prompt="hi")
        )
        self.assertLessEqual(sum(len(s["text"]) for s in sources), 4100)
        self.assertNotIn("private body", json.dumps(sources))

    def test_companion_uses_only_relevant_excerpts(self):
        with self.db:
            self.db.execute("INSERT INTO notes(wid,title,body,language) VALUES(1,'square.py','def square(x): return x*x','python')")
        greeting = RequestJob(kind="companion", note_id=1, prompt="hey!")
        self.assertEqual(tools.context(self.db, 1, greeting), [])
        question = RequestJob(kind="companion", note_id=1, selected="x*x", prompt="What does this return?")
        self.assertEqual(tools.context(self.db, 1, question), [{"source": "Selected text", "text": "x*x"}])
        self.assertEqual(tools.search(self.db, 1, "square")[0]["language"], "python")

    def test_companion_stream_decodes_only_final_answer(self):
        import io
        from studyflow.ai import DEFAULTS

        text = 'Step 1: x² = x*x.\n```python\nprint("👋")\n```'
        content = json.dumps({"answer": text})
        packets = [{"message": {"thinking": "private thought", "content": ""}}]
        packets.extend({"message": {"content": char}} for char in content)
        packets[-1]["done"] = True
        stream = io.BytesIO(b"\n".join(json.dumps(p).encode() for p in packets))
        chunks = []
        with patch("studyflow.v2.queue.urlopen", return_value=stream):
            raw = StreamProvider(lambda: None, chunks.append).chat([], ANSWER_FORMAT, DEFAULTS)
        self.assertEqual(json.loads(raw)["answer"], text)
        self.assertEqual("".join(chunks), text)
        self.assertGreater(len(chunks), 1)
        with patch("studyflow.v2.queue.urlopen", return_value=io.BytesIO(b'{"message":{"thinking":"private"},"done":true}')):
            with self.assertRaises(AIError):
                StreamProvider(lambda: None, self.fail).chat([], ANSWER_FORMAT, DEFAULTS)

    def test_queue_stream_cancel_failure_recovery(self):
        d = self.db
        gate = threading.Event()
        entered = threading.Event()
        calls = []

        class Provider:
            def __init__(self, check, emit):
                self.check, self.emit = check, emit

            def chat(self, messages, schema, settings):
                calls.append(1)
                self.emit("partial")
                entered.set()
                gate.wait(3)
                self.check()
                if len(calls) == 2:
                    raise AIError("offline")
                return json.dumps({"answer": "test result"})

        with d:
            d.execute(
                "INSERT INTO jobs(wid,kind,params,state) VALUES(1,'companion','{}','running')"
            )
        q = Queue(self.path, Provider)
        q.start()
        self.addCleanup(q.close)
        req = RequestJob(kind="companion", prompt="Explain")
        first = q.submit(d, 1, req)
        second = q.submit(d, 1, req)
        self.assertTrue(entered.wait(2))
        self.assertEqual(
            one(d, "SELECT partial FROM jobs WHERE id=?", first)["partial"], "partial"
        )
        self.assertEqual(
            one(d, "SELECT state FROM jobs WHERE id=?", second)["state"], "queued"
        )
        with d:
            d.execute("UPDATE jobs SET state='cancelled' WHERE id=?", (first,))
        gate.set()
        third = q.submit(d, 1, req)
        for _ in range(150):
            if one(d, "SELECT state FROM jobs WHERE id=?", third)["state"] == "done":
                break
            time.sleep(0.02)
        self.assertEqual(
            [r["state"] for r in rows(d, "SELECT state FROM jobs ORDER BY id")],
            ["failed", "cancelled", "failed", "done"],
        )

    def test_ollama_ndjson_transport(self):
        import io

        tokens = []
        fixture = b'{"message":{"content":"one "},"done":false}\n{"message":{"content":"two"},"done":true}\n'
        p = StreamProvider(lambda: None, tokens.append)
        from studyflow.ai import DEFAULTS

        with patch(
            "studyflow.v2.queue.urlopen", return_value=io.BytesIO(fixture)
        ) as post:
            self.assertEqual(p.chat([], None, DEFAULTS), "one two")
            self.assertTrue(json.loads(post.call_args.args[0].data)["stream"])
        self.assertEqual(tokens, ["one ", "two"])
        with patch(
            "studyflow.v2.queue.urlopen",
            return_value=io.BytesIO(fixture.splitlines()[0]),
        ):
            with self.assertRaises(AIError):
                p.chat([], None, DEFAULTS)
