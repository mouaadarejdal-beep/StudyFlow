import importlib.util
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from studyflow.db import connect


@unittest.skipUnless(
    importlib.util.find_spec("streamlit"), "Streamlit is not installed"
)
class StreamlitScreens(unittest.TestCase):
    def test_navigation_and_offline_workspace(self):
        from streamlit.testing.v1 import AppTest

        from studyflow import learning
        from studyflow.ui import PAGES

        with (
            tempfile.TemporaryDirectory() as folder,
            patch.dict(os.environ, STUDYFLOW_DB=folder + "/test.db"),
            patch("studyflow.ai.Ollama.status", return_value="Offline"),
        ):
            db = connect()
            sid = learning.subject(
                db, "Python", "Beginner", "Analyze files", 20, "Core"
            )
            with db:
                mid = db.execute(
                    "INSERT INTO modules(subject_id,title,position) VALUES(?,'Basics',0)",
                    (sid,),
                ).lastrowid
                cid = learning.insert_concept(
                    db, mid, "Lists", "Store values", 10, "Analyze samples"
                )
                db.execute(
                    "INSERT INTO materials(concept_id,kind,content) VALUES(?,'Understand','Persistent lesson')",
                    (cid,),
                )
            db.close()
            app = AppTest.from_file(
                str(Path(__file__).resolve().parents[1] / "app.py"), default_timeout=30
            ).run()
            for page in PAGES:
                next(b for b in app.sidebar.button if b.label == page).click().run()
                self.assertFalse(app.exception, (page, list(app.exception)))
                self.assertFalse(app.error, (page, list(app.error)))
                if page == "Learning Workspace":
                    self.assertTrue(
                        any(m.value == "Persistent lesson" for m in app.markdown)
                    )
