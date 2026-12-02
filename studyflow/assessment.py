import json
from datetime import date, timedelta
from decimal import Decimal, InvalidOperation

from .db import one, rows
from .learning import context

KINDS = ["Multiple choice", "Short answer", "Conceptual", "Mathematics", "Programming"]


def number(text):
    try:
        value = Decimal(text.strip())
    except InvalidOperation:
        return None
    return value if value.is_finite() else None


def generate_question(db, ai, cid, kind, stage, chunk_id, difficulty):
    if kind not in KINDS:
        raise ValueError("Unknown exercise type.")
    data = dict(context(db, cid), kind=kind, stage=stage)
    if difficulty:
        data["difficulty"] = difficulty
    if chunk_id:
        data["source"] = one(db, "SELECT content FROM chunks WHERE id=?", chunk_id)[
            "content"
        ]

    def validate(q):
        if kind == "Multiple choice":
            if len(q["options"]) < 3 or q["expected"] not in q["options"]:
                raise ValueError("The key must match one of at least three choices.")
        elif q["options"]:
            raise ValueError("Only multiple-choice questions have options.")
        if kind == "Mathematics" and number(q["expected"]) is None:
            raise ValueError("Expected answer must be a single finite decimal.")

    return ai.generate("question", data, validate)


def insert_question(db, cid, kind, stage, chunk_id, question):
    return db.execute(
        """INSERT INTO questions(concept_id,chunk_id,stage,kind,prompt,options,expected,rationale)
        VALUES(?,?,?,?,?,?,?,?)""",
        (
            cid,
            chunk_id,
            stage,
            kind,
            question["prompt"],
            json.dumps(question["options"]),
            question["expected"],
            question["rationale"],
        ),
    ).lastrowid


def question(db, ai, cid, kind, stage="Evaluate", chunk_id=None, difficulty=None, *, write=None):
    generated = generate_question(db, ai, cid, kind, stage, chunk_id, difficulty)
    with (db if write is None else write):
        return insert_question(db, cid, kind, stage, chunk_id, generated)


def review(score, last_streak, today):
    streak = min(5, last_streak + 1) if score >= 75 else 0
    return streak, (today + timedelta(days=[1, 2, 4, 7, 14, 30][streak])).isoformat()


def evaluate(db, ai, qid, response, today=None, record=None, *, write=None):
    q = one(db, "SELECT * FROM questions WHERE id=?", qid)
    if not response.strip():
        raise ValueError("Enter an answer before submitting.")
    method, feedback = "Objective", q["rationale"]
    if q["kind"] == "Multiple choice":
        if response not in json.loads(q["options"]):
            raise ValueError("Select an available option.")
        score = 100 * (response == q["expected"])
    elif q["kind"] == "Mathematics":
        value = number(response)
        if value is None:
            raise ValueError("Enter a finite decimal number.")
        score = 100 * (value == number(q["expected"]))
    else:
        result = ai.generate(
            "feedback",
            {
                "question": q["prompt"],
                "proposed_answer": q["expected"],
                "answer": response,
            },
        )
        score = (result["accuracy"] + result["reasoning"]) * 25
        method = "AI-estimated"
        feedback = f"Accuracy {result['accuracy']}/2 · Reasoning {result['reasoning']}/2. {result['feedback']}"
    cid = q["concept_id"]
    with (db if write is None else write):
        aid = db.execute(
            "INSERT INTO answers(question_id,response) VALUES(?,?)", (qid, response)
        ).lastrowid
        assessment = db.execute(
            "INSERT INTO assessments(answer_id,score,method,feedback) VALUES(?,?,?,?)",
            (aid, score, method, feedback),
        ).lastrowid
        if score < 100:
            db.execute(
                "INSERT INTO mistakes(assessment_id,detail) VALUES(?,?)",
                (assessment, feedback),
            )
        # Each distinct question supplies one observation. Retrying replaces its prior observation.
        evidence = rows(
            db,
            """SELECT s.score FROM assessments s JOIN answers a ON s.answer_id=a.id
            JOIN questions q ON q.id=a.question_id WHERE q.concept_id=? AND a.id=(
            SELECT MAX(a2.id) FROM answers a2 WHERE a2.question_id=q.id) ORDER BY a.id DESC LIMIT 5""",
            cid,
        )
        mastery = round(sum(r["score"] for r in evidence) / len(evidence))
        db.execute(
            "INSERT OR REPLACE INTO mastery(concept_id,score,evidence) VALUES(?,?,?)",
            (cid, mastery, len(evidence)),
        )
        day = today or date.today()
        old = one(db, "SELECT streak,reviewed_on FROM reviews WHERE concept_id=?", cid)
        previous = old["streak"] if old else 0
        if old and old["reviewed_on"] == day.isoformat():
            previous = max(0, previous - 1)
        streak, due = review(score, previous, day)
        db.execute(
            "INSERT OR REPLACE INTO reviews VALUES(?,?,?,?)",
            (cid, streak, due, day.isoformat()),
        )
        db.execute(
            """INSERT INTO sessions(concept_id,stage) VALUES(?,?) ON CONFLICT(concept_id)
            DO UPDATE SET stage=excluded.stage,updated_at=CURRENT_TIMESTAMP""",
            (cid, q["stage"]),
        )
        if record:
            record(assessment)
    return one(db, "SELECT * FROM assessments WHERE id=?", assessment)
