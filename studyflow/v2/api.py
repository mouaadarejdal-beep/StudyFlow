import json
import os
import sqlite3
import time
from contextlib import asynccontextmanager, closing
from datetime import date
from typing import Annotated
from urllib.parse import urlsplit

from fastapi import Body, Depends, FastAPI, HTTPException, Query, Request
from fastapi.responses import JSONResponse, Response, StreamingResponse
from starlette.middleware.trustedhost import TrustedHostMiddleware

from studyflow import assessment, learning
from studyflow.ai import Ollama
from studyflow.db import one, rows

from . import models as m
from . import disk, disk_previews, disk_routes, exams, readers, subject_files as fs, tools
from .queue import Queue, WorkspaceEngine
from .store import add_workspace, connect, initialize, path, scoped, state, v2_path, v3_path, workspace
from .upgrade import STORAGE_SETTING, STORAGE_SETTING_V4, upgrade, upgrade_v4


@asynccontextmanager
async def lifespan(app):
    if os.environ.get("STUDYFLOW_V4_DB"):
        target = upgrade_v4(path(), v3_path(), v2_path())
    elif os.environ.get("STUDYFLOW_V3_DB"):
        target = upgrade(path(), v2_path())
    else:
        target = initialize()
    with closing(connect(target)) as db:
        db.execute("PRAGMA journal_mode=WAL")
    app.state.queue = Queue(target)
    app.state.queue.start()
    try:
        yield
    finally:
        app.state.queue.close()


app = FastAPI(
    title="StudyFlow Local Workspace",
    version=next((str(version) for version in (4, 3) if os.environ.get(f"STUDYFLOW_V{version}_DB")), "2"),
    lifespan=lifespan,
    docs_url=None,
    redoc_url=None,
    openapi_url="/api/openapi.json",
)
app.add_middleware(
    TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost", "testserver"]
)
app.include_router(disk_routes.router)


@app.middleware("http")
async def local_browser(request, call_next):
    origin = request.headers.get("origin")
    if origin and origin not in (
        "http://127.0.0.1:5173",
        "http://localhost:5173",
        "http://127.0.0.1:8765",
        "http://localhost:8765",
        f"http://127.0.0.1:{int(os.getenv('STUDYFLOW_FRONTEND_PORT', '5173'))}",
    ):
        return JSONResponse({"detail": "Unknown browser origin"}, 403)
    if (
        request.method not in ("GET", "HEAD", "OPTIONS")
        and request.headers.get("X-StudyFlow") != "local"
    ):
        return JSONResponse({"detail": "Missing local client header"}, 403)
    return await call_next(request)


@app.exception_handler(ValueError)
async def invalid(req, exc):
    return JSONResponse({"detail": str(exc)[:450]}, 422)


@app.exception_handler(LookupError)
async def missing(req, exc):
    return JSONResponse({"detail": str(exc)}, 404)


@app.exception_handler(sqlite3.IntegrityError)
async def conflict(req, exc):
    return JSONResponse(
        {"detail": "This change conflicts with saved workspace data."}, 409
    )


@app.exception_handler(fs.Collision)
@app.exception_handler(fs.RevisionConflict)
async def disk_conflict(req, exc):
    return JSONResponse({"detail": str(exc)}, 409)


@app.exception_handler(FileNotFoundError)
@app.exception_handler(PermissionError)
async def disk_unavailable(req, exc):
    return JSONResponse({"detail": "The folder is missing or cannot be accessed."}, 422)


def database():
    with closing(connect()) as db, db:
        yield db


DB = Annotated[sqlite3.Connection, Depends(database)]
W = "/api/workspaces/{wid}"


@app.get("/api/status")
def status():
    return {"model": "qwen3:4b", "status": Ollama().status()}


@app.get("/api/storage")
def storage(db: DB):
    v4 = one(db, "SELECT value FROM settings WHERE key=?", STORAGE_SETTING_V4)
    if v4:
        return json.loads(v4["value"])
    setting = one(db, "SELECT value FROM settings WHERE key=?", STORAGE_SETTING)
    return dict(json.loads(setting["value"]), version=3) if setting else {"scope": "", "importV2": False, "version": 2}


@app.get("/api/workspaces")
def spaces(db: DB):
    return rows(db, "SELECT * FROM workspaces ORDER BY archived,name")


@app.post("/api/workspaces", response_model=m.Identifier)
def create_space(p: m.Space, db: DB):
    return {"id": add_workspace(db, **p.model_dump())}


@app.patch(W)
def edit_space(wid: int, p: m.SpaceEdit, db: DB):
    w = workspace(db, wid)
    db.execute(
        "UPDATE workspaces SET name=?,archived=? WHERE id=?", (p.name, p.archived, wid)
    )
    db.execute("UPDATE subjects SET name=? WHERE id=?", (p.name, w["subject_id"]))
    return {"id": wid}


@app.get(W)
def overview(wid: int, db: DB):
    settle_focus(db)
    return state(db, wid)


@app.get("/api/search")
def search(db: DB, q: str = Query(min_length=1, max_length=200)):
    return [
        dict(item, wid=w["id"], workspace=w["name"])
        for w in spaces(db)
        if not w["archived"]
        for item in tools.search(db, w["id"], q)
    ][:80]


@app.post(W + "/modules", response_model=m.Identifier)
def module(wid: int, p: m.Named, db: DB):
    sid = workspace(db, wid)["subject_id"]
    return {
        "id": db.execute(
            "INSERT INTO modules(subject_id,title,position) SELECT ?,?,COALESCE(MAX(position),-1)+1 FROM modules WHERE subject_id=?",
            (sid, p.title, sid),
        ).lastrowid
    }


@app.post(W + "/modules/{mid}/concepts")
def concept(wid: int, mid: int, p: m.Concept, db: DB):
    scoped(db, wid, "module", mid)
    cid = learning.insert_concept(
        db, mid, p.title, p.objective, p.minutes, p.application
    )
    learning.set_prerequisites(db, cid, p.prerequisites)
    return {"id": cid}


@app.put(W + "/concepts/{cid}")
def edit_concept(wid: int, cid: int, p: m.Concept, db: DB):
    scoped(db, wid, "concept", cid)
    db.execute(
        "UPDATE concepts SET title=?,objective=?,minutes=?,application=? WHERE id=?",
        (p.title, p.objective, p.minutes, p.application, cid),
    )
    learning.set_prerequisites(db, cid, p.prerequisites)
    return {"id": cid}


@app.get(W + "/concepts/{cid}")
def lesson(wid: int, cid: int, db: DB):
    c = scoped(db, wid, "concept", cid)
    return dict(
        c,
        materials=rows(
            db, "SELECT * FROM materials WHERE concept_id=? ORDER BY id", cid
        ),
        session=one(db, "SELECT * FROM sessions WHERE concept_id=?", cid),
        questions=rows(
            db,
            "SELECT id,kind,stage,prompt,options FROM questions WHERE concept_id=? ORDER BY id DESC",
            cid,
        ),
        history=rows(
            db,
            """SELECT a.response,s.score,s.feedback,s.method,q.prompt,s.created_at FROM questions q JOIN answers a ON a.question_id=q.id JOIN assessments s ON s.answer_id=a.id WHERE q.concept_id=? ORDER BY s.id DESC""",
            cid,
        ),
    )


@app.post(W + "/concepts/{cid}/visit")
def visit(wid: int, cid: int, stage: str, db: DB):
    scoped(db, wid, "concept", cid)
    learning.visit(db, cid, stage)
    return {"stage": stage}


@app.post(W + "/notes", response_model=m.Identifier)
def note(wid: int, p: m.Note, db: DB):
    workspace(db, wid)
    nid = tools.insert_note(db, wid, p)
    if root := disk.root_for(db, wid):
        db.commit()
        disk.finish_pending(db, root)
    return {"id": nid}


@app.get(W + "/notes/{nid}", response_model=m.NoteResponse, response_model_exclude_unset=True)
def get_note(wid: int, nid: int, db: DB):
    if disk.enabled(db):
        db.execute("BEGIN IMMEDIATE")
    return disk.read_note(db, wid, nid)


@app.put(W + "/notes/{nid}")
def save_note(wid: int, nid: int, p: m.EditNote, db: DB):
    if disk.enabled(db):
        db.execute("BEGIN IMMEDIATE")
    current = disk.read_note(db, wid, nid)
    if current.get("file_missing") or current["version"] != p.version:
        raise HTTPException(409, "The file moved or another editor saved a newer revision. Your local draft is retained.")
    for k in ("concept", "resource"):
        if ident := getattr(p, k + "_id"):
            scoped(db, wid, k, ident)
    disk.save_note_content(db, wid, nid, p.body)
    ok = db.execute(
        """UPDATE notes SET title=?,body=?,folder=?,tags=?,language=?,concept_id=?,resource_id=?,anchor=?,version=version+1,updated_at=CURRENT_TIMESTAMP WHERE wid=? AND id=? AND version=?""",
        (
            p.title,
            p.body,
            p.folder,
            p.tags,
            p.language,
            p.concept_id,
            p.resource_id,
            p.anchor,
            wid,
            nid,
            p.version,
        ),
    ).rowcount
    if not ok:
        raise HTTPException(
            409, "Another editor saved a newer revision. Your local draft is retained."
        )
    return {"version": p.version + 1}


@app.post("/api/preview")
def preview(body: Annotated[str, Body(max_length=100000)], db: DB, language: str = "", wid: int | None = None):
    render = readers.markdown
    if wid is not None and disk.enabled(db):
        render = readers.with_assets(db, wid)
    return {
        "html": readers.Renderer().block_code(body, language)
        if language
        else render(body)
    }


@app.post(W + "/links", response_model=m.Identifier)
def add_link(wid: int, p: m.Link, db: DB):
    workspace(db, wid)
    url = urlsplit(p.url)
    if url.scheme not in ("http", "https") or not url.hostname:
        raise ValueError("Enter an HTTP or HTTPS URL.")
    return {
        "id": db.execute(
            "INSERT INTO resources(wid,title,kind,url,body,folder,tags) VALUES(?,?,?,?,?,?,?)",
            (wid, p.title, p.kind, p.url, p.body, p.folder, p.tags),
        ).lastrowid
    }


@app.post(W + "/files", response_model=m.Identifier)
async def upload(
    wid: int,
    request: Request,
    db: DB,
    name: str = Query(max_length=240),
    folder: str = Query("", max_length=240),
    tags: str = Query("", max_length=240),
):
    raw = bytearray()
    async for chunk in request.stream():
        if len(raw) + len(chunk) > 16 * 1024 * 1024:
            raise HTTPException(413, "File exceeds 16 MiB.")
        raw.extend(chunk)
    from starlette.concurrency import run_in_threadpool

    rid = await run_in_threadpool(
        readers.upload, db, wid, name, bytes(raw), folder, tags
    )
    if root := disk.root_for(db, wid):
        disk.schedule_resource(db, wid, rid)
        db.commit()
        await run_in_threadpool(disk.finish_pending, db, root)
    return {"id": rid}


@app.get(W + "/resources/{rid}")
def resource(wid: int, rid: int, db: DB):
    result = readers.resource_detail(db, scoped(db, wid, "resource", rid))
    if mapped := disk.file_for_record(db, wid, resource=rid):
        result["local_file_id"] = mapped["id"]
    return result


@app.get(W + "/resources/{rid}/file")
def file(wid: int, rid: int, db: DB, request: Request):
    if mapped := disk.file_for_record(db, wid, resource=rid):
        root, current = disk_routes.current_file(db, wid, mapped["id"])
        return disk_previews.file_response(root, current["path"], request.headers.get("range"))
    r = scoped(db, wid, "resource", rid)
    if r["blob"] is None:
        raise LookupError("Original file unavailable.")
    return Response(
        r["blob"], media_type=r["mime"], headers={"X-Content-Type-Options": "nosniff"}
    )


@app.get(W + "/chunks/{chunk}")
def excerpt(wid: int, chunk: int, db: DB):
    return scoped(db, wid, "chunk", chunk)


@app.post(W + "/tasks", response_model=m.Identifier)
def task(wid: int, p: m.Task, db: DB):
    workspace(db, wid)
    return {"id": tools.insert_task(db, wid, p)}


@app.put(W + "/tasks/{tid}")
def edit_task(wid: int, tid: int, p: m.Task, db: DB):
    scoped(db, wid, "task", tid)
    db.execute(
        "UPDATE tasks SET title=?,priority=?,due=?,done=? WHERE id=?",
        (p.title, p.priority, str(p.due or ""), p.done, tid),
    )
    return {"id": tid}


@app.post(W + "/cards", response_model=m.Identifier)
def card(wid: int, p: m.Card, db: DB):
    workspace(db, wid)
    return {
        "id": db.execute(
            "INSERT INTO cards(wid,deck,front,back,due) VALUES(?,?,?,?,?)",
            (wid, p.deck, p.front, p.back, date.today().isoformat()),
        ).lastrowid
    }


@app.put(W + "/cards/{cid}")
def edit_card(wid: int, cid: int, p: m.Card, db: DB):
    scoped(db, wid, "card", cid)
    db.execute(
        "UPDATE cards SET deck=?,front=?,back=? WHERE id=?",
        (p.deck, p.front, p.back, cid),
    )
    return {"id": cid}


@app.post(W + "/cards/{cid}/review")
def review_card(wid: int, cid: int, remembered: bool, db: DB):
    db.execute("BEGIN IMMEDIATE")
    c = scoped(db, wid, "card", cid)
    if c["due"] > date.today().isoformat():
        raise ValueError("This card has already been reviewed.")
    streak, due = assessment.review(100 if remembered else 0, c["streak"], date.today())
    db.execute("UPDATE cards SET streak=?,due=? WHERE id=?", (streak, due, cid))
    db.execute(
        "INSERT INTO card_reviews(card_id,remembered) VALUES(?,?)", (cid, remembered)
    )
    return {"due": due}


def settle_focus(db):
    db.execute(
        "UPDATE focus SET ended=started+seconds WHERE ended IS NULL AND started+seconds<=?",
        (int(time.time()),),
    )


@app.post(W + "/focus")
def focus(wid: int, db: DB, minutes: int = Query(25, ge=1, le=240)):
    workspace(db, wid)
    settle_focus(db)
    if one(db, "SELECT id FROM focus WHERE ended IS NULL"):
        raise HTTPException(409, "A timer is already running.")
    return {
        "id": db.execute(
            "INSERT INTO focus(wid,started,seconds) VALUES(?,?,?)",
            (wid, int(time.time()), minutes * 60),
        ).lastrowid
    }


@app.post(W + "/focus/stop")
def stop(wid: int, db: DB):
    db.execute(
        "UPDATE focus SET ended=min(started+seconds,?) WHERE wid=? AND ended IS NULL",
        (int(time.time()), wid),
    )
    return {"stopped": True}


@app.get(W + "/notes/{nid}/runs")
def runs(wid: int, nid: int, db: DB):
    scoped(db, wid, "note", nid)
    return rows(db, "SELECT * FROM runs WHERE note_id=? ORDER BY id DESC", nid)


@app.post(W + "/notes/{nid}/runs")
def add_run(wid: int, nid: int, p: m.Run, db: DB):
    if not scoped(db, wid, "note", nid)["language"]:
        raise ValueError("Select a code file.")
    return {
        "id": db.execute(
            "INSERT INTO runs(note_id,stdin,stdout) VALUES(?,?,?)",
            (nid, p.stdin, p.stdout),
        ).lastrowid
    }


@app.get("/api/settings")
def settings(db: DB):
    return WorkspaceEngine(db).settings()


@app.put("/api/settings")
def set_settings(p: m.Settings, db: DB):
    db.execute(
        "INSERT OR REPLACE INTO settings VALUES('inference',?)", (p.model_dump_json(),)
    )
    return p


@app.post(W + "/jobs", status_code=202, response_model=m.Identifier)
def job(wid: int, p: m.RequestJob, request: Request, db: DB):
    return {"id": request.app.state.queue.submit(db, wid, p)}


@app.get(W + "/jobs/{jid}", response_model=m.JobResponse)
def result(wid: int, jid: int, db: DB):
    return scoped(db, wid, "job", jid)


@app.post(W + "/jobs/{jid}/cancel")
def cancel(wid: int, jid: int, db: DB):
    return {"id": jid, "state": Queue.cancel(db, wid, jid)}


@app.get(W + "/jobs/{jid}/stream")
async def stream(wid: int, jid: int):
    import asyncio

    with closing(connect()) as db:
        scoped(db, wid, "job", jid)

    async def events():
        previous = None
        while True:
            with closing(connect()) as db:
                item = scoped(db, wid, "job", jid)
            if item != previous:
                yield "data: " + json.dumps(item) + "\n\n"
            if item["state"] not in ("queued", "running"):
                break
            previous = item
            await asyncio.sleep(0.25)

    return StreamingResponse(
        events(), media_type="text/event-stream", headers={"Cache-Control": "no-store"}
    )


@app.post(W + "/proposals/{pid}")
def decide(wid: int, pid: int, approve: bool, db: DB):
    status = tools.decide(db, wid, pid, approve)
    if root := disk.root_for(db, wid):
        disk.finish_pending(db, root)
    return {"state": status}


@app.get(W + "/exams/{eid}")
def exam(wid: int, eid: int, db: DB):
    return exams.snapshot(db, wid, eid)


@app.post(W + "/exams/{eid}/start")
def start_exam(wid: int, eid: int, db: DB):
    exams.start(db, wid, eid)
    return {"id": eid}


@app.put(W + "/exams/{eid}/answers/{qid}")
def exam_answer(
    wid: int, eid: int, qid: int, p: Annotated[str, Body(max_length=4000)], db: DB
):
    exams.save_answer(db, wid, eid, qid, p)
    return {"saved": True}


@app.post(W + "/exams/{eid}/finish")
def finish(wid: int, eid: int, request: Request, db: DB):
    return {"id": exams.submit(db, wid, eid, request.app.state.queue)}


@app.get("/api/knowledge")
def graph(db: DB):
    from studyflow.planner import inventory

    work = {w["subject_id"]: w["id"] for w in spaces(db)}
    return {
        "nodes": [dict(c, wid=work[c["subject_id"]]) for c in inventory(db)],
        "related": rows(db, "SELECT * FROM relations"),
    }


@app.put(W + "/concepts/{cid}/related/{other}")
def related(wid: int, cid: int, other: int, linked: bool, db: DB):
    scoped(db, wid, "concept", cid)
    if cid == other or not one(db, "SELECT id FROM concepts WHERE id=?", other):
        raise ValueError("Select two distinct concepts.")
    a, b = sorted([cid, other])
    if linked:
        db.execute("INSERT OR IGNORE INTO relations VALUES(?,?)", (a, b))
    else:
        db.execute("DELETE FROM relations WHERE a=? AND b=?", (a, b))
    return {"linked": linked}


@app.get(W + "/plan")
def plan(wid: int, db: DB):
    from studyflow.planner import recommend

    w = workspace(db, wid)
    key = f"goals/{wid}"
    setting = one(db, "SELECT value FROM settings WHERE key=?", key)
    goals = json.loads(setting["value"]) if setting else {"daily": 25, "weekly": 125}
    task = one(
        db,
        "SELECT * FROM tasks WHERE wid=? AND done=0 ORDER BY due='',due,priority='High' DESC,id LIMIT 1",
        wid,
    )
    concept = recommend(db, w["minutes"], subject_id=w["subject_id"])
    return dict(goals=goals, task=task, concept=concept)


@app.put(W + "/goals")
def goals(
    wid: int,
    db: DB,
    daily: int = Query(ge=1, le=1440),
    weekly: int = Query(ge=1, le=10080),
):
    workspace(db, wid)
    db.execute(
        "INSERT OR REPLACE INTO settings VALUES(?,?)",
        (f"goals/{wid}", json.dumps(dict(daily=daily, weekly=weekly))),
    )
    return {"saved": True}


@app.get(W + "/concepts/{cid}/threads")
def threads(wid: int, cid: int, db: DB):
    scoped(db, wid, "concept", cid)
    return rows(
        db,
        "SELECT id,params,result FROM jobs WHERE wid=? AND kind='companion' AND state='done' AND json_extract(params,'$.concept_id')=? ORDER BY id DESC",
        wid,
        cid,
    )


@app.patch(W + "/resources/{rid}")
def edit_resource(wid: int, rid: int, p: m.ResourceEdit, db: DB):
    r = scoped(db, wid, "resource", rid)
    if p.body is not None and r["kind"] not in ("Website", "Video"):
        raise ValueError("Edit uploaded content by adding a linked note.")
    db.execute(
        "UPDATE resources SET title=?,tags=?,folder=?,body=COALESCE(?,body) WHERE id=?",
        (p.title, p.tags, p.folder, p.body, rid),
    )
    return {"id": rid}


@app.get(W + "/project")
def project(wid: int, db: DB):
    from . import projects

    workspace(db, wid)
    return projects.read(db, wid)


@app.put(W + "/project")
def link_project(wid: int, path: Annotated[str, Body(max_length=4096)], db: DB):
    from . import projects

    workspace(db, wid)
    if not path:
        db.execute("DELETE FROM settings WHERE key=?", (f"project/{wid}",))
        return {"path": "", "changes": []}
    try:
        result = projects.staged(path)
    except OSError as exc:
        raise ValueError("Project directory unavailable.") from exc
    db.execute(
        "INSERT OR REPLACE INTO settings VALUES(?,?)",
        (f"project/{wid}", result["path"]),
    )
    return result


@app.post(W + "/resources/{rid}/read-public")
def public_excerpt(wid: int, rid: int, db: DB):
    import http.client

    from .webreader import read_public

    r = scoped(db, wid, "resource", rid)
    if r["kind"] != "Website":
        raise ValueError("Choose a saved website link.")
    try:
        return read_public(r["url"])
    except (OSError, http.client.HTTPException, LookupError) as exc:
        raise ValueError(
            "Page unavailable. You can paste readable text in Resource details."
        ) from exc
