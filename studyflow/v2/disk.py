"""Stable subject file identities, import journal and disk-backed notes."""

import hashlib
import os
import re
import stat
from pathlib import Path

from studyflow.db import one, rows

from . import subject_files as fs
from .store import scoped, workspace


EDITABLE = {".md": "", ".txt": "", ".py": "python", ".c": "c", ".cpp": "cpp"}
IMAGES = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp"}
NOTE_LIMIT = 100000
SCAN_LIMIT = 4000


def enabled(db):
    return db.execute("PRAGMA user_version").fetchone()[0] == 4


def root_for(db, wid):
    return one(db, "SELECT * FROM subject_roots WHERE wid=?", wid) if enabled(db) else None


def require_root(db, wid):
    root = root_for(db, wid)
    if not root:
        raise LookupError("Attach a subject folder first.")
    return root


def file_for(db, wid, fid):
    file = one(db, "SELECT * FROM disk_files WHERE wid=? AND id=?", wid, fid)
    if not file:
        raise LookupError("File unavailable in this subject.")
    return file


def file_for_record(db, wid, *, note=None, resource=None):
    if not enabled(db):
        return None
    if note is not None:
        return one(db, "SELECT * FROM disk_files WHERE wid=? AND note_id=?", wid, note)
    return one(db, "SELECT * FROM disk_files WHERE wid=? AND resource_id=?", wid, resource)


def _record(db, file, info, *, digest=None, path=None):
    db.execute("""
        UPDATE disk_files SET path=?,device=?,inode=?,size=?,digest=COALESCE(?,digest),pending=0 WHERE id=?
    """, (path or file["path"], info.st_dev, info.st_ino, info.st_size, digest, file["id"]))
    return file_for(db, file["wid"], file["id"])


def _regular(root, path):
    try:
        return fs.info(root, path)
    except (fs.MissingFile, fs.UnsafePath):
        return None


def _matches(root, file):
    if file["inode"] is None:
        return []
    stack, matches, remaining = [""], [], SCAN_LIMIT
    while stack and remaining > 0:
        folder = stack.pop()
        try:
            with fs.directory(root, folder) as fd, os.scandir(fd) as entries:
                for entry in entries:
                    remaining -= 1
                    if remaining <= 0:
                        return []
                    if entry.name.startswith(".") or entry.is_symlink():
                        continue
                    relative = "/".join(filter(None, (folder, entry.name)))
                    if entry.is_dir(follow_symlinks=False):
                        stack.append(relative)
                    elif entry.inode() == file["inode"]:
                        info = entry.stat(follow_symlinks=False)
                        if info.st_dev == file["device"] and info.st_nlink == 1 and stat.S_ISREG(info.st_mode):
                            if info.st_size != file["size"]:
                                continue
                            if file["digest"]:
                                with fs.open_regular(fd, entry.name) as source:
                                    if fs.digest(source) != file["digest"]:
                                        continue
                            matches.append((relative, info))
        except fs.MissingFile:
            continue
    return matches


def locate(db, root, file):
    if file["pending"]:
        raise fs.MissingFile("This file is waiting for migration. Retry from Subject files.")
    info = _regular(root, file["path"])
    if info is not None:
        if (info.st_dev, info.st_ino, info.st_size) != (file["device"], file["inode"], file["size"]):
            return _record(db, file, info)
        return file
    matches = _matches(root, file)
    if len(matches) == 1:
        relative, info = matches[0]
        if not one(db, "SELECT id FROM disk_files WHERE wid=? AND path=?", root["wid"], relative):
            return _record(db, file, info, path=relative)
    raise fs.MissingFile("This file is missing. Relink it to its new path inside the subject folder.")


def _format(path):
    ext = Path(path).suffix.lower()
    if ext in IMAGES:
        return "image"
    if ext in EDITABLE or ext in (".h", ".hpp"):
        return ext[1:]
    return ext[1:] if ext in (".pdf", ".csv", ".json") else "other"


def details(db, wid, fid):
    root, file = require_root(db, wid), file_for(db, wid, fid)
    missing = False
    try:
        file = locate(db, root, file)
    except fs.MissingFile:
        missing = True
    return {**file, "title": Path(file["path"]).name, "kind": _format(file["path"]), "missing": missing}


def listing(db, wid, folder):
    root = require_root(db, wid)
    tracked = {f["path"]: f for f in rows(db, "SELECT * FROM disk_files WHERE wid=?", wid)}
    result, limited = [], False
    with fs.directory(root, folder) as fd, os.scandir(fd) as entries:
        for index, entry in enumerate(entries):
            if index >= 2000:
                limited = True
                break
            if entry.name.startswith(".") or entry.is_symlink():
                continue
            is_folder = entry.is_dir(follow_symlinks=False)
            if not is_folder and not entry.is_file(follow_symlinks=False):
                continue
            relative = "/".join(filter(None, (folder, entry.name)))
            file = tracked.get(relative)
            result.append({
                "path": relative, "name": entry.name, "directory": is_folder,
                "id": file["id"] if file else None, "kind": "folder" if is_folder else _format(relative),
            })
    return {"entries": sorted(result, key=lambda e: (not e["directory"], e["name"].casefold())), "limited": limited}


def register(db, root, path):
    info = fs.info(root, path)
    existing = one(db, "SELECT * FROM disk_files WHERE wid=? AND path=?", root["wid"], path)
    if existing:
        if existing["pending"]:
            raise fs.Collision("This filename is reserved by the import journal.")
        return _record(db, existing, info)
    candidates = rows(db, """
        SELECT * FROM disk_files WHERE wid=? AND device=? AND inode=? AND pending=0
    """, root["wid"], info.st_dev, info.st_ino)
    if info.st_nlink == 1 and len(candidates) == 1:
        prior = candidates[0]
        if _regular(root, prior["path"]) is None and prior["size"] == info.st_size:
            with fs.opened(root, path) as source:
                if not prior["digest"] or fs.digest(source) == prior["digest"]:
                    return _record(db, prior, info, path=path)
    fid = db.execute(
        "INSERT INTO disk_files(wid,path,device,inode,size) VALUES(?,?,?,?,?)",
        (root["wid"], path, info.st_dev, info.st_ino, info.st_size),
    ).lastrowid
    return file_for(db, root["wid"], fid)


def open_file(db, wid, path):
    root = require_root(db, wid)
    file = register(db, root, path)
    ext = Path(path).suffix.lower()
    if not file["note_id"] and ext in EDITABLE:
        try:
            content, fingerprint, _ = _read_note(root, path)
        except ValueError:
            return file
        nid = db.execute(
            "INSERT INTO notes(wid,title,body,folder,language) VALUES(?,?,?,?,?)",
            (wid, Path(path).name[:240], content, path.rpartition("/")[0], EDITABLE[ext]),
        ).lastrowid
        db.execute("UPDATE disk_files SET note_id=?,digest=? WHERE id=?", (nid, fingerprint, file["id"]))
        return file_for(db, wid, file["id"])
    return file


def exists(root, path):
    try:
        with fs.parent(root, path) as (fd, name):
            os.stat(name, dir_fd=fd, follow_symlinks=False)
        return True
    except fs.MissingFile:
        return False


def available(db, root, path):
    folder, _, name = path.rpartition("/")
    stem, ext = os.path.splitext(name)
    for index in range(1000):
        candidate = "/".join(filter(None, (folder, f"{stem}{f' ({index + 1})' if index else ''}{ext}")))
        if not exists(root, candidate) and not one(
            db, "SELECT 1 FROM disk_files WHERE wid=? AND path=?", root["wid"], candidate
        ):
            return candidate
    raise fs.Collision("Too many files use that name.")


def _safe_name(name):
    name = re.sub(r"[/\x00-\x1f]+", "_", name).strip(" .")
    return name.encode("utf-8")[:180].decode("utf-8", "ignore") or "Untitled"


def _schedule(db, root, path, content, *, note=None, resource=None):
    path = available(db, root, path)
    return db.execute("""
        INSERT INTO disk_files(wid,path,digest,note_id,resource_id,pending) VALUES(?,?,?,?,?,1)
    """, (root["wid"], path, hashlib.sha256(content).hexdigest(), note, resource)).lastrowid


def schedule_note(db, wid, nid):
    root = root_for(db, wid)
    if not root or file_for_record(db, wid, note=nid):
        return
    note = scoped(db, wid, "note", nid)
    ext = {"python": ".py", "c": ".c", "cpp": ".cpp"}.get(note["language"], ".md")
    name = _safe_name(note["title"])
    if not name.lower().endswith(ext):
        name += ext
    _schedule(db, root, "StudyFlow Notes/" + name, (note["body"] or "").encode(), note=nid)


def _resource_content(db, rid):
    resource = one(db, "SELECT blob,body,kind FROM resources WHERE id=?", rid)
    if resource["blob"] is not None:
        return resource["blob"]
    if resource["body"] and resource["kind"] in ("csv", "json", "py", "c", "cpp", "h", "hpp", "txt", "md"):
        return resource["body"].encode()
    return None


def schedule_resource(db, wid, rid):
    root = root_for(db, wid)
    if not root or file_for_record(db, wid, resource=rid):
        return
    resource = one(db, "SELECT title,kind FROM resources WHERE wid=? AND id=?", wid, rid)
    content = _resource_content(db, rid)
    if content is not None:
        name, ext = _safe_name(resource["title"]), "." + resource["kind"].lower()
        if not name.lower().endswith(ext):
            name += ext
        _schedule(db, root, "StudyFlow Resources/" + name, content, resource=rid)


def root_available(root):
    try:
        with fs.directory(root):
            return True
    except (OSError, fs.MissingFile, fs.UnsafePath):
        return False


def attach(db, wid, path, create, *, restore=False):
    workspace(db, wid)
    with db:
        db.execute("BEGIN IMMEDIATE")
        previous = root_for(db, wid)
        resolved = Path(path).expanduser().resolve()
        if previous and not restore:
            if resolved != Path(previous["path"]):
                raise fs.Collision("This subject already has a folder. Retry using the attached folder.")
            if not root_available(previous):
                raise fs.MissingFile("Relink the subject folder before retrying migration.")
            root = previous
        else:
            if previous and root_available(previous):
                raise fs.Collision("The attached subject folder is still available.")
            if restore and (not previous or create):
                raise ValueError("Choose the existing restored subject folder.")
            resolved = fs.directory_choice(path, False) if restore or not create else resolved
            for record in rows(db, "SELECT path FROM subject_roots WHERE wid<>?", wid):
                other = Path(record["path"])
                if other == resolved or other in resolved.parents or resolved in other.parents:
                    raise fs.Collision("Subject folders cannot overlap.")
            if create:
                resolved = fs.directory_choice(path, True)
            info = resolved.stat()
            db.execute("""
                INSERT INTO subject_roots VALUES(?,?,?,?)
                ON CONFLICT(wid) DO UPDATE SET path=excluded.path,device=excluded.device,inode=excluded.inode
            """, (wid, str(resolved), info.st_dev, info.st_ino))
            root = require_root(db, wid)
        for item in rows(db, "SELECT id FROM notes WHERE wid=?", wid):
            schedule_note(db, wid, item["id"])
        for item in rows(db, "SELECT id FROM resources WHERE wid=?", wid):
            schedule_resource(db, wid, item["id"])
    finish_pending(db, root)
    return root


def finish_pending(db, root):
    # Each planned path and expected digest is durable before the first publish.
    for pending in rows(db, "SELECT id FROM disk_files WHERE wid=? AND pending=1 ORDER BY id", root["wid"]):
        with db:
            db.execute("BEGIN IMMEDIATE")
            file = file_for(db, root["wid"], pending["id"])
            if not file["pending"]:
                continue
            content = ((scoped(db, root["wid"], "note", file["note_id"])["body"] or "").encode()
                       if file["note_id"] else _resource_content(db, file["resource_id"]))
            if content is None or hashlib.sha256(content).hexdigest() != file["digest"]:
                raise fs.RevisionConflict("The migration source changed. Its original copy is still available.")
            if not exists(root, file["path"]):
                fs.create_file(root, file["path"], content, parents=True)
            with fs.opened(root, file["path"]) as published:
                if fs.digest(published) != file["digest"]:
                    raise fs.Collision("A migration filename is occupied by different content. Move that file and retry.")
                _record(db, file, os.fstat(published.fileno()))


def _read_note(root, path):
    with fs.opened(root, path) as source:
        raw = source.read(NOTE_LIMIT * 4 + 1)
        info = os.fstat(source.fileno())
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise ValueError("This file is not UTF-8. Open it in your system editor.") from exc
    if len(text) > NOTE_LIMIT:
        raise ValueError("This file is too large to edit in Studio. Open it in your system editor.")
    return text, hashlib.sha256(raw).hexdigest(), info


def read_note(db, wid, nid):
    note = scoped(db, wid, "note", nid)
    file = file_for_record(db, wid, note=nid)
    if not file:
        return note
    root = require_root(db, wid)
    note.update(file_id=file["id"], file_path=file["path"])
    try:
        file = locate(db, root, file)
        content, fingerprint, info = _read_note(root, file["path"])
    except fs.MissingFile:
        return dict(note, file_missing=True)
    if fingerprint != file["digest"]:
        db.execute("""
            UPDATE notes SET body=?,version=version+1,updated_at=CURRENT_TIMESTAMP WHERE id=?
        """, (content, nid))
        _record(db, file, info, digest=fingerprint)
        note = scoped(db, wid, "note", nid)
    return dict(note, body=content, file_id=file["id"], file_path=file["path"])


def save_note_content(db, wid, nid, body):
    file = file_for_record(db, wid, note=nid)
    if file:
        root = require_root(db, wid)
        file = locate(db, root, file)
        raw = body.encode()
        if hashlib.sha256(raw).hexdigest() == file["digest"]:
            return
        info = fs.replace(root, file["path"], raw, file["digest"])
        _record(db, file, info, digest=hashlib.sha256(raw).hexdigest())


def new_folder(root, path):
    with fs.parent(root, path) as (fd, name):
        try:
            os.mkdir(name, dir_fd=fd)
        except FileExistsError as exc:
            raise fs.Collision("A file or folder already exists at that path.") from exc


def move_file(db, wid, fid, path, relink):
    root, file = require_root(db, wid), file_for(db, wid, fid)
    fs.parts(path)
    if _format(path) != _format(file["path"]) and (file["note_id"] or file["resource_id"]):
        raise ValueError("Keep the file format when renaming or relinking a study file.")
    taken = one(db, "SELECT id FROM disk_files WHERE wid=? AND path=? AND id<>?", wid, path, fid)
    if taken:
        raise fs.Collision("That path already belongs to a different study file.")
    if relink:
        info = fs.info(root, path)
    else:
        file = locate(db, root, file)
        if path != file["path"]:
            fs.move(root, file["path"], path)
        info = fs.info(root, path)
    return _record(db, file, info, path=path)


def move_folder(db, wid, before, after):
    root = require_root(db, wid)
    fs.parts(before)
    fs.parts(after)
    files = rows(db, "SELECT * FROM disk_files WHERE wid=?", wid)
    moving = [file for file in files if file["path"].startswith(before + "/")]
    occupied = {file["path"] for file in files} - {file["path"] for file in moving}
    destinations = [(after + file["path"][len(before):], file["id"]) for file in moving]
    if any(path in occupied for path, _ in destinations):
        raise fs.Collision("A stored study file already uses the destination.")
    fs.move(root, before, after, is_directory=True)
    db.executemany("UPDATE disk_files SET path=? WHERE id=?", destinations)
