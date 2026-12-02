import json
import tempfile
import threading
import time
import unittest
from contextlib import closing
from pathlib import Path
from unittest.mock import patch

from studyflow import assessment, learning
from studyflow.ai import AIError
from studyflow.db import one, rows
from studyflow.v2 import exams
from studyflow.v2.models import RequestJob
from studyflow.v2.queue import Queue
from studyflow.v2.store import add_workspace, connect, initialize
from studyflow.v2.upgrade import STORAGE_SETTING, upgrade


class Reliability(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.v2 = Path(temp.name, "v2.db")
        self.v3 = Path(temp.name, "v3.db")
        initialize(self.v2, Path(temp.name, "no-v1.db"))
        with closing(connect(self.v2)) as db:
            add_workspace(db, "Existing course", "Concept study", "Practice counting", 20, "Beginner", "Core")
            with db:
                db.execute("INSERT INTO modules(subject_id,title,position) VALUES(1,'Numbers',0)")
                learning.insert_concept(db, 1, "Counting", "Count items", 5, "Count examples")
                db.executemany("""
                    INSERT INTO questions(concept_id,kind,stage,prompt,options,expected,rationale)
                    VALUES(1,?,'Evaluate',?,'[]',?,'Correct')
                """, [
                    ("Mathematics", "4+1", "5"),
                    ("Conceptual", "Explain counting.", "An explanation"),
                    ("Conceptual", "Explain grouping.", "Another explanation"),
                ])
                db.execute("INSERT INTO notes(wid,title,body,version) VALUES(1,'Study notes','Existing notes',2)")
                db.execute("INSERT INTO resources(wid,title,kind,blob) VALUES(1,'Original file','image',?)", (b"fixture image",))
        self.before = self.v2.read_bytes()
        upgrade(self.v3, self.v2)
        self.db = connect(self.v3)
        self.addCleanup(self.db.close)

    def wait_for_job(self, jid):
        for _ in range(250):
            job = one(self.db, "SELECT state,result,error FROM jobs WHERE id=?", jid)
            if job["state"] not in ("queued", "running"):
                return job
            time.sleep(0.01)
        self.fail(f"Job {jid} did not finish")

    def test_v2_upgrade_preserves_content_and_rolls_back_to_original(self):
        self.assertEqual(self.db.execute("PRAGMA user_version").fetchone()[0], 3)
        config = one(self.db, "SELECT value FROM settings WHERE key=?", STORAGE_SETTING)["value"]
        self.assertTrue(json.loads(config)["importV2"])
        self.assertEqual(one(self.db, "SELECT blob FROM resources")["blob"], b"fixture image")
        self.assertEqual(one(self.db, "SELECT version FROM notes")["version"], 2)
        with self.db:
            self.db.execute("UPDATE notes SET body='V3 work' WHERE id=1")
        upgrade(self.v3, self.v2)
        self.assertEqual(one(self.db, "SELECT body FROM notes")["body"], "V3 work")
        self.assertEqual(one(self.db, "SELECT value FROM settings WHERE key=?", STORAGE_SETTING)["value"], config)
        with closing(connect(initialize(self.v2))) as rollback:
            self.assertEqual(one(rollback, "SELECT body FROM notes")["body"], "Existing notes")
        self.assertEqual(self.v2.read_bytes(), self.before)

    def test_cancel_before_scoring_commit_creates_no_study_records(self):
        entered, resume, attempted = threading.Event(), threading.Event(), threading.Event()
        evaluate = assessment.evaluate

        def delayed_evaluate(*args, **kwargs):
            entered.set()
            if not resume.wait(3):
                raise TimeoutError("Test did not release the grading gate.")
            try:
                return evaluate(*args, **kwargs)
            finally:
                attempted.set()

        queue = Queue(self.v3)
        queue.start()
        self.addCleanup(queue.close)
        request = RequestJob(kind="grade", question_id=1, prompt="5")
        with patch("studyflow.v2.queue.assessment.evaluate", delayed_evaluate):
            try:
                jid = queue.submit(self.db, 1, request)
                self.assertTrue(entered.wait(2))
                with self.db:
                    self.assertEqual(queue.cancel(self.db, 1, jid), "cancelled")
            finally:
                resume.set()
                self.assertTrue(attempted.wait(2))
                queue.close()
        self.assertEqual(self.wait_for_job(jid)["state"], "cancelled")
        self.assertFalse(rows(self.db, "SELECT * FROM assessments"))

        retry = Queue(self.v3)
        retry.start()
        self.addCleanup(retry.close)
        jid = retry.submit(self.db, 1, request)
        self.assertEqual(self.wait_for_job(jid)["state"], "done")
        with self.db:
            self.assertEqual(retry.cancel(self.db, 1, jid), "done")
        self.assertEqual(one(self.db, "SELECT score FROM assessments")["score"], 100)

    def test_exam_keeps_checkpoint_and_retries_only_pending_answers(self):
        class Offline:
            def __init__(self, check, emit):
                pass

            def chat(self, messages, schema, settings):
                raise AIError("Local model is offline.")

        class Ready(Offline):
            def chat(self, messages, schema, settings):
                return json.dumps({"accuracy": 2, "reasoning": 1, "feedback": "Good reasoning."})

        with self.db:
            self.db.execute("INSERT INTO exams(wid,title,minutes) VALUES(1,'Practice',0)")
            self.db.executemany("INSERT INTO exam_items(exam_id,qid) VALUES(1,?)", [(1,), (2,), (3,)])
            exams.start(self.db, 1, 1)
        for qid, answer in ((1, "5"), (2, "Start with one."), (3, " \t\n ")):
            with self.db:
                exams.save_answer(self.db, 1, 1, qid, answer)

        queue = Queue(self.v3, Offline)
        queue.start()
        self.addCleanup(queue.close)
        with self.db:
            jid = exams.submit(self.db, 1, 1, queue)
        job = self.wait_for_job(jid)
        self.assertEqual(job["state"], "partial")
        self.assertEqual(json.loads(job["result"]), {"graded": 1, "remaining": 1})
        partial = exams.snapshot(self.db, 1, 1)
        self.assertEqual((partial["answered"], partial["pending"], partial["corrected"]), (2, 1, False))
        with self.assertRaisesRegex(ValueError, "closed"), self.db:
            exams.save_answer(self.db, 1, 1, 1, "4")

        queue.provider = Ready
        with self.db:
            retried = exams.submit(self.db, 1, 1, queue)
        self.assertEqual(self.wait_for_job(retried)["state"], "done")
        completed = exams.snapshot(self.db, 1, 1)
        self.assertTrue(completed["corrected"])
        self.assertEqual([item["score"] for item in completed["items"]], [100, 75, None])
        self.assertEqual(len(rows(self.db, "SELECT id FROM assessments")), 2)
        with self.db:
            self.assertEqual(exams.submit(self.db, 1, 1, queue), retried)

    def test_incomplete_exam_generation_leaves_the_question_bank_unchanged(self):
        class Provider:
            def __init__(self, check, emit):
                self.calls = 0

            def chat(self, messages, schema, settings):
                self.calls += 1
                if self.calls > 1:
                    raise AIError("Generation stopped after one question.")
                return json.dumps({"prompt": "One plus one?", "expected": "2", "options": [], "rationale": "Add the ones."})

        before = rows(self.db, "SELECT id FROM questions")
        queue = Queue(self.v3, Provider)
        queue.start()
        self.addCleanup(queue.close)
        jid = queue.submit(self.db, 1, RequestJob(kind="exam", qtype="Mathematics", concepts=[1], count=2))
        job = self.wait_for_job(jid)
        self.assertEqual(job["state"], "failed")
        self.assertIn("stopped after one", job["error"])
        self.assertEqual(rows(self.db, "SELECT id FROM questions"), before)
        self.assertFalse(rows(self.db, "SELECT id FROM exams"))
