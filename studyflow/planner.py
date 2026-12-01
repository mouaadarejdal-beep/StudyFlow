import re
from datetime import date

from .db import rows
from .learning import CONTEXT


def inventory(db, today=None):
    today = (today or date.today()).isoformat()
    concepts = rows(db, CONTEXT + " ORDER BY m.subject_id,m.position,c.position,c.id")
    details = {
        r["id"]: r
        for r in rows(
            db,
            """SELECT c.id,z.score,z.evidence,v.due,l.updated_at AS studied,l.stage,
        (SELECT COUNT(*) FROM mistakes e JOIN assessments t ON t.id=e.assessment_id JOIN answers a ON a.id=t.answer_id
         JOIN questions q ON q.id=a.question_id WHERE q.concept_id=c.id) AS mistakes
        FROM concepts c LEFT JOIN mastery z ON c.id=z.concept_id LEFT JOIN reviews v ON c.id=v.concept_id
        LEFT JOIN sessions l ON c.id=l.concept_id""",
        )
    }
    for c in concepts:
        c.update(details[c["id"]])
        mastered = c["score"] is not None and c["score"] >= 80 and c["evidence"] >= 2
        c["proficient"] = mastered
        if (c["due"] and c["due"] <= today) or (
            c["score"] is not None and c["score"] < 60
        ):
            c["status"] = "Needs review"
        elif mastered:
            c["status"] = "Mastered"
        else:
            c["status"] = "Learning" if c["studied"] else "Not started"
        c["requires"] = []
    index = {c["id"]: c for c in concepts}
    for edge in rows(db, "SELECT * FROM prerequisites"):
        index[edge["concept_id"]]["requires"].append(index[edge["required_id"]]["id"])
    return concepts


def recommend(db, minutes=None, today=None, subject_id=None):
    today = today or date.today()
    concepts = inventory(db, today)
    index = {c["id"]: c for c in concepts}
    ranked = []
    for c in concepts:
        if subject_id is not None and c["subject_id"] != subject_id:
            continue
        if any(not index[i]["proficient"] for i in c["requires"]):
            continue
        budget = minutes or c["budget"]
        tokens = lambda s: set(re.findall(r"\w{4,}", s.lower()))
        overlap = len(tokens(c["goal"]) & tokens(c["objective"] + " " + c["title"]))
        due = c["due"] and c["due"] <= today.isoformat()
        if due:
            tier, why = 5, "Scheduled review is due"
        elif c["status"] == "Needs review":
            tier, why = 4, "Recent answers show a knowledge gap"
        elif c["status"] == "Learning":
            tier, why = 3, "Continue your unfinished concept"
        elif not c["proficient"]:
            tier, why = 2, "Prerequisites are satisfied"
        else:
            tier, why = 1, "Refresh a mastered concept ahead of review"
        rank = (
            tier,
            c["minutes"] <= budget,
            min(c["mistakes"], 3),
            -(c["score"] or 0),
            overlap,
        )
        ranked.append(
            (rank, dict(c, reason=why, planned_minutes=min(budget, c["minutes"])))
        )
    return max(ranked, key=lambda x: x[0])[1] if ranked else None
