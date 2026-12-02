import csv
import io
import itertools
import os
import shutil
import subprocess
from contextlib import contextmanager, closing
from pathlib import Path

import pymupdf
from fastapi import HTTPException
from fastapi.responses import StreamingResponse
from starlette.background import BackgroundTask

from . import disk, subject_files as fs


PREVIEW_BYTES = 512 * 1024


@contextmanager
def pdf(root, path):
    with fs.opened(root, path) as source:
        try:
            doc = pymupdf.open(f"/proc/self/fd/{source.fileno()}", filetype="pdf")
        except (RuntimeError, ValueError) as exc:
            raise ValueError("This PDF could not be opened.") from exc
        with doc:
            if doc.needs_pass:
                raise ValueError("Unlock this PDF in your PDF reader first.")
            yield doc


def _page(doc, number):
    if not 1 <= number <= doc.page_count:
        raise LookupError("This PDF page is unavailable.")
    return doc[number - 1]


def preview(root, file, page_number):
    kind, path = file["kind"], file["path"]
    if kind == "pdf":
        with pdf(root, path) as doc:
            page = _page(doc, page_number)
            return {"kind": kind, "pages": doc.page_count, "page": page_number,
                    "label": page.get_label() or str(page_number), "text": page.get_text(sort=True)[:12000],
                    "ocr": bool(shutil.which("tesseract"))}
    if kind in ("image", "other"):
        return {"kind": kind}
    with fs.opened(root, path) as source:
        raw = source.read(PREVIEW_BYTES + 1)
    text = raw[:PREVIEW_BYTES].decode("utf-8-sig", "replace")
    truncated = len(raw) > PREVIEW_BYTES
    if kind == "csv":
        try:
            table = [line[:48] for line in itertools.islice(csv.reader(io.StringIO(text)), 151)]
        except csv.Error:
            return {"kind": "text", "text": text[:100000], "truncated": True}
        return {"kind": kind, "table": table[:150], "truncated": truncated or len(table) > 150}
    return {"kind": kind, "text": text[:100000], "truncated": truncated or len(text) > 100000}


def render_page(root, path, number, region=None):
    with pdf(root, path) as doc:
        page = _page(doc, number)
        bound = page.rect
        clip = bound
        if region:
            x0, y0, x1, y1 = region
            clip = pymupdf.Rect(x0 * bound.width, y0 * bound.height, x1 * bound.width, y1 * bound.height)
        factor = min(3 if region else 2, 1600 / max(clip.width, clip.height))
        png = page.get_pixmap(matrix=pymupdf.Matrix(factor, factor), clip=clip, alpha=False).tobytes("png")
        text_page = page.derotation_matrix if region else None
        text = page.get_text(sort=True, clip=clip * text_page if text_page else None)[:12000]
        return png, text, page.get_label() or str(number)


def recognize(png):
    program = shutil.which("tesseract")
    if not program:
        raise ValueError("Local OCR is unavailable. Install Tesseract or attach the crop and type your note.")
    try:
        result = subprocess.run([program, "stdin", "stdout"], input=png, capture_output=True,
                                check=True, timeout=20, env={"PATH": os.defpath, "LANG": "C.UTF-8"})
    except (subprocess.SubprocessError, OSError) as exc:
        raise ValueError("Local OCR could not read this selection. You can still save the crop.") from exc
    return result.stdout.decode("utf-8", "replace")[:12000]


def file_response(root, path, range_header=None):
    with fs.opened(root, path) as checked:
        size = os.fstat(checked.fileno()).st_size
        start, stop, status = 0, size, 200
        if range_header:
            try:
                unit, bounds = range_header.split("=", 1)
                left, right = bounds.split("-", 1)
                if unit != "bytes" or "," in right or (not left and not right):
                    raise ValueError
                start = int(left) if left else max(0, size - int(right))
                stop = min(size, int(right) + 1) if left and right else size
                if not 0 <= start < stop:
                    raise ValueError
                status = 206
            except ValueError as exc:
                raise HTTPException(416, "Range unavailable.", headers={"Content-Range": f"bytes */{size}"}) from exc
        # The response owns a descriptor to the checked file, even if its path moves.
        content = os.fdopen(os.dup(checked.fileno()), "rb")

    def chunks():
        with closing(content):
            content.seek(start)
            remaining = stop - start
            while remaining:
                chunk = content.read(min(fs.BLOCK, remaining))
                if not chunk:
                    return
                remaining -= len(chunk)
                yield chunk

    ext = Path(path).suffix.lower()
    media = "application/pdf" if ext == ".pdf" else disk.IMAGES.get(ext, "application/octet-stream")
    headers = {"Accept-Ranges": "bytes", "Content-Length": str(stop - start),
               "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store"}
    if status == 206:
        headers["Content-Range"] = f"bytes {start}-{stop - 1}/{size}"
    if media == "application/octet-stream":
        from urllib.parse import quote

        headers["Content-Disposition"] = "attachment; filename*=UTF-8''" + quote(Path(path).name)
    return StreamingResponse(chunks(), status_code=status, media_type=media, headers=headers,
                             background=BackgroundTask(content.close))
