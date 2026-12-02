import asyncio
import os
import tempfile
import unittest
from contextlib import closing
from pathlib import Path
from unittest.mock import patch

import httpx
import pymupdf

from studyflow.db import one
from studyflow.v2 import disk_previews, readers, tools
from studyflow.v2.api import app
from studyflow.v2.models import Note
from studyflow.v2.store import add_workspace, connect, initialize
from studyflow.v2.upgrade import upgrade, upgrade_v4


def fixture_pdf():
    with pymupdf.open() as pdf:
        pdf.new_page().insert_text((72, 72), "First page")
        pdf.new_page().insert_text((72, 72), "Second page")
        pdf.set_page_labels([{"startpage": 0, "prefix": "TD-", "style": "D", "firstpagenum": 7}])
        return pdf.tobytes()


class SubjectFiles(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.temp = Path(directory.name)
        self.v2, self.v3, self.v4 = [self.temp / f"v{n}.db" for n in (2, 3, 4)]
        initialize(self.v2, self.temp / "absent")
        upgrade(self.v3, self.v2)
        with closing(connect(self.v3)) as db, db:
            for name in ("Algorithms", "Statistics"):
                add_workspace(db, name, "University subject", name, 25, "Beginner", "Core")
            self.note = tools.insert_note(db, 1, Note(title="Existing note", body="Original V3 text"))
            db.execute("UPDATE notes SET version=4 WHERE id=?", (self.note,))
            readers.upload(db, 1, "Original.pdf", fixture_pdf(), "", "")
            db.execute("UPDATE resources SET title='Renamed V3 resource' WHERE id=1")
            did = db.execute("INSERT INTO documents(name,format,pages,subject_id) VALUES('Extract.pdf','.pdf',1,1)").lastrowid
            db.execute("INSERT INTO chunks(document_id,page,position,content) VALUES(?,1,0,'Legacy extract')", (did,))
            db.execute("INSERT INTO resources(wid,document_id,title,kind) VALUES(1,?,'Extract.pdf','pdf')", (did,))
            db.execute("INSERT INTO tasks(wid,title,priority) VALUES(1,'Read lecture','High')")
        self.original = self.v3.read_bytes()
        self.root = self.temp / "course"
        self.root.mkdir()
        self.other = self.temp / "other"

        environment = patch.dict(os.environ, STUDYFLOW_V4_DB=str(self.v4), STUDYFLOW_V3_DB=str(self.v3),
                                 STUDYFLOW_V2_DB=str(self.v2), STUDYFLOW_DB=str(self.temp / "absent"))
        environment.start()
        self.addCleanup(environment.stop)
        heartbeat = asyncio.create_task(self._wake_loop())
        self.addCleanup(heartbeat.cancel)
        life = app.router.lifespan_context(app)
        await life.__aenter__()
        self.addAsyncCleanup(life.__aexit__, None, None, None)
        self.client = httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app, raise_app_exceptions=False), base_url="http://testserver",
            headers={"X-StudyFlow": "local"},
        )
        self.addAsyncCleanup(self.client.aclose)
        self.api = "/api/workspaces/1"

    async def _wake_loop(self):
        while True:
            await asyncio.sleep(0.01)

    async def call(self, method, path, body=None, *, status=200, **kwargs):
        response = await self.client.request(method, self.api + path, json=body, **kwargs)
        self.assertEqual(response.status_code, status, response.text[:1000])
        return response

    async def attach(self):
        return await self.call("PUT", "/subject-folder", {"path": str(self.root)})

    async def test_migration_publish_retries_without_overwriting_and_v3_opens(self):
        note_dir = self.root / "StudyFlow Notes"
        note_dir.mkdir()
        collision = note_dir / "Existing note.md"
        collision.write_text("Existing course material")
        with patch("studyflow.v2.disk._record", side_effect=RuntimeError("Interrupted after publish")):
            await self.call("PUT", "/subject-folder", {"path": str(self.root)}, status=500)
        self.assertEqual((await self.call("GET", "/subject-folder")).json()["pending"], 2)
        await self.attach()
        await self.attach()
        self.assertEqual(collision.read_text(), "Existing course material")
        self.assertEqual(sorted(file.name for file in note_dir.iterdir()), ["Existing note (2).md", "Existing note.md"])
        note = (await self.call("GET", f"/notes/{self.note}")).json()
        self.assertEqual((note["version"], note["body"]), (4, "Original V3 text"))
        self.assertEqual(Path(self.root, note["file_path"]).read_text(), "Original V3 text")
        pdf = await self.call("GET", "/resources/1/file", headers={"Range": "bytes=0-4"}, status=206)
        self.assertEqual(pdf.content, b"%PDF-")
        legacy = (await self.call("GET", "/resources/2")).json()
        self.assertFalse(legacy["has_file"])
        excerpt = (await self.call("GET", f"/chunks/{legacy['chunks'][0]['id']}")).json()
        self.assertEqual(excerpt["content"], "Legacy extract")
        self.assertEqual(self.v3.read_bytes(), self.original)
        with closing(connect(self.v3)) as previous:
            self.assertEqual(one(previous, "SELECT body,version FROM notes WHERE id=?", self.note),
                             {"body": "Original V3 text", "version": 4})

    async def test_fresh_collection_and_fedora_opener(self):
        empty = self.temp / "empty-v4.db"
        upgrade_v4(empty, self.temp / "absent-v3", self.temp / "absent-v2")
        with closing(connect(empty)) as db:
            self.assertEqual(one(db, "SELECT COUNT(*) AS n FROM workspaces")["n"], 0)
        await self.attach()
        unsupported = self.root / "slides.odp"
        unsupported.write_bytes(b"fixture")
        fid = (await self.call("POST", "/disk/open", {"path": unsupported.name})).json()["id"]
        with patch("studyflow.v2.disk_routes.subprocess.Popen") as opener:
            opener.return_value.wait.return_value = 0
            await self.call("POST", f"/disk/{fid}/system-open")
            self.assertEqual(opener.call_args.args[0][-1], str(unsupported))

    async def test_scoped_moves_external_changes_conflicts_and_relink(self):
        await self.attach()
        second = await self.client.put("/api/workspaces/2/subject-folder", json={"path": str(self.other), "create": True})
        self.assertEqual(second.status_code, 200, second.text)
        (self.other / "private.txt").write_text("private")
        (self.root / "outside").symlink_to(self.other, target_is_directory=True)
        await self.call("GET", "/disk?folder=outside", status=422)
        await self.call("POST", "/disk/open", {"path": "../other/private.txt"}, status=422)
        await self.call("POST", "/disk/folders", {"path": "Course"})
        file = (await self.call("POST", "/disk/import?folder=Course&name=exercise.py", content=b"print(1)\n")).json()
        await self.call("POST", "/disk/folders/move", {"before": "Course", "path": "Practice"})
        path = f"/disk/{file['id']}"
        old, renamed = self.root / "Practice/exercise.py", self.root / "Practice/renamed.py"
        old.rename(renamed)
        self.assertEqual((await self.call("GET", path)).json()["path"], "Practice/renamed.py")
        self.assertEqual((await self.call("POST", "/disk/open", {"path": "Practice/renamed.py"})).json()["id"], file["id"])
        note_path = f"/notes/{file['note_id']}"
        note = (await self.call("GET", note_path)).json()
        fields = {key: note[key] for key in ("title", "body", "folder", "tags", "language", "concept_id",
                                            "resource_id", "anchor", "version")}
        renamed.write_text("print(2)\n")
        await self.call("PUT", note_path, {**fields, "body": "print(3)\n"}, status=409)
        self.assertEqual(renamed.read_text(), "print(2)\n")
        current = (await self.call("GET", note_path)).json()
        await self.call("PUT", note_path, {**fields, "version": current["version"], "body": "print(4)\n"})
        self.assertEqual(renamed.read_text(), "print(4)\n")
        renamed.unlink()
        self.assertTrue((await self.call("GET", path)).json()["missing"])
        (self.root / "replacement.py").write_text("print(5)\n")
        await self.call("PATCH", path, {"path": "replacement.py", "relink": True})
        self.assertEqual((await self.call("GET", note_path)).json()["body"], "print(5)\n")
        self.assertEqual((await self.client.get(f"/api/workspaces/2/disk/{file['id']}/content")).status_code, 404)
        relocated = self.temp / "restored-course"
        self.root.rename(relocated)
        self.assertFalse((await self.call("GET", "/subject-folder")).json()["available"])
        await self.call("PUT", "/subject-folder", {"path": str(relocated), "restore": True})
        self.assertEqual((await self.call("GET", note_path)).json()["body"], "print(5)\n")

    async def test_bounded_csv_source_region_assets_and_subject_resume(self):
        await self.attach()
        pdf_path, csv_path = self.root / "Course.pdf", self.root / "Dataset.csv"
        pdf_path.write_bytes(fixture_pdf())
        with csv_path.open("wb") as target:
            target.write(b"x,y\n" + b"1,2\n" * 250)
            target.truncate(20 * 1024 * 1024)
        pdf = (await self.call("POST", "/disk/open", {"path": pdf_path.name})).json()["id"]
        csv = (await self.call("POST", "/disk/open", {"path": csv_path.name})).json()["id"]
        table = (await self.call("GET", f"/disk/{csv}/preview")).json()
        self.assertEqual((len(table["table"]), table["table"][0], table["truncated"]), (150, ["x", "y"], True))
        page = (await self.call("GET", f"/disk/{pdf}/preview?page=2")).json()
        self.assertEqual((page["page"], page["label"], page["text"].strip()), (2, "TD-8", "Second page"))
        png = (await self.call("GET", f"/disk/{pdf}/pages/2")).content
        region = {"x0": 0.05, "y0": 0.05, "x1": 0.4, "y1": 0.2}
        nid = (await self.call("POST", f"/disk/{pdf}/annotations", {"page": 2, "region": region})).json()["id"]
        asset = (await self.call("POST", f"/notes/{nid}/assets", content=png)).json()
        note = (await self.call("GET", f"/notes/{nid}")).json()
        self.assertIn(f"#w/1/file/{pdf}/p/2", note["body"])
        self.assertIn("![PDF region]", note["body"])
        anchor = (await self.call("GET", f"/notes/{nid}/source")).json()
        self.assertEqual(anchor, {"file_id": pdf, "page": 2, "label": "TD-8", "region": region})
        with patch.object(disk_previews.shutil, "which", return_value=None):
            await self.call("POST", f"/disk/{pdf}/ocr", {"page": 2, "region": region}, status=422)
        for wid, embedded in [(1, True), (2, False)]:
            response = await self.client.post(f"/api/preview?wid={wid}", json=asset["markdown"] + "\n![remote](https://example.com/image.png)")
            self.assertEqual(response.status_code, 200, response.text)
            self.assertEqual("<img" in response.json()["html"], embedded)
            self.assertNotIn("https://", response.json()["html"])
        editor = {"kind": "file", "title": "Course.pdf", "id": pdf}
        resume = {"tabs": [editor], "active": editor, "files": {str(pdf): {"page": 2, "region": region}}, "task": 1}
        await self.call("PUT", "/resume", resume)
        self.assertEqual((await self.call("GET", "/resume")).json(), resume)
        self.assertEqual((await self.client.put("/api/workspaces/2/resume", json=resume)).status_code, 404)
        self.assertIsNone((await self.client.get("/api/workspaces/2/resume")).json())
        with closing(connect(self.v4)) as db, db:
            db.execute("INSERT INTO focus(wid,started,seconds,ended) VALUES(1,100,120,160)")
            db.execute("INSERT INTO focus(wid,started,seconds) VALUES(1,170,30)")
        with patch("studyflow.v2.subject_resume.time.time", return_value=180):
            home = (await self.client.get("/api/subjects")).json()
        self.assertEqual([(subject["name"], subject["study_seconds"]) for subject in home],
                         [("Algorithms", 70), ("Statistics", 0)])
