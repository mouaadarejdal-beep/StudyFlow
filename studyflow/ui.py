import html
import json
from datetime import date

import streamlit as st

from . import assessment, documents, learning, planner
from .db import export, one, rows

PAGES = [
    "Dashboard",
    "My Subjects",
    "Learning Workspace",
    "Course Library",
    "Knowledge Map",
    "Assessments",
    "Study Planner",
    "AI Settings",
]
ICONS = [
    "space_dashboard",
    "shelves",
    "menu_book",
    "folder_open",
    "account_tree",
    "fact_check",
    "event_note",
    "tune",
]

STYLE = """
<style>
.block-container {max-width:1160px;padding-top:3.2rem;padding-bottom:4rem}
[data-testid="stSidebar"] {border-right:1px solid #283044}
[data-testid="stSidebar"] button {justify-content:flex-start}
h1,h2,h3 {letter-spacing:-.035em}
.sf-brand {display:flex;align-items:center;gap:.65rem;font-size:1.55rem;font-weight:700;margin:0 0 2rem}
.sf-mark {display:grid;place-items:center;background:#7750d7;color:white;border-radius:10px;width:36px;height:36px}
.sf-feature {background:linear-gradient(115deg,#231d39,#171b2c 80%);border:1px solid #41345e;border-left:4px solid #a480ff;border-radius:13px;padding:23px 25px;margin:10px 0 14px}
.sf-feature small {color:#c5adff;font-size:.77rem;font-weight:650}
.sf-feature h2 {margin:8px 0;padding:0;font-size:1.65rem}
.sf-feature p {margin:.45rem 0 0;color:#c5ccda}
[data-testid="stMetric"] {border:1px solid #293145;border-radius:12px;background:#141a29;padding:14px 18px}
[data-testid="stCaptionContainer"] {color:#a0aec0}
</style>"""


def nav(page, cid=None):
    st.session_state.page = page
    if cid:
        st.session_state.target = cid
    st.rerun()


def sidebar(status):
    st.markdown(STYLE, unsafe_allow_html=True)
    with st.sidebar:
        st.markdown(
            '<div class="sf-brand"><span class="sf-mark">S</span>StudyFlow</div>',
            unsafe_allow_html=True,
        )
        for page, icon in zip(PAGES, ICONS):
            if st.button(
                page,
                icon=f":material/{icon}:",
                type="primary" if current() == page else "tertiary",
                use_container_width=True,
            ):
                nav(page)
        st.divider()
        st.caption(f"Local AI · {status}  \nQwen3 · 4B")


def current():
    return st.session_state.get("page", PAGES[0])


def pick(label, items, key, field="title", default=None):
    by_id = {r["id"]: r for r in items}
    ids = list(by_id)
    if not ids:
        return None
    idx = ids.index(default) if default in ids else 0
    chosen = st.selectbox(
        label, ids, index=idx, format_func=lambda i: by_id[i][field], key=key
    )
    return by_id[chosen]


def generate(fn, *args):
    with st.spinner("Generating locally with Qwen…"):
        return fn(*args)


def feature(kicker, title, detail):
    st.markdown(
        '<section class="sf-feature"><small>'
        + html.escape(kicker)
        + "</small><h2>"
        + html.escape(title)
        + "</h2><p>"
        + html.escape(detail)
        + "</p></section>",
        unsafe_allow_html=True,
    )


def next_card(rec):
    if rec:
        feature(
            "Recommended session",
            rec["title"],
            f"{rec['subject']} · {rec['planned_minutes']} min · {rec['reason']}",
        )
        if st.button("Open learning session", type="primary"):
            nav("Learning Workspace", rec["id"])
    else:
        feature(
            "Your next session",
            "Build your first learning path",
            "Choose a subject and tell StudyFlow what you want to learn.",
        )
        if st.button("Go to My Subjects", type="primary"):
            nav("My Subjects")


def dashboard(db, ai):
    cs = planner.inventory(db)
    sub = rows(db, "SELECT id,name FROM subjects ORDER BY id DESC")
    mastered = sum(c["status"] == "Mastered" for c in cs)
    studied = sorted(
        [c for c in cs if c["studied"]], key=lambda c: c["studied"], reverse=True
    )
    due = sorted([c for c in cs if c["due"]], key=lambda c: c["due"])
    weak = sorted([c for c in cs if c["score"] is not None], key=lambda c: c["score"])
    st.caption(date.today().strftime("%A, %B %d, %Y"))
    a, b, c = st.columns(3)
    a.metric("Active subjects", len(sub))
    b.metric("Concepts mastered", f"{mastered} / {len(cs)}")
    c.metric("Reviews due", sum(x["due"] <= date.today().isoformat() for x in due))
    next_card(planner.recommend(db))
    left, right = st.columns(2)
    with left:
        st.subheader("Active subjects")
        for s in sub:
            subset = [c for c in cs if c["subject_id"] == s["id"]]
            n = sum(c["status"] == "Mastered" for c in subset)
            st.write(s["name"])
            st.progress(
                n / max(len(subset), 1), text=f"{n} of {len(subset)} concepts mastered"
            )
        if not sub:
            st.caption("Your subjects will appear here.")
        st.subheader("Recently studied")
        for x in studied[:5]:
            st.write(x["title"], "·", x["studied"][:10])
        if not studied:
            st.caption("Open a concept to start a session.")
    with right:
        st.subheader("Upcoming reviews")
        for x in due[:5]:
            st.write(x["due"], "·", x["title"])
        if not due:
            st.caption("Completing an assessment schedules a review.")
        st.subheader("Weakest concepts")
        for x in weak[:5]:
            st.write(f"{x['score']}% · {x['title']}")
        if not weak:
            st.caption("Assessment evidence will identify areas to revisit.")
    st.subheader("Recent activity")
    events = rows(
        db,
        """SELECT created_at AS time,'Created subject' AS activity,name AS item FROM subjects UNION ALL
      SELECT m.created_at,'Saved '||m.kind,c.title FROM materials m JOIN concepts c ON c.id=m.concept_id UNION ALL
      SELECT a.created_at,'Answered exercise',c.title FROM answers a JOIN questions q ON q.id=a.question_id JOIN concepts c ON c.id=q.concept_id
      UNION ALL SELECT created_at,'Imported document',name FROM documents ORDER BY time DESC LIMIT 8""",
    )
    if events:
        st.table(events)
    else:
        st.caption("Activity appears as you build your workspace.")


def subjects(db, ai):
    items = rows(db, "SELECT * FROM subjects ORDER BY id DESC")
    with st.expander("Create a subject", expanded=not items), st.form("newsubject"):
        name = st.text_input(
            "Subject name", placeholder="Python programming", max_chars=100
        )
        goal = st.text_area(
            "Learning objective",
            placeholder="What would you like to build or understand?",
            max_chars=500,
        )
        a, b, c = st.columns(3)
        level = a.selectbox("Current level", ["Beginner", "Intermediate", "Advanced"])
        minutes = b.number_input("Minutes per session", 5, 180, 25)
        depth = c.selectbox("Learning depth", ["Core concepts", "Survey", "In depth"])
        if st.form_submit_button("Create subject", type="primary"):
            learning.subject(db, name, level, goal, minutes, depth)
            st.rerun()
    s = pick("Subject", items, "subject", "name")
    if not s:
        return
    sid = s["id"]
    st.subheader(s["name"])
    st.write(s["objective"])
    st.caption(f"{s['level']} · {s['depth']} · {s['minutes']} min per session")
    mods = rows(db, "SELECT * FROM modules WHERE subject_id=? ORDER BY position", sid)
    if not mods and st.button("Generate learning path", type="primary"):
        generate(learning.outline, db, ai, sid)
        st.rerun()
    with (
        st.expander("Add a module manually"),
        st.form(f"addmodule{sid}", clear_on_submit=True),
    ):
        module_title = st.text_input("Module title", max_chars=100)
        if st.form_submit_button("Add module"):
            if not module_title.strip():
                raise ValueError("Enter a module title.")
            with db:
                db.execute(
                    """INSERT INTO modules(subject_id,title,position)
                    SELECT ?,?,COALESCE(MAX(position),-1)+1 FROM modules WHERE subject_id=?""",
                    (sid, module_title.strip(), sid),
                )
            st.rerun()
    for mod in mods:
        mid = mod["id"]
        with st.expander(mod["title"], expanded=len(mods) == 1):
            concepts = rows(
                db, "SELECT * FROM concepts WHERE module_id=? ORDER BY position,id", mid
            )
            if not mod["expanded"] and st.button(
                "Generate module concepts", key=f"expand{mid}"
            ):
                generate(learning.expand, db, ai, mid)
                st.rerun()
            for c in concepts:
                st.write(f"**{c['title']}** · {c['minutes']} min")
                st.caption(c["objective"])
            options = [{"id": 0, "title": "Add a concept"}, *concepts]
            edit = pick("Manage concepts", options, f"edit{mid}")
            cid = edit["id"]
            key = f"{mid}_{cid}"
            with st.form("editform" + key):
                title = st.text_input(
                    "Concept title", edit["title"] if cid else "", max_chars=100
                )
                obj = st.text_input(
                    "Objective", edit.get("objective", ""), max_chars=300
                )
                mins = st.number_input(
                    "Estimated minutes", 1, 180, edit.get("minutes", 15)
                )
                application = st.text_input(
                    "Practical application", edit.get("application", ""), max_chars=300
                )
                candidates = {
                    r["id"]: r["title"]
                    for r in rows(
                        db, learning.CONTEXT + " WHERE s.id=? AND c.id!=?", sid, cid
                    )
                }
                linked = [
                    r["required_id"]
                    for r in rows(
                        db,
                        "SELECT required_id FROM prerequisites WHERE concept_id=?",
                        cid,
                    )
                ]
                required = st.multiselect(
                    "Prerequisites",
                    list(candidates),
                    default=linked,
                    format_func=candidates.get,
                )
                if st.form_submit_button("Save concept"):
                    with db:
                        if not title.strip() or not obj.strip():
                            raise ValueError("Enter a title and learning objective.")
                        if cid:
                            db.execute(
                                "UPDATE concepts SET title=?,objective=?,minutes=?,application=? WHERE id=?",
                                (title.strip(), obj.strip(), mins, application, cid),
                            )
                        else:
                            cid = learning.insert_concept(
                                db, mid, title, obj, mins, application
                            )
                        learning.set_prerequisites(db, cid, required)
                    st.rerun()
            if cid:
                a, b, c = st.columns(3)
                if a.button("Study", key="study" + key):
                    nav("Learning Workspace", cid)
                for col, label, delta in [(b, "Move up", -1), (c, "Move down", 1)]:
                    if col.button(label, key=label + key):
                        learning.move(db, cid, delta)
                        st.rerun()
                ok = st.checkbox(
                    "Delete this concept and its learning history", key="confirm" + key
                )
                if st.button("Delete concept", key="delete" + key, disabled=not ok):
                    with db:
                        db.execute("DELETE FROM concepts WHERE id=?", (cid,))
                    st.rerun()


def concept_picker(db, key):
    cs = rows(db, learning.CONTEXT + " ORDER BY s.name,m.position,c.position,c.id")
    for c in cs:
        c["label"] = f"{c['subject']} / {c['module']} / {c['title']}"
    if not cs:
        st.info("Generate a module in My Subjects to start studying.")
        return None
    if key == "workspace" and "target" in st.session_state:
        st.session_state[key] = st.session_state.pop("target")
    recent = one(
        db,
        "SELECT concept_id FROM sessions ORDER BY updated_at DESC,rowid DESC LIMIT 1",
    )
    return pick("Concept", cs, key, "label", recent["concept_id"] if recent else None)


def exercise(db, ai, cid, stage):
    qs = rows(
        db,
        "SELECT * FROM questions WHERE concept_id=? AND stage=? ORDER BY id DESC",
        cid,
        stage,
    )
    kind = st.selectbox("Exercise type", assessment.KINDS, key=f"kind{cid}{stage}")
    if st.button("Generate another exercise" if qs else "Generate exercise"):
        st.session_state[f"q{cid}{stage}"] = generate(
            assessment.question, db, ai, cid, kind, stage
        )
        st.rerun()
    q = pick("Saved exercise", qs, f"q{cid}{stage}", "prompt")
    if not q:
        st.caption("Generated exercises are saved here for practice and review.")
        return
    st.markdown(q["prompt"])
    if q["chunk_id"]:
        source = one(
            db,
            "SELECT d.name,c.page FROM chunks c JOIN documents d ON d.id=c.document_id WHERE c.id=?",
            q["chunk_id"],
        )
        st.caption(f"Source · {source['name']} · page {source['page']}")
    with st.form(f"answer{q['id']}"):
        if q["kind"] == "Multiple choice":
            answer = st.radio("Your answer", json.loads(q["options"]), index=None)
        else:
            answer = st.text_area("Your answer", max_chars=2000)
        if st.form_submit_button("Evaluate answer", type="primary"):
            with st.spinner("Evaluating answer…"):
                assessment.evaluate(db, ai, q["id"], answer or "")
            st.rerun()
    for a in rows(
        db,
        """SELECT a.response,s.* FROM assessments s JOIN answers a ON a.id=s.answer_id
                        WHERE a.question_id=? ORDER BY s.id DESC""",
        q["id"],
    ):
        with st.container(border=True):
            st.write(f"{a['method']} · {a['score']}% · {a['created_at']}")
            st.text(a["response"])
            st.write(a["feedback"])
            st.caption("Proposed answer · " + q["expected"])


def workspace(db, ai):
    c = concept_picker(db, "workspace")
    if not c:
        return
    cid = c["id"]
    feature(c["module"], c["title"], c["objective"])
    if c["application"]:
        st.caption("Practical application · " + c["application"])
    saved = one(db, "SELECT stage FROM sessions WHERE concept_id=?", cid)
    stage = st.radio(
        "Session stage",
        learning.STAGES,
        index=learning.STAGES.index(saved["stage"]) if saved else 0,
        horizontal=True,
        key=f"stage{cid}",
    )
    if (
        not saved
        or saved["stage"] != stage
        or st.session_state.get("open_concept") != cid
    ):
        st.session_state.open_concept = cid
        learning.visit(db, cid, stage)
    if stage in ("Practice", "Evaluate"):
        exercise(db, ai, cid, stage)
    else:
        lesson = one(
            db,
            "SELECT content FROM materials WHERE concept_id=? AND kind=? AND query=''",
            cid,
            stage,
        )
        if lesson:
            st.markdown(lesson["content"])
        elif st.button(f"Generate {stage.lower()} material", type="primary"):
            generate(learning.material, db, ai, cid, stage)
            st.rerun()
        else:
            st.caption("Generate this part of the lesson when you are ready.")
    with st.expander("Ask about this concept"):
        for m in rows(
            db,
            "SELECT query,content FROM materials WHERE concept_id=? AND kind=? AND query!='' ORDER BY id",
            cid,
            stage,
        ):
            st.write(m["query"])
            st.markdown(m["content"])
        with st.form(f"ask{cid}{stage}", clear_on_submit=True):
            query = st.text_input("Follow-up question", max_chars=450)
            if st.form_submit_button("Ask Qwen") and query.strip():
                generate(learning.material, db, ai, cid, stage, query.strip())
                st.rerun()


def assessments(db, ai):
    c = concept_picker(db, "assessconcept")
    if c:
        exercise(db, ai, c["id"], "Evaluate")


def library(db, ai):
    subs = rows(db, "SELECT * FROM subjects ORDER BY name")
    with st.expander(
        "Import course material",
        expanded=not one(db, "SELECT id FROM documents LIMIT 1"),
    ):
        upload = st.file_uploader(
            "PDF, UTF-8 text or Markdown", type=["pdf", "txt", "md"]
        )
        s = pick(
            "Link to subject",
            [{"id": 0, "name": "Unlinked"}, *subs],
            "importsubject",
            "name",
        )
        cs = rows(db, learning.CONTEXT + " WHERE s.id=?", s["id"])
        c = pick(
            "Link to concept", [{"id": 0, "title": "Unlinked"}, *cs], "importconcept"
        )
        if st.button("Import document", type="primary", disabled=upload is None):
            documents.ingest(
                db, upload.name, upload.getvalue(), s["id"] or None, c["id"] or None
            )
            st.rerun()
    doc = pick(
        "Saved document",
        rows(db, "SELECT * FROM documents ORDER BY id DESC"),
        "libdoc",
        "name",
    )
    if not doc:
        st.caption("Imported text and page references stay in your local library.")
        return
    parts = rows(
        db,
        "SELECT id,page,position FROM chunks WHERE document_id=? ORDER BY position",
        doc["id"],
    )
    for p in parts:
        p["label"] = f"Page {p['page']} · excerpt {p['position'] + 1}"
    st.caption(
        f"{doc['format'][1:].upper()} · {doc['pages']} page(s) · {len(parts)} excerpts · imported {doc['created_at']}"
    )
    part = pick("Source excerpt", parts, "libpart", "label")
    chunk = one(db, "SELECT * FROM chunks WHERE id=?", part["id"])
    st.text(chunk["content"])
    if chunk["analysis"]:
        result = json.loads(chunk["analysis"])
        st.subheader("Excerpt summary")
        st.write(result["summary"])
        st.caption("Concepts · " + ", ".join(result["concepts"]))
    elif st.button("Summarize and identify concepts"):
        generate(documents.analyze, db, ai, chunk["id"])
        st.rerun()
    targets = rows(
        db,
        learning.CONTEXT + (" WHERE s.id=?" if doc["subject_id"] else ""),
        *([doc["subject_id"]] if doc["subject_id"] else []),
    )
    for t in targets:
        t["label"] = t["subject"] + " / " + t["title"]
    target = pick(
        "Practice this excerpt in",
        targets,
        f"libtarget{doc['id']}",
        "label",
        doc["concept_id"],
    )
    if target and st.button("Generate course question"):
        generate(
            assessment.question,
            db,
            ai,
            target["id"],
            "Multiple choice",
            "Practice",
            chunk["id"],
        )
        learning.visit(db, target["id"], "Practice")
        st.session_state[f"stage{target['id']}"] = "Practice"
        nav("Learning Workspace", target["id"])


def knowledge(db, ai):
    cs = planner.inventory(db)
    if not cs:
        st.info("Your path will appear here once a module has concepts.")
        return
    names = {c["id"]: c["title"] for c in cs}
    for s in rows(db, "SELECT * FROM subjects ORDER BY name"):
        st.subheader(s["name"])
        for c in [r for r in cs if r["subject_id"] == s["id"]]:
            with st.expander(f"{c['module']} / {c['title']} · {c['status']}"):
                st.write(
                    "Prerequisites · "
                    + (", ".join(names[i] for i in c["requires"]) or "None")
                )
                if c["score"] is not None:
                    st.progress(
                        c["score"] / 100,
                        text=f"{c['score']}% mastery · {c['evidence']} distinct recent exercises",
                    )
                st.caption(
                    f"Last studied · {c['studied'] or '—'}　 Next review · {c['due'] or '—'}　 Recorded mistakes · {c['mistakes']}"
                )
                history = rows(
                    db,
                    """SELECT q.prompt,a.response,s.method,s.score,s.feedback,s.created_at FROM assessments s
                    JOIN answers a ON s.answer_id=a.id JOIN questions q ON a.question_id=q.id WHERE q.concept_id=? ORDER BY s.id DESC""",
                    c["id"],
                )
                if history:
                    st.dataframe(history, hide_index=True)
                if st.button("Study concept", key=f"map{c['id']}"):
                    nav("Learning Workspace", c["id"])


def study_plan(db, ai):
    custom = st.toggle("Adjust time for this session")
    minutes = st.slider("Available minutes", 5, 180, 25, 5) if custom else None
    rec = planner.recommend(db, minutes)
    next_card(rec)
    if rec:
        st.write("Learning objective · " + rec["goal"])
        key = json.dumps(rec, sort_keys=True)
        cached = one(db, "SELECT value FROM settings WHERE key='last_plan'")
        entry = json.loads(cached["value"]) if cached else {}
        if entry.get("key") == key:
            st.markdown(entry["markdown"])
        elif st.button("Personalize this session with Qwen"):
            msg = generate(
                ai.generate,
                "recommendation",
                dict(
                    rec, difficulty=learning.context(db, rec["id"])["recent_difficulty"]
                ),
            )
            with db:
                db.execute(
                    "INSERT OR REPLACE INTO settings VALUES('last_plan',?)",
                    (json.dumps(dict(key=key, **msg)),),
                )
            st.rerun()
    st.subheader("Review schedule")
    schedule = rows(
        db,
        "SELECT c.title AS Concept,v.due AS Due,v.streak AS Streak FROM reviews v JOIN concepts c ON c.id=v.concept_id ORDER BY due",
    )
    if schedule:
        st.table(schedule)
    else:
        st.caption("Your first evaluated exercise starts the review schedule.")


def settings(db, ai):
    st.write("Qwen3:4b · Ollama · 127.0.0.1:11434")
    config = ai.settings()
    with st.form("settings"):
        data = {
            "temperature": st.slider(
                "Temperature", 0.0, 1.0, float(config["temperature"]), 0.05
            ),
            "num_ctx": st.select_slider(
                "Context length", options=[2048, 4096, 8192], value=config["num_ctx"]
            ),
            "num_predict": st.slider(
                "Maximum generated tokens", 128, 2048, config["num_predict"], 64
            ),
            "timeout": st.number_input(
                "Request timeout in seconds", 10, 1200, config["timeout"]
            ),
            "think": st.checkbox("Enable thinking", config["think"]),
        }
        if st.form_submit_button("Save inference settings"):
            with db:
                db.execute(
                    "INSERT OR REPLACE INTO settings VALUES('inference',?)",
                    (json.dumps(data),),
                )
            st.success("Saved for the next generation.")
    st.subheader("Learning data")
    st.download_button(
        "Export workspace as JSON",
        export(db),
        "studyflow-export.json",
        "application/json",
    )
    st.subheader("Generation history")
    logs = rows(
        db,
        "SELECT created_at,task,model,success,detail FROM generations ORDER BY id DESC LIMIT 25",
    )
    if logs:
        st.dataframe(logs, hide_index=True)
    else:
        st.caption("Local generation attempts appear here.")


VIEWS = dict(
    zip(
        PAGES,
        [
            dashboard,
            subjects,
            workspace,
            library,
            knowledge,
            assessments,
            study_plan,
            settings,
        ],
    )
)
