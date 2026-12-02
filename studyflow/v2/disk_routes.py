import json
import os
import shutil
import sqlite3
import subprocess
from contextlib import closing
from pathlib import Path
from typing import Annotated
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import Response
from pydantic import Field

from studyflow.db import one

from . import disk, disk_previews, subject_files as fs, subject_resume, tools
from .models import Model, Note
from .store import connect, scoped, workspace
from .subject_resume import DiskView, SubjectResume


router = APIRouter(prefix="/api")
W = "/workspaces/{wid}"
PathText = Annotated[str, Field(min_length=1, max_length=4096)]


def database():
    with closing(connect()) as db, db:
        if not disk.enabled(db):
            raise HTTPException(404, "Subject folders are available in Studio V4.")
        yield db


DB = Annotated[sqlite3.Connection, Depends(database)]


class Directory(Model):
    path: PathText
    create: bool = False
    restore: bool = False


class RelativePath(Model):
    path: PathText


class Move(RelativePath):
    relink: bool = False


class MoveFolder(RelativePath):
    before: PathText


class Annotation(DiskView):
    text: Annotated[str, Field(max_length=12000)] = ""


@router.get("/subjects")
def subjects(db: DB):
    return subject_resume.summaries(db)


@router.get(W + "/resume")
def resume(wid: int, db: DB):
    return subject_resume.get(db, wid)


@router.put(W + "/resume")
def save_resume(wid: int, body: SubjectResume, db: DB):
    subject_resume.save(db, wid, body)
    return {"saved": True}


@router.get(W + "/subject-folder")
def subject_folder(wid: int, db: DB):
    workspace(db, wid)
    root = disk.root_for(db, wid)
    if not root:
        return None
    pending = one(db, "SELECT COUNT(*) AS count FROM disk_files WHERE wid=? AND pending=1", wid)["count"]
    return {"path": root["path"], "pending": pending, "available": disk.root_available(root)}


@router.put(W + "/subject-folder")
def attach_folder(wid: int, body: Directory, db: DB):
    root = disk.attach(db, wid, body.path, body.create, restore=body.restore)
    return {"path": root["path"], "pending": 0, "available": True}


@router.get(W + "/disk")
def browse(wid: int, db: DB, folder: str = Query("", max_length=4096)):
    return disk.listing(db, wid, folder)


@router.post(W + "/disk/folders")
def mkdir(wid: int, body: RelativePath, db: DB):
    disk.new_folder(disk.require_root(db, wid), body.path)
    return {"created": True}


@router.post(W + "/disk/folders/move")
def move_directory(wid: int, body: MoveFolder, db: DB):
    db.execute("BEGIN IMMEDIATE")
    disk.move_folder(db, wid, body.before, body.path)
    return {"moved": True}


@router.post(W + "/disk/files")
def create_file(wid: int, body: RelativePath, db: DB):
    db.execute("BEGIN IMMEDIATE")
    root = disk.require_root(db, wid)
    if one(db, "SELECT 1 FROM disk_files WHERE wid=? AND path=?", wid, body.path):
        raise fs.Collision("This filename is reserved by a study file.")
    fs.create_file(root, body.path, b"")
    return disk.open_file(db, wid, body.path)


@router.post(W + "/disk/import")
async def import_file(wid: int, request: Request, db: DB, name: str = Query(max_length=255),
                      folder: str = Query("", max_length=4096)):
    if len(fs.parts(name)) != 1:
        raise ValueError("Choose a filename without a directory.")
    path = "/".join(filter(None, (folder, name)))
    root = disk.require_root(db, wid)
    with fs.parent(root, path) as (fd, basename), fs.staging(fd) as (target, file):
        size = 0
        async for part in request.stream():
            size += len(part)
            if size > 512 * 1024 * 1024:
                raise HTTPException(413, "Attach large local files in place or copy them into the subject folder.")
            target.write(part)
        fs.sync(target)
        db.execute("BEGIN IMMEDIATE")
        if one(db, "SELECT 1 FROM disk_files WHERE wid=? AND path=?", wid, path):
            raise fs.Collision("This filename is reserved by a study file.")
        fs.publish(fd, file, basename)
        return disk.open_file(db, wid, path)


@router.post(W + "/disk/open")
def open_file(wid: int, body: RelativePath, db: DB):
    db.execute("BEGIN IMMEDIATE")
    return disk.open_file(db, wid, body.path)


@router.get(W + "/disk/{fid}")
def file_metadata(wid: int, fid: int, db: DB):
    return disk.details(db, wid, fid)


@router.patch(W + "/disk/{fid}")
def move_file(wid: int, fid: int, body: Move, db: DB):
    db.execute("BEGIN IMMEDIATE")
    disk.move_file(db, wid, fid, body.path, body.relink)
    return disk.details(db, wid, fid)


def current_file(db, wid, fid):
    root = disk.require_root(db, wid)
    file = disk.details(db, wid, fid)
    if file["missing"]:
        raise fs.MissingFile("This file is missing. Relink it inside the subject folder.")
    return root, file


@router.get(W + "/disk/{fid}/content")
def content(wid: int, fid: int, request: Request, db: DB):
    root, file = current_file(db, wid, fid)
    return disk_previews.file_response(root, file["path"], request.headers.get("range"))


@router.get(W + "/disk/{fid}/preview")
def preview(wid: int, fid: int, db: DB, page: int = Query(1, ge=1)):
    root, file = current_file(db, wid, fid)
    return disk_previews.preview(root, file, page)


@router.get(W + "/disk/{fid}/pages/{page}")
def page_image(wid: int, fid: int, page: int, db: DB):
    root, file = current_file(db, wid, fid)
    if file["kind"] != "pdf":
        raise ValueError("Choose a PDF.")
    png, _, _ = disk_previews.render_page(root, file["path"], page)
    return Response(png, media_type="image/png", headers={"Cache-Control": "no-store"})


@router.post(W + "/disk/{fid}/ocr")
def ocr(wid: int, fid: int, body: DiskView, db: DB):
    root, file = current_file(db, wid, fid)
    if file["kind"] != "pdf":
        raise ValueError("Choose a PDF page.")
    png, _, _ = disk_previews.render_page(root, file["path"], body.page, body.region and body.region.bounds())
    return {"text": disk_previews.recognize(png)}


@router.post(W + "/disk/{fid}/system-open")
def system_open(wid: int, fid: int, db: DB):
    root, file = current_file(db, wid, fid)
    opener = shutil.which("xdg-open")
    if not opener:
        raise ValueError("The Fedora system opener is unavailable. Use the displayed path in Dolphin.")
    with fs.opened(root, file["path"]):
        process = subprocess.Popen([opener, str(Path(root["path"], file["path"]))], stdin=subprocess.DEVNULL,
                                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
    try:
        if process.wait(timeout=0.25):
            raise ValueError("Fedora could not open this file. Open its displayed path in Dolphin.")
    except subprocess.TimeoutExpired:
        pass
    return {"opened": True}


def save_asset(db, root, nid, raw, ext):
    path = "StudyFlow Assets/" + uuid4().hex + ext
    fs.create_file(root, path, raw, parents=True)
    fid = disk.register(db, root, path)["id"]
    db.execute("INSERT INTO note_assets VALUES(?,?)", (nid, fid))
    return fid


@router.post(W + "/notes/{nid}/assets")
async def attach_image(wid: int, nid: int, request: Request, db: DB):
    root = disk.require_root(db, wid)
    scoped(db, wid, "note", nid)
    raw = bytearray()
    async for part in request.stream():
        if len(raw) + len(part) > 8 * 1024 * 1024:
            raise HTTPException(413, "Choose an image below 8 MiB.")
        raw.extend(part)
    if raw.startswith(b"\x89PNG\r\n\x1a\n"):
        ext = ".png"
    elif raw.startswith(b"\xff\xd8\xff"):
        ext = ".jpg"
    elif raw[:4] == b"RIFF" and raw[8:12] == b"WEBP":
        ext = ".webp"
    else:
        raise ValueError("Paste a PNG, JPEG or WebP image.")
    fid = save_asset(db, root, nid, raw, ext)
    return {"id": fid, "markdown": f"![Attached image](studyflow-asset:{fid})"}


@router.get(W + "/notes/{nid}/source")
def source_anchor(wid: int, nid: int, db: DB):
    scoped(db, wid, "note", nid)
    anchor = one(db, "SELECT file_id,page,label,region FROM source_anchors WHERE note_id=?", nid)
    if anchor and anchor["region"]:
        anchor["region"] = json.loads(anchor["region"])
    return anchor


@router.post(W + "/disk/{fid}/annotations")
def create_annotation(wid: int, fid: int, body: Annotation, db: DB):
    root, file = current_file(db, wid, fid)
    if file["kind"] != "pdf":
        raise ValueError("Choose a PDF page.")
    with fs.opened(root, file["path"]) as original:
        before = os.fstat(original.fileno())
        png, extracted, label = disk_previews.render_page(root, file["path"], body.page, body.region and body.region.bounds())
        current = fs.info(root, file["path"])
        if (before.st_ino, before.st_size, before.st_mtime_ns) != (current.st_ino, current.st_size, current.st_mtime_ns):
            raise fs.RevisionConflict("The PDF changed. Reopen the page before saving the excerpt.")
        version = f"{current.st_dev}:{current.st_ino}:{current.st_size}:{current.st_mtime_ns}"
    excerpt = body.text.strip() or extracted.strip()
    quoted = "\n".join("> " + line for line in excerpt.splitlines())
    title = f"{file['title'][:210]} · page {body.page}"
    document = f"# {title}\n\n[Open source page](#w/{wid}/file/{fid}/p/{body.page})\n\n{quoted}"
    nid = tools.insert_note(db, wid, Note(title=title, body=document, resource_id=file["resource_id"]),
                            schedule=False)
    if body.region:
        asset = save_asset(db, root, nid, png, ".png")
        document += f"\n\n![PDF region](studyflow-asset:{asset})"
        db.execute("UPDATE notes SET body=? WHERE id=?", (document, nid))
    db.execute("INSERT INTO source_anchors VALUES(?,?,?,?,?,?,?)", (
        nid, fid, body.page, label, body.region and body.region.model_dump_json(), excerpt, version,
    ))
    disk.schedule_note(db, wid, nid)
    db.commit()
    disk.finish_pending(db, root)
    return {"id": nid, "title": title}
