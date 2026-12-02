from .db import one, rows

STAGES = ["Understand", "Explore", "Practice", "Evaluate", "Remember"]
CONTEXT = """SELECT c.*, m.title AS module, s.id AS subject_id, s.name AS subject,
 s.level,s.objective AS goal,s.minutes AS budget,s.depth
 FROM concepts c JOIN modules m ON m.id=c.module_id JOIN subjects s ON s.id=m.subject_id"""


def subject(db, name, level, objective, minutes, depth):
    if not name.strip() or not objective.strip() or minutes < 1:
        raise ValueError(
            "Enter a subject, a learning objective and a positive time budget."
        )
    with db:
        return db.execute(
            "INSERT INTO subjects(name,level,objective,minutes,depth) VALUES(?,?,?,?,?)",
            (name.strip(), level, objective.strip(), minutes, depth),
        ).lastrowid


def outline(db, ai, sid, *, write=None):
    if one(db, "SELECT id FROM modules WHERE subject_id=?", sid):
        return
    result = ai.generate("outline", one(db, "SELECT * FROM subjects WHERE id=?", sid))
    with (db if write is None else write):
        if write is None:
            db.execute("BEGIN IMMEDIATE")
        if not one(db, "SELECT id FROM modules WHERE subject_id=?", sid):
            db.executemany(
                "INSERT INTO modules(subject_id,title,position) VALUES(?,?,?)",
                [(sid, name, i) for i, name in enumerate(result["modules"])],
            )


def expand(db, ai, mid, *, write=None):
    module = one(db, "SELECT * FROM modules WHERE id=?", mid)
    if module["expanded"]:
        return
    sid = module["subject_id"]
    previous = rows(
        db,
        CONTEXT + " WHERE s.id=? AND m.position<=? ORDER BY m.position,c.position,c.id",
        sid,
        module["position"],
    )
    known = {r["title"]: r["id"] for r in previous[-16:]}

    def validate(value):
        seen = set(known)
        for item in value["concepts"]:
            if item["title"] in seen or set(item["prerequisites"]) - seen:
                raise ValueError(
                    "Use distinct titles and prerequisites from available or earlier titles."
                )
            seen.add(item["title"])

    result = ai.generate(
        "module",
        {
            "subject": one(db, "SELECT * FROM subjects WHERE id=?", sid),
            "module": module["title"],
            "available": list(known),
        },
        validate,
    )
    with (db if write is None else write):
        if not db.execute(
            "UPDATE modules SET expanded=1 WHERE id=? AND expanded=0", (mid,)
        ).rowcount:
            return
        for item in result["concepts"]:
            cid = insert_concept(
                db,
                mid,
                item["title"],
                item["objective"],
                item["minutes"],
                item["application"],
            )
            db.executemany(
                "INSERT INTO prerequisites VALUES(?,?)",
                [(cid, known[t]) for t in item["prerequisites"]],
            )
            known[item["title"]] = cid


def insert_concept(db, mid, title, objective, minutes, application):
    if not title.strip() or not objective.strip():
        raise ValueError("Enter a concept title and objective.")
    return db.execute(
        """INSERT INTO concepts(module_id,title,objective,minutes,application,position)
        SELECT ?,?,?,?,?,COALESCE(MAX(position),-1)+1 FROM concepts WHERE module_id=?""",
        (mid, title.strip(), objective.strip(), minutes, application, mid),
    ).lastrowid


def move(db, cid, delta):
    with db:
        db.execute("BEGIN IMMEDIATE")
        items = rows(
            db,
            "SELECT id,position FROM concepts WHERE module_id=(SELECT module_id FROM concepts WHERE id=?) ORDER BY position,id",
            cid,
        )
        i = next(i for i, x in enumerate(items) if x["id"] == cid)
        if 0 <= i + delta < len(items):
            a, b = items[i], items[i + delta]
            db.executemany(
                "UPDATE concepts SET position=? WHERE id=?",
                [(a["position"], b["id"]), (b["position"], a["id"])],
            )


def context(db, cid):
    data = one(db, CONTEXT + " WHERE c.id=?", cid)
    data["mastery"] = one(
        db, "SELECT score,evidence FROM mastery WHERE concept_id=?", cid
    )
    data["recent_difficulty"] = one(
        db,
        """SELECT substr(m.detail,1,350) AS feedback,substr(a.response,1,350) AS submitted,substr(q.prompt,1,350) AS question FROM mistakes m JOIN assessments s ON s.id=m.assessment_id
        JOIN answers a ON a.id=s.answer_id JOIN questions q ON q.id=a.question_id WHERE q.concept_id=? ORDER BY m.id DESC LIMIT 1""",
        cid,
    )
    return data


def visit(db, cid, stage):
    if stage not in STAGES:
        raise ValueError("Unknown session stage.")
    with db:
        db.execute(
            """INSERT INTO sessions(concept_id,stage) VALUES(?,?) ON CONFLICT(concept_id)
        DO UPDATE SET stage=excluded.stage,updated_at=CURRENT_TIMESTAMP""",
            (cid, stage),
        )


def material(db, ai, cid, stage, query="", *, write=None):
    cached = one(
        db,
        "SELECT content FROM materials WHERE concept_id=? AND kind=? AND query=?",
        cid,
        stage,
        query,
    )
    if cached:
        return cached["content"]
    data = context(db, cid)
    if query:
        data.update(
            question=query,
            excerpt=one(
                db,
                "SELECT substr(content,1,1600) AS text FROM materials WHERE concept_id=? AND kind=? AND query=''",
                cid,
                stage,
            ),
        )
    task = "followup" if query else stage.lower()
    content = ai.generate(task, data)["markdown"]
    with (db if write is None else write):
        db.execute(
            "INSERT OR IGNORE INTO materials(concept_id,kind,query,content) VALUES(?,?,?,?)",
            (cid, stage, query, content),
        )
    return one(
        db,
        "SELECT content FROM materials WHERE concept_id=? AND kind=? AND query=?",
        cid,
        stage,
        query,
    )["content"]


def set_prerequisites(db, cid, required):
    """Call inside the concept edit transaction. Reject foreign subjects and cycles."""
    allowed = {
        r["id"]
        for r in rows(
            db,
            CONTEXT
            + """
        WHERE s.id=(SELECT m2.subject_id FROM concepts c2 JOIN modules m2 ON c2.module_id=m2.id WHERE c2.id=?)""",
            cid,
        )
    }
    if cid in required or set(required) - allowed:
        raise ValueError("Prerequisites must be other concepts in this subject.")
    downstream = rows(
        db,
        """WITH RECURSIVE downstream(id) AS (
        SELECT concept_id FROM prerequisites WHERE required_id=? UNION
        SELECT p.concept_id FROM prerequisites p JOIN downstream d ON p.required_id=d.id
        ) SELECT id FROM downstream""",
        cid,
    )
    if set(required).intersection(r["id"] for r in downstream):
        raise ValueError("This prerequisite would create a circular dependency.")
    db.execute("DELETE FROM prerequisites WHERE concept_id=?", (cid,))
    db.executemany(
        "INSERT INTO prerequisites VALUES(?,?)", [(cid, i) for i in set(required)]
    )
