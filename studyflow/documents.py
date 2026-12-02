import json
from pathlib import Path

from .db import one

LIMIT = 16 * 1024 * 1024


def extract(name, blob):
    ext = Path(name).suffix.lower()
    if len(blob) > LIMIT:
        raise ValueError("Choose a file smaller than 16 MiB.")
    if ext in (".txt", ".md"):
        try:
            text = blob.decode("utf-8-sig")
        except UnicodeDecodeError as exc:
            raise ValueError("Save text files with UTF-8 encoding.") from exc
        if "\0" in text or not text.strip():
            raise ValueError("This file has no readable text.")
        yield 1, text
    elif ext == ".pdf":
        import pymupdf

        try:
            with pymupdf.open(stream=blob, filetype="pdf") as doc:
                if doc.needs_pass:
                    raise ValueError("Unlock this PDF before importing.")
                found = False
                for n, page in enumerate(doc, 1):
                    text = page.get_text(sort=True)
                    found |= bool(text.strip())
                    yield n, text
                if not found:
                    raise ValueError(
                        "This PDF has no extractable text. Scanned pages require OCR."
                    )
        except (RuntimeError, pymupdf.FileDataError) as exc:
            raise ValueError("The PDF could not be read.") from exc
    else:
        raise ValueError("Choose a PDF, TXT or Markdown file.")


def chunks(text):
    start = 0
    while start < len(text):
        end = min(start + 1800, len(text))
        if end < len(text):
            split = max(
                text.rfind("\n", start + 900, end), text.rfind(" ", start + 900, end)
            )
            if split > start:
                end = split
        part = text[start:end].strip()
        if part:
            yield part
        start = end


def ingest(db, name, blob, sid=None, cid=None):
    with db:
        did = db.execute(
            "INSERT INTO documents(name,format,pages,subject_id,concept_id) VALUES(?,?,0,?,?)",
            (Path(name).name, Path(name).suffix.lower(), sid, cid),
        ).lastrowid
        position = 0
        for page, text in extract(name, blob):
            for part in chunks(text):
                db.execute(
                    "INSERT INTO chunks(document_id,page,position,content) VALUES(?,?,?,?)",
                    (did, page, position, part),
                )
                position += 1
        db.execute("UPDATE documents SET pages=? WHERE id=?", (page, did))
    return did


def analyze(db, ai, chunk_id, *, write=None):
    chunk = one(db, "SELECT * FROM chunks WHERE id=?", chunk_id)
    if chunk["analysis"]:
        return json.loads(chunk["analysis"])
    result = ai.generate("document", {"quoted_excerpt": chunk["content"]})
    with (db if write is None else write):
        db.execute(
            "UPDATE chunks SET analysis=? WHERE id=?", (json.dumps(result), chunk_id)
        )
    return result
