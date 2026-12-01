"""All providers in this module are test fixtures. No inference or network required."""

import importlib.util
import json
import sqlite3
import tempfile
import unittest
from datetime import date
from pathlib import Path
from unittest.mock import patch

from studyflow import assessment as grades
from studyflow import documents, learning, planner
from studyflow.ai import AIError, Engine, Ollama
from studyflow.db import connect, export, one, rows


class FixtureProvider:
    model = "test fixture"

    def __init__(self, *outputs):
        self.outputs = list(outputs)
        self.calls = []

    def chat(self, messages, schema, settings):
        self.calls.append((messages, schema, settings))
        result = self.outputs.pop(0)
        if isinstance(result, Exception):
            raise result
        return json.dumps(result) if isinstance(result, dict) else result


CONCEPT = {
    "title": "Lists",
    "objective": "Store values",
    "minutes": 15,
    "application": "Store samples",
    "prerequisites": [],
}
MC = {
    "prompt": "Select the empty list.",
    "options": ["[]", "{}", "()"],
    "expected": "[]",
    "rationale": "Square brackets form a list.",
}


class Workflow(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name) / "workspace.db"
        self.db = connect(self.path)
        self.addCleanup(lambda: self.db.close())
        self.sid = learning.subject(
            self.db, "Python programming", "Beginner", "Analyze data", 20, "Core"
        )
        self.provider = FixtureProvider(
            {"modules": ["Foundations"]},
            {
                "concepts": [
                    CONCEPT,
                    dict(CONCEPT, title="Indexing", prerequisites=["Lists"]),
                ]
            },
        )
        self.ai = Engine(self.db, self.provider)
        learning.outline(self.db, self.ai, self.sid)
        learning.expand(self.db, self.ai, 1)

    def test_workflow_restart_and_evidence(self):
        self.provider.outputs.extend(
            [
                {"markdown": "A list holds values."},
                MC,
                dict(MC, prompt="Which literal creates a list?"),
            ]
        )
        learning.visit(self.db, 1, "Understand")
        lesson = learning.material(self.db, self.ai, 1, "Understand")
        self.assertEqual(lesson, learning.material(self.db, self.ai, 1, "Understand"))
        q = grades.question(self.db, self.ai, 1, "Multiple choice")
        wrong = grades.evaluate(self.db, self.ai, q, "{}", date(2026, 1, 1))
        self.assertEqual((wrong["score"], wrong["method"]), (0, "Objective"))
        self.assertEqual(planner.recommend(self.db, today=date(2026, 1, 2))["id"], 1)
        self.assertEqual(
            grades.evaluate(self.db, self.ai, q, "[]", date(2026, 1, 2))["score"], 100
        )
        self.assertEqual(one(self.db, "SELECT evidence FROM mastery")["evidence"], 1)
        q2 = grades.question(self.db, self.ai, 1, "Multiple choice")
        grades.evaluate(self.db, self.ai, q2, "[]", date(2026, 1, 2))
        self.assertEqual(planner.recommend(self.db, today=date(2026, 1, 2))["id"], 2)
        self.assertEqual(one(self.db, "SELECT due FROM reviews")["due"], "2026-01-04")
        snapshot = json.loads(export(self.db))
        self.db.close()
        self.db = connect(self.path)
        self.assertEqual(snapshot, json.loads(export(self.db)))
        self.assertEqual(len(snapshot["answers"]), 3)
        self.assertEqual(len(snapshot["mistakes"]), 1)
        self.assertEqual(snapshot["materials"][0]["content"], lesson)
        self.assertEqual(snapshot["sessions"][0]["stage"], "Evaluate")

    def test_edit_order_cascade(self):
        learning.move(self.db, 2, -1)
        self.assertEqual(
            rows(self.db, "SELECT id FROM concepts ORDER BY position")[0]["id"], 2
        )
        with self.db:
            self.db.execute("DELETE FROM concepts WHERE id=1")
        self.assertFalse(rows(self.db, "SELECT * FROM prerequisites"))
        with self.assertRaises(sqlite3.IntegrityError), self.db:
            learning.insert_concept(self.db, 99, "x", "y", 1, "")

    def test_progressive_generation_is_idempotent(self):
        learning.outline(self.db, self.ai, self.sid)
        learning.expand(self.db, self.ai, 1)
        self.assertEqual(len(self.provider.calls), 2)

    def test_validation_retries_and_fails_cleanly(self):
        self.provider.outputs.extend(
            ["not json", {"markdown": ""}, {"markdown": "Saved"}]
        )
        with self.assertRaises(AIError):
            learning.material(self.db, self.ai, 1, "Understand")
        self.assertFalse(rows(self.db, "SELECT * FROM materials"))
        self.assertEqual(
            len(rows(self.db, "SELECT id FROM generations WHERE success=0")), 2
        )
        self.assertEqual(learning.material(self.db, self.ai, 1, "Understand"), "Saved")

    def test_malformed_key_retried(self):
        self.provider.outputs.extend([dict(MC, expected="other"), MC])
        q = grades.question(self.db, self.ai, 1, "Multiple choice")
        self.assertEqual(q, 1)
        self.assertEqual(len(self.provider.calls), 4)

    def test_invalid_graph_is_atomic(self):
        with self.db:
            self.db.execute(
                "INSERT INTO modules(subject_id,title,position) VALUES(1,'Later',1)"
            )
        bad = {"concepts": [dict(CONCEPT, title="New", prerequisites=["Unknown"])]}
        self.provider.outputs.extend([bad, bad])
        with self.assertRaises(AIError):
            learning.expand(self.db, self.ai, 2)
        self.assertEqual(
            one(self.db, "SELECT expanded FROM modules WHERE id=2")["expanded"], 0
        )

    def test_decimal_and_subjective_scoring(self):
        self.provider.outputs.extend(
            [
                dict(MC, options=[], expected="0.50"),
                dict(MC, options=[], expected="Explain loops"),
                {"accuracy": 2, "reasoning": 1, "feedback": "Explain termination."},
            ]
        )
        q = grades.question(self.db, self.ai, 1, "Mathematics")
        with self.assertRaises(ValueError):
            grades.evaluate(self.db, self.ai, q, "nan")
        self.assertEqual(grades.evaluate(self.db, self.ai, q, "5e-1")["score"], 100)
        q = grades.question(self.db, self.ai, 1, "Programming")
        result = grades.evaluate(self.db, self.ai, q, "while condition: step()")
        self.assertEqual((result["score"], result["method"]), (75, "AI-estimated"))
        self.assertEqual(one(self.db, "SELECT score FROM mastery")["score"], 88)

    def test_rejects_prerequisite_cycles(self):
        with self.assertRaisesRegex(ValueError, "circular"), self.db:
            learning.set_prerequisites(self.db, 1, [2])
        self.assertEqual(
            rows(self.db, "SELECT * FROM prerequisites"),
            [{"concept_id": 2, "required_id": 1}],
        )
        with self.db:
            learning.set_prerequisites(self.db, 2, [])
        self.assertFalse(rows(self.db, "SELECT * FROM prerequisites"))

    def test_stage_resume_and_followup_cache(self):
        self.provider.outputs.extend(
            [{"markdown": "Example"}, {"markdown": "Clarification"}]
        )
        learning.visit(self.db, 1, "Explore")
        learning.material(self.db, self.ai, 1, "Explore")
        learning.material(self.db, self.ai, 1, "Explore", "Why?")
        self.assertEqual(
            json.loads(self.provider.calls[-1][0][1]["content"])["excerpt"]["text"],
            "Example",
        )
        self.assertEqual(
            learning.material(self.db, self.ai, 1, "Explore", "Why?"), "Clarification"
        )
        self.assertEqual(one(self.db, "SELECT stage FROM sessions")["stage"], "Explore")

    def test_review_intervals(self):
        today = date(2026, 1, 1)
        self.assertEqual(grades.review(74, 4, today), (0, "2026-01-02"))
        self.assertEqual(grades.review(75, 1, today), (2, "2026-01-05"))
        self.assertEqual(grades.review(100, 5, today), (5, "2026-01-31"))

    def test_offline_cached_read_and_failed_answer(self):
        self.provider.outputs.extend(
            [{"markdown": "Lesson"}, dict(MC, options=[]), AIError("offline")]
        )
        learning.material(self.db, self.ai, 1, "Understand")
        q = grades.question(self.db, self.ai, 1, "Short answer")
        with self.assertRaises(AIError):
            grades.evaluate(self.db, self.ai, q, "test")
        self.assertFalse(rows(self.db, "SELECT * FROM answers"))
        self.assertEqual(learning.material(self.db, self.ai, 1, "Understand"), "Lesson")

    def test_ollama_payload_and_offline(self):
        from io import BytesIO

        from studyflow.ai import DEFAULTS

        with patch(
            "studyflow.ai.urlopen",
            return_value=BytesIO(b'{"message":{"content":"{}"}}'),
        ) as http:
            Ollama().chat([], {"type": "object"}, DEFAULTS)
            req = http.call_args.args[0]
            data = json.loads(req.data)
            self.assertEqual(req.full_url, "http://127.0.0.1:11434/api/chat")
            self.assertEqual(data["format"], {"type": "object"})
            self.assertFalse(data["think"])
        with patch("studyflow.ai.urlopen", side_effect=ConnectionRefusedError()):
            self.assertEqual(Ollama().status(), "Offline")
            with self.assertRaises(AIError):
                Ollama().chat([], {}, DEFAULTS)

    def test_course_intelligence(self):
        for ext in ["txt", "md"]:
            did = documents.ingest(
                self.db, "course." + ext, ("word " * 800).encode(), self.sid, 1
            )
            chunks = rows(
                self.db,
                "SELECT * FROM chunks WHERE document_id=? ORDER BY position",
                did,
            )
            self.assertGreater(len(chunks), 1)
            self.assertTrue(all(len(c["content"]) <= 1800 for c in chunks))
        self.provider.outputs.extend(
            [{"summary": "A summary", "concepts": ["Lists"]}, MC]
        )
        result = documents.analyze(self.db, self.ai, chunks[0]["id"])
        self.assertEqual(documents.analyze(self.db, self.ai, chunks[0]["id"]), result)
        q = grades.question(
            self.db, self.ai, 1, "Multiple choice", "Practice", chunks[0]["id"]
        )
        self.assertEqual(
            one(self.db, "SELECT chunk_id FROM questions WHERE id=?", q)["chunk_id"],
            chunks[0]["id"],
        )
        for name, data in [
            ("empty.txt", b" "),
            ("bad.md", b"\xff"),
            ("x.zip", b"text"),
        ]:
            with self.assertRaises(ValueError):
                documents.ingest(self.db, name, data)
        self.assertEqual(len(rows(self.db, "SELECT * FROM documents")), 2)

    @unittest.skipUnless(
        importlib.util.find_spec("pymupdf"), "PyMuPDF is not installed"
    )
    def test_pdf_pages_and_scans(self):
        import pymupdf

        with pymupdf.open() as doc:
            doc.new_page()
            with self.assertRaisesRegex(ValueError, "OCR"):
                documents.ingest(self.db, "scan.pdf", doc.tobytes())
            doc.new_page().insert_text((72, 72), "List indexing")
            did = documents.ingest(self.db, "lesson.pdf", doc.tobytes())
        self.assertEqual(
            one(self.db, "SELECT page,content FROM chunks WHERE document_id=?", did),
            {"page": 2, "content": "List indexing"},
        )
        self.assertEqual(len(rows(self.db, "SELECT * FROM documents")), 1)
