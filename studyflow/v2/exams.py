import json
import time

from studyflow import assessment
from studyflow.db import one, rows

from .models import RequestJob
from .store import scoped


def has_answer(answer):
    return bool(answer and answer.strip())


def deadline(exam):
    return exam["started"] + 60 * exam["minutes"] if exam["started"] and exam["minutes"] else None


def snapshot(db, wid, eid):
    exam = scoped(db, wid, "exam", eid)
    items = rows(db, """
        SELECT i.qid,i.answer,q.prompt,q.kind,q.options,s.score,s.method,s.feedback
        FROM exam_items i JOIN questions q ON q.id=i.qid
        LEFT JOIN assessments s ON s.id=i.assessment_id
        WHERE i.exam_id=? ORDER BY i.qid
    """, eid)
    answered = sum(has_answer(item["answer"]) for item in items)
    pending = sum(has_answer(item["answer"]) and item["score"] is None for item in items)
    ends = deadline(exam)
    closed = bool(exam["finished"] or (ends is not None and time.time() >= ends))
    correction = one(db, """
        SELECT id,state,error FROM jobs WHERE wid=? AND kind='grade'
        AND json_extract(params,'$.exam_id')=? ORDER BY id DESC LIMIT 1
    """, wid, eid)
    return dict(exam, items=items, deadline=ends, closed=closed, answered=answered,
                pending=pending, corrected=bool(exam["finished"] and not pending), correction=correction)


def start(db, wid, eid):
    scoped(db, wid, "exam", eid)
    db.execute("UPDATE exams SET started=COALESCE(started,?) WHERE id=?", (int(time.time()), eid))


def save_answer(db, wid, eid, qid, answer):
    db.execute("BEGIN IMMEDIATE")
    exam = scoped(db, wid, "exam", eid)
    ends = deadline(exam)
    if not exam["started"] or exam["finished"] or (ends is not None and time.time() >= ends):
        raise ValueError("Exam is closed for answers.")
    question = scoped(db, wid, "question", qid)
    if not has_answer(answer):
        answer = ""
    if answer and question["kind"] == "Mathematics" and assessment.number(answer) is None:
        raise ValueError("Enter a finite decimal.")
    if answer and question["kind"] == "Multiple choice" and answer not in json.loads(question["options"]):
        raise ValueError("Choose a listed option.")
    if not db.execute("UPDATE exam_items SET answer=? WHERE exam_id=? AND qid=?", (answer, eid, qid)).rowcount:
        raise LookupError("Unknown exam item.")


def submit(db, wid, eid, queue):
    db.execute("BEGIN IMMEDIATE")
    exam = scoped(db, wid, "exam", eid)
    if not exam["started"]:
        raise ValueError("Start the exam first.")
    db.execute("UPDATE exams SET finished=COALESCE(finished,?) WHERE id=?", (int(time.time()), eid))
    return queue.submit(db, wid, RequestJob(kind="grade", exam_id=eid))


def correct(db, ai, eid, write):
    items = [
        item for item in rows(db, """
            SELECT qid,answer FROM exam_items
            WHERE exam_id=? AND assessment_id IS NULL ORDER BY qid
        """, eid) if has_answer(item["answer"])
    ]
    for index, item in enumerate(items, start=1):
        write.check()
        qid = item["qid"]

        def attach(aid):
            db.execute("UPDATE exam_items SET assessment_id=? WHERE exam_id=? AND qid=?", (aid, eid, qid))

        assessment.evaluate(db, ai, qid, item["answer"], record=attach, write=write)
        if index < len(items):
            write.checkpoint({"graded": index, "remaining": len(items) - index})
    return "Correction complete. Unanswered items count as zero."
