import json
import time
from typing import Annotated, Literal

from pydantic import Field, model_validator

from studyflow.db import one, rows

from .models import Id, Model
from .store import scoped, workspace


Coord = Annotated[float, Field(ge=0, le=1)]


class Region(Model):
    x0: Coord
    y0: Coord
    x1: Coord
    y1: Coord

    @model_validator(mode="after")
    def ordered(self):
        if self.x1 - self.x0 < 0.001 or self.y1 - self.y0 < 0.001:
            raise ValueError("Select a larger region.")
        return self

    def bounds(self):
        return self.x0, self.y0, self.x1, self.y1


class DiskView(Model):
    page: Annotated[int, Field(ge=1)] = 1
    region: Region | None = None


class Editor(Model):
    kind: Literal[
        "Overview", "Subject files", "Learning path", "Notebook", "Library", "Knowledge map",
        "Revision", "Exams", "Planner", "Code lab", "Visualizations", "note", "resource", "concept", "exam", "file",
    ]
    title: Annotated[str, Field(min_length=1, max_length=300)]
    id: Id | None = None


class SubjectResume(Model):
    tabs: list[Editor] = Field(max_length=100)
    active: Editor
    files: dict[Id, DiskView] = Field(default_factory=dict, max_length=100)
    task: Id | None = None


def get(db, wid):
    workspace(db, wid)
    previous = one(db, "SELECT state FROM subject_resume WHERE wid=?", wid)
    return json.loads(previous["state"]) if previous else None


def save(db, wid, resume):
    workspace(db, wid)
    known_files = {file["id"] for file in rows(db, "SELECT id FROM disk_files WHERE wid=?", wid)}
    for editor in [*resume.tabs, resume.active]:
        if editor.kind == "file":
            if editor.id not in known_files:
                raise LookupError("File unavailable in this subject.")
        elif editor.kind in ("note", "resource", "concept", "exam"):
            scoped(db, wid, editor.kind, editor.id)
        elif editor.id is not None:
            raise ValueError("This view does not have a record ID.")
    if not known_files.issuperset(resume.files):
        raise LookupError("File unavailable in this subject.")
    if resume.task:
        scoped(db, wid, "task", resume.task)
    db.execute("""
        INSERT INTO subject_resume(wid,state) VALUES(?,?)
        ON CONFLICT(wid) DO UPDATE SET state=excluded.state,updated_at=CURRENT_TIMESTAMP
    """, (wid, resume.model_dump_json()))


def summaries(db):
    now = int(time.time())
    return rows(db, """
        SELECT w.id,w.name,w.template,w.archived,
          MAX(COALESCE(r.updated_at,''), COALESCE((SELECT MAX(updated_at) FROM notes WHERE wid=w.id),''),
              COALESCE((SELECT DATETIME(MAX(started),'unixepoch') FROM focus WHERE wid=w.id),''),w.created_at) AS activity,
          COALESCE((SELECT SUM(MAX(0,MIN(COALESCE(ended,?),started+seconds,?)-started)) FROM focus WHERE wid=w.id),0) AS study_seconds,
          EXISTS(SELECT 1 FROM subject_roots WHERE wid=w.id) AS attached
        FROM workspaces w LEFT JOIN subject_resume r ON r.wid=w.id ORDER BY w.archived,w.name
    """, now, now)
