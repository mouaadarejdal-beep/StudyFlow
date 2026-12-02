from datetime import date
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

Title = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=240)
]
Short = Annotated[str, Field(max_length=600)]
Text = Annotated[str, Field(max_length=100000)]
Id = Annotated[int, Field(gt=0)]
Minutes = Annotated[int, Field(ge=1, le=240)]
Template = Literal[
    "University subject",
    "Concept study",
    "Learning project",
    "Programming project",
    "Exam preparation",
    "Independent research",
]
Role = Literal[
    "Tutor",
    "Research assistant",
    "Programming tutor",
    "Assessment generator",
    "Study planner",
    "Knowledge organizer",
]
QType = Literal[
    "Multiple choice", "Short answer", "Conceptual", "Mathematics", "Programming"
]


class Model(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Space(Model):
    name: Title
    starter: bool = False
    template: Template = "University subject"
    objective: Short = ""
    minutes: Minutes = 25
    level: Short = "Beginner"
    depth: Short = "Core"


class SpaceEdit(Model):
    name: Title
    archived: bool = False


class Named(Model):
    title: Title


class Concept(Named):
    objective: Title
    minutes: Minutes = 15
    application: Short = ""
    prerequisites: list[Id] = Field(default_factory=list, max_length=30)


class Note(Named):
    body: Text = ""
    folder: Short = ""
    tags: Short = ""
    language: Literal["", "python", "c", "cpp"] = ""
    concept_id: Id | None = None
    resource_id: Id | None = None
    anchor: Short = ""


class EditNote(Note):
    version: Id


class Task(Named):
    priority: Literal["Low", "Normal", "High"] = "Normal"
    due: date | None = None
    done: bool = False


class Card(Model):
    deck: Title = "General"
    front: Title
    back: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=4000)
    ]


class Link(Named):
    url: Annotated[str, Field(max_length=2048)]
    body: Text = ""
    tags: Short = ""
    folder: Short = ""
    kind: Literal["Website", "Video"] = "Website"


class Run(Model):
    stdin: Short = ""
    stdout: Text


class Settings(Model):
    temperature: float = Field(ge=0, le=1)
    num_ctx: int = Field(ge=1024, le=8192)
    num_predict: int = Field(ge=128, le=4096)
    think: bool
    timeout: int = Field(ge=10, le=1800)


class RequestJob(Model):
    kind: Literal[
        "companion",
        "proposal",
        "outline",
        "module",
        "lesson",
        "question",
        "grade",
        "document",
        "exam",
    ]
    role: Role = "Tutor"
    prompt: Annotated[str, Field(max_length=2000)] = ""
    selected: Annotated[str, Field(max_length=2400)] = ""
    concept_id: Id | None = None
    module_id: Id | None = None
    note_id: Id | None = None
    chunk_id: Id | None = None
    resource_id: Id | None = None
    question_id: Id | None = None
    stage: Literal["Understand", "Explore", "Remember", "Practice", "Evaluate"] = (
        "Understand"
    )
    qtype: QType = "Multiple choice"
    regenerate: bool = False
    count: int = Field(default=3, ge=1, le=12)
    minutes: int = Field(default=0, ge=0, le=180)
    concepts: list[Id] = Field(default_factory=list, max_length=24)
    difficulty: Literal["Foundation", "Intermediate", "Advanced"] = "Intermediate"
    exam_id: Id | None = None
    weaknesses: bool = False


class Identifier(Model):
    id: int


class NoteResponse(Note):
    id: int
    wid: int
    version: int
    updated_at: str
    file_id: Id | None = None
    file_path: str | None = None
    file_missing: bool = False


class JobResponse(Model):
    id: int
    wid: int
    kind: str
    params: str
    state: Literal["queued", "running", "cancelled", "failed", "done", "partial"]
    partial: str
    sources: str
    result: str
    error: str
    created_at: str


class ResourceEdit(Named):
    folder: Short = ""
    tags: Short = ""
    body: Text | None = None
