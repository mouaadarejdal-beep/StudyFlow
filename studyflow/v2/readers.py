import csv
import html
import io
import json
import re
from pathlib import Path

import mistune
from pygments import highlight
from pygments.formatters import HtmlFormatter
from pygments.lexers import get_lexer_by_name
from pygments.util import ClassNotFound

from studyflow import documents
from studyflow.db import one, rows

from .store import workspace


class Renderer(mistune.HTMLRenderer):
    def image(self, text, url, title=None):
        return html.escape(text)

    def block_code(self, code, info=None):
        try:
            lexer = get_lexer_by_name((info or "text").split()[0])
        except (ClassNotFound, IndexError):
            lexer = get_lexer_by_name("text")
        return highlight(code, lexer, HtmlFormatter(cssclass="highlight"))

    def inline_math(self, text):
        return '<span class="tex">' + html.escape(text) + "</span>"

    def block_math(self, text):
        return '<div class="tex display">' + html.escape(text) + "</div>"


def with_assets(db, wid):
    class LocalRenderer(Renderer):
        def image(self, text, url, title=None):
            match = re.fullmatch(r"studyflow-asset:([1-9][0-9]{0,17})", url)
            if match:
                fid = int(match[1])
                exists = one(db, """
                    SELECT 1 FROM note_assets a JOIN disk_files f ON f.id=a.file_id
                    JOIN notes n ON n.id=a.note_id WHERE f.id=? AND f.wid=? AND n.wid=? LIMIT 1
                """, fid, wid, wid)
                if exists:
                    return f'<img src="/api/workspaces/{wid}/disk/{fid}/content" alt="{html.escape(text, quote=True)}" loading="lazy">'
            return super().image(text, url, title)

    return mistune.create_markdown(renderer=LocalRenderer(escape=True), plugins=["table", "task_lists", "math"])


markdown = mistune.create_markdown(
    renderer=Renderer(escape=True), plugins=["table", "task_lists", "math"]
)


def upload(db, wid, name, raw, folder, tags):
    sid = workspace(db, wid)["subject_id"]
    name = Path(name).name
    ext = Path(name).suffix.lower()
    body, mime, blob, did = "", "", None, None
    if not raw:
        raise ValueError("Empty file.")
    if ext in (".pdf", ".md", ".txt"):
        # Outer savepoint is owned by the caller. Extract before writing metadata.
        pages = list(documents.extract(name, raw))
        did = db.execute(
            "INSERT INTO documents(name,format,pages,subject_id) VALUES(?,?,?,?)",
            (name, ext, len(pages), sid),
        ).lastrowid
        pos = 0
        for page, text in pages:
            for part in documents.chunks(text):
                db.execute(
                    "INSERT INTO chunks(document_id,page,position,content) VALUES(?,?,?,?)",
                    (did, page, pos, part),
                )
                pos += 1
        if ext == ".pdf":
            mime, blob = "application/pdf", raw
    elif ext in (".png", ".jpg", ".jpeg", ".webp"):
        valid = (
            (ext == ".png" and raw.startswith(b"\x89PNG\r\n\x1a\n"))
            or (ext in (".jpg", ".jpeg") and raw.startswith(b"\xff\xd8\xff"))
            or (ext == ".webp" and raw[:4] == b"RIFF" and raw[8:12] == b"WEBP")
        )
        if not valid:
            raise ValueError("Image signature does not match the file type.")
        mime = {
            ".png": "image/png",
            ".jpg": "image/jpeg",
            ".jpeg": "image/jpeg",
            ".webp": "image/webp",
        }[ext]
        blob = raw
    elif ext in (".csv", ".json", ".py", ".c", ".cpp", ".h", ".hpp"):
        body = raw.decode("utf-8-sig")
        if ext == ".json":
            json.loads(body)
    else:
        raise ValueError("Unsupported file format.")
    return db.execute(
        "INSERT INTO resources(wid,title,kind,document_id,body,blob,mime,folder,tags) VALUES(?,?,?,?,?,?,?,?,?)",
        (wid, name, ext[1:], did, body, blob, mime, folder, tags),
    ).lastrowid


def resource_detail(db, r):
    r["has_file"] = r.pop("blob") is not None
    r["chunks"] = rows(
        db,
        "SELECT id,page,position FROM chunks WHERE document_id=? ORDER BY position",
        r["document_id"],
    )
    if r["kind"] == "csv":
        reader = csv.reader(io.StringIO(r["body"]))
        import itertools

        r["table"] = [row[:48] for row in itertools.islice(reader, 1001)]
    r["body"] = r["body"][:100000]
    return r
