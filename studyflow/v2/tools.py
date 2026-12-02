"""Read tools are workspace-scoped. Mutating tools create a reviewable typed draft."""

import json
import re
from datetime import date

from pydantic import Field

from studyflow.db import rows

from .models import Card, Id, Model, Note, Task, Title
from .store import scoped, workspace


class Lookup(Model):
    id: Id


class Search(Model):
    query: Title


class Empty(Model):
    pass


class PathDraft(Model):
    modules: list[Title] = Field(min_length=1, max_length=6)


class Schedule(Model):
    tasks: list[Task] = Field(min_length=1, max_length=7)


class Cards(Model):
    cards: list[Card] = Field(min_length=1, max_length=8)


READ = {
    "search": Search,
    "lesson": Lookup,
    "note": Lookup,
    "excerpt": Lookup,
    "progress": Empty,
}
WRITE = {
    "learning_path": PathDraft,
    "task": Task,
    "flashcards": Cards,
    "revision_session": Task,
    "study_plan": Schedule,
    "draft_note": Note,
}
ROLES = {
    "Tutor": ["lesson", "note", "excerpt", "progress", "flashcards", "draft_note"],
    "Research assistant": ["search", "note", "excerpt", "draft_note", "task"],
    "Programming tutor": ["note", "lesson", "draft_note", "task"],
    "Assessment generator": [
        "progress",
        "lesson",
        "excerpt",
        "flashcards",
        "revision_session",
    ],
    "Study planner": [
        "progress",
        "search",
        "task",
        "study_plan",
        "revision_session",
        "learning_path",
    ],
    "Knowledge organizer": [
        "search",
        "lesson",
        "note",
        "excerpt",
        "flashcards",
        "draft_note",
        "learning_path",
    ],
}


def search(db, wid, query):
    return rows(
        db,
        """SELECT kind,id,title,language,resource_type FROM (
        SELECT 'note' kind,id,title,language,'' resource_type,body||' '||tags||' '||folder AS words FROM notes WHERE wid=?
        UNION ALL SELECT 'resource',r.id,r.title,'',r.kind,r.tags||' '||r.folder||' '||substr(r.body,1,8000) FROM resources r WHERE r.wid=?
        UNION ALL SELECT 'resource',r.id,r.title,'',r.kind,c.content FROM resources r JOIN chunks c ON c.document_id=r.document_id WHERE r.wid=?
        UNION ALL SELECT 'concept',c.id,c.title,'','',c.objective FROM concepts c JOIN modules m ON m.id=c.module_id JOIN workspaces w ON w.subject_id=m.subject_id WHERE w.id=?
    ) WHERE instr(lower(title||' '||words),lower(?))>0 GROUP BY kind,id ORDER BY title LIMIT 40""",
        wid,
        wid,
        wid,
        wid,
        query,
    )


def progress(db, wid):
    return rows(
        db,
        """SELECT c.title,z.score,z.evidence,v.due FROM concepts c JOIN modules m ON m.id=c.module_id
        JOIN workspaces w ON w.subject_id=m.subject_id LEFT JOIN mastery z ON z.concept_id=c.id LEFT JOIN reviews v ON v.concept_id=c.id
        WHERE w.id=? ORDER BY v.due IS NULL,v.due LIMIT 10""",
        wid,
    )


def read(db, wid, tool, args):
    if tool == "search":
        return search(db, wid, args.query)[:8]
    if tool == "progress":
        return progress(db, wid)
    if tool == "note":
        n = scoped(db, wid, "note", args.id)
        return {"title": n["title"], "body": n["body"][:1800]}
    if tool == "excerpt":
        c = scoped(db, wid, "chunk", args.id)
        return {
            "document": c["title"],
            "page": c["page"],
            "excerpt": c["content"][:1800],
        }
    c = scoped(db, wid, "concept", args.id)
    return {
        "concept": c["title"],
        "sections": rows(
            db,
            "SELECT kind,substr(content,1,650) text FROM materials WHERE concept_id=? AND query='' LIMIT 3",
            args.id,
        ),
    }


def validate_call(db, wid, role, tool, payload):
    if tool not in ROLES[role]:
        raise ValueError("Tool unavailable to this role.")
    args = (READ | WRITE)[tool].model_validate(payload)
    if (
        isinstance(args, Task)
        and args.done
        or isinstance(args, Schedule)
        and any(t.done for t in args.tasks)
    ):
        raise ValueError("Proposed tasks must be pending.")
    if isinstance(args, Note):
        for key in ("concept", "resource"):
            ident = getattr(args, key + "_id")
            if ident:
                scoped(db, wid, key, ident)
        if args.language:
            raise ValueError("Draft notes use Markdown.")
    return args


def execute(db, wid, jid, role, tool, payload, *, write=None):
    try:
        args = validate_call(db, wid, role, tool, payload)
        with (db if write is None else write):
            if tool in READ:
                result = read(db, wid, tool, args)
                status = "read"
            else:
                pid = db.execute(
                    "INSERT INTO proposals(wid,job_id,tool,args) VALUES(?,?,?,?)",
                    (wid, jid, tool, args.model_dump_json()),
                ).lastrowid
                result = {"proposal": pid}
                status = "awaiting approval"
            db.execute(
                "INSERT INTO tool_log(wid,job_id,tool,status,detail) VALUES(?,?,?,?,?)",
                (wid, jid, tool, status, json.dumps(result, default=str)[:2400]),
            )
            return result
    except (ValueError, LookupError) as exc:
        with db:
            db.execute(
                "INSERT INTO tool_log(wid,job_id,tool,status,detail) VALUES(?,?,?,'failed',?)",
                (wid, jid, tool, str(exc)[:400]),
            )
        raise


def insert_task(db, wid, t):
    return db.execute(
        "INSERT INTO tasks(wid,title,due,priority,done) VALUES(?,?,?,?,?)",
        (wid, t.title, str(t.due or ""), t.priority, t.done),
    ).lastrowid


def insert_note(db, wid, n, *, schedule=True):
    for kind in ("concept", "resource"):
        ident = getattr(n, kind + "_id")
        if ident:
            scoped(db, wid, kind, ident)
    nid = db.execute(
        """INSERT INTO notes(wid,title,body,folder,tags,language,concept_id,resource_id,anchor) VALUES(?,?,?,?,?,?,?,?,?)""",
        (
            wid,
            n.title,
            n.body,
            n.folder,
            n.tags,
            n.language,
            n.concept_id,
            n.resource_id,
            n.anchor,
        ),
    ).lastrowid
    if schedule:
        from .disk import schedule_note

        schedule_note(db, wid, nid)
    return nid


def decide(db, wid, pid, approve):
    with db:
        db.execute("BEGIN IMMEDIATE")
        p = scoped(db, wid, "proposal", pid)
        if p["state"] != "pending":
            return p["state"]
        status = "approved" if approve else "declined"
        if approve:
            tool = p["tool"]
            args = WRITE[tool].model_validate_json(p["args"])
            if tool == "draft_note":
                insert_note(db, wid, args)
            elif tool == "flashcards":
                for c in args.cards:
                    db.execute(
                        "INSERT INTO cards(wid,deck,front,back,due) VALUES(?,?,?,?,?)",
                        (wid, c.deck, c.front, c.back, date.today().isoformat()),
                    )
            elif tool == "learning_path":
                sid = workspace(db, wid)["subject_id"]
                for title in args.modules:
                    db.execute(
                        "INSERT INTO modules(subject_id,title,position) SELECT ?,?,COALESCE(MAX(position),-1)+1 FROM modules WHERE subject_id=?",
                        (sid, title, sid),
                    )
            else:
                for t in args.tasks if tool == "study_plan" else [args]:
                    insert_task(db, wid, t)
        db.execute("UPDATE proposals SET state=? WHERE id=?", (status, pid))
        db.execute(
            "INSERT INTO tool_log(wid,job_id,tool,status,detail) VALUES(?,?,?,?,?)",
            (wid, p["job_id"], p["tool"], status, f"Proposal {pid}"),
        )
    return status


def context(db, wid, q):
    w = workspace(db, wid)
    sources = []
    remaining = 4100

    def add(label, value, limit):
        nonlocal remaining
        text = (
            json.dumps(value, ensure_ascii=False, default=str)
            if not isinstance(value, str)
            else value
        )
        if not value:
            return
        excerpt = text[: min(remaining, limit)]
        if excerpt:
            sources.append({"source": label, "text": excerpt})
        remaining -= len(excerpt)

    proposal = q.kind == "proposal"
    if not proposal and re.fullmatch(r"(hi|hello|hey|bonjour|salut|thanks|thank you)[!.?\s]*", q.prompt.strip(), re.I):
        return []
    if q.selected:
        add("Selected text", q.selected, 2400)
        if not proposal:
            return sources
    if q.note_id:
        n = scoped(db, wid, "note", q.note_id)
        add("Note · " + n["title"], n["body"], 950)
    if q.chunk_id:
        c = scoped(db, wid, "chunk", q.chunk_id)
        add(f"{c['title']} · page {c['page']}", c["content"], 1200)
    elif q.resource_id:
        r = scoped(db, wid, "resource", q.resource_id)
        add("Resource · " + r["title"], r["body"] or r["url"] or r["kind"], 900)
    if q.concept_id:
        add("Current lesson", read(db, wid, "lesson", Lookup(id=q.concept_id)), 1050)
    if not proposal and sources:
        return sources
    # Personal workspace context is relevant to planning and progress questions.
    if not proposal and not re.search(r"\b(my|workspace|schedule|progress|deadlines?|tasks?|objective|goals?|reviews?)\b", q.prompt, re.I):
        return sources
    add("Workspace · " + w["name"], {"goal": w["objective"], "level": w["level"], "minutes": w["minutes"]}, 330)
    add(
        "Pending tasks",
        rows(
            db,
            "SELECT title,due,priority FROM tasks WHERE wid=? AND done=0 ORDER BY due='',due LIMIT 3",
            wid,
        ),
        350,
    )
    add("Assessment history", progress(db, wid), 450)
    add(
        "Recent mistakes",
        rows(
            db,
            """SELECT c.title,substr(x.detail,1,140) feedback FROM mistakes x JOIN assessments f ON f.id=x.assessment_id JOIN answers a ON a.id=f.answer_id JOIN questions q ON q.id=a.question_id JOIN concepts c ON c.id=q.concept_id JOIN modules m ON m.id=c.module_id WHERE m.subject_id=? ORDER BY x.id DESC LIMIT 2""",
            w["subject_id"],
        ),
        340,
    )
    add(
        "Recent sessions",
        rows(
            db,
            "SELECT c.title,l.stage,l.updated_at FROM sessions l JOIN concepts c ON c.id=l.concept_id JOIN modules m ON m.id=c.module_id WHERE m.subject_id=? ORDER BY l.updated_at DESC LIMIT 3",
            w["subject_id"],
        ),
        250,
    )
    return sources


def argument_schema(name):
    """Inline local schema references for Ollama's grammar converter."""
    schema = (READ | WRITE)[name].model_json_schema()
    defs = schema.pop("$defs", {})

    def inline(v):
        if isinstance(v, list):
            return [inline(x) for x in v]
        if isinstance(v, dict):
            if "$ref" in v:
                return inline(defs[v["$ref"].split("/")[-1]])
            return {k: inline(x) for k, x in v.items() if k != "default"}
        return v

    return inline(schema)
