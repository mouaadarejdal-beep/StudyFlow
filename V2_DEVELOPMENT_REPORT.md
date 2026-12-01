# StudyFlow V2 development report

## Result

The React application and FastAPI backend are installed alongside V1 in this workspace. The launcher, requirements, frontend lockfile, editable role prompts, migration logic, tests and local verification scripts are present. The application uses the existing learning engine and stored evidence for both interfaces.

The original SQLite database held **one subject and five modules**, with no concept, assessment or document rows. V2 migrated that data into **data/studyflow-v2.db**. A post-migration comparison found every row of all sixteen legacy tables identical to the pre-upgrade snapshot. SQLite integrity and foreign-key checks passed. Tests with a separate, populated database additionally verified preservation of lessons, answers, assessment history, mistakes, review dates, documents and page references.

V1's database and source checkpoint are under **data/checkpoints/**. The checksum manifest passed verification. V1 continues to use its original database. Returning to V1 requires only its existing launcher. Later V2 edits do not synchronize back into V1.

## Validation performed

| Check | Observed outcome |
| --- | --- |
| Baseline V1 suite | Fourteen tests passed. The Streamlit smoke test exceeded its original three-second cold-start budget. |
| Final V1 suite | All 15 passed, including real PDF extraction and all eight Streamlit screens under AppTest. The UI test now permits 30 seconds for startup. |
| V2 backend tests | All 14 passed using temporary databases, FastAPI's ASGI application and explicit model fixtures where inference was needed. |
| Frontend logic | Four tests passed for tab identity, statistics and regression, algorithm traces and focus duration across calendar boundaries. |
| React screen rendering | Eight server-rendered view checks passed for notebooks, code, resources, paths, revision, exams, planning and visualization. |
| Production frontend | TypeScript checking and Vite bundling succeeded. KaTeX loads as a separate local chunk. |
| Browser and live model | Chrome startup and TCP socket creation were denied by the sandbox. The local Qwen probe reported offline. These checks remain pending on the host. |

The V2 tests cover optimistic note updates, recovery from stale revisions, cross-workspace denial, global user search, PDF bytes and page text, Markdown escaping, template notebooks, saved video transcripts, manually recorded code runs, Git index inspection, public reader address restrictions and HTML extraction with a fixture transport.

A complete in-process HTTP workflow created a learning path, expanded a module, generated and reused a lesson, created an exercise, evaluated a mistake, obtained a revision recommendation and approved a proposed study task. Tool tests checked denial, rejection of unknown arguments, scoped reads, declined drafts, idempotent approval and context limits. Queue tests exercised sequential execution, streamed partial text, terminal SSE framing, incomplete Ollama streams, cancellation, failure and interrupted-job recovery. Exam tests enforced the server deadline and verified that retrying correction preserved a single assessment.

The backend dependencies were prepared from existing local Python package caches in a separate Python 3.13 environment. Frontend packages came from the local npm cache. Public-page extraction was tested with a fixture response. External page access, live Qwen output, browser interaction, visual appearance and measured hardware performance were not validated here.

## Run the remaining checks

From the normal Fedora terminal:

```bash
cd ~/StudyFlow
./verify_v2.sh --offline
./verify_v2.sh
```

The first command launches temporary services and Chrome after running the test suites. It exercises note creation through the UI, autosave into SQLite, browser reload, navigation and Ctrl+K. The second also uses the real local model for path generation, module expansion, lesson creation, practice, grading and a streamed companion response. A failed dependency, inaccessible server, browser failure or model error exits with a failure status.

## Operational limits and future work

- V2 targets one learner, one backend process and one SQLite file. Archive is an organizational state. Browser storage is local to a browser profile. Data at rest uses ordinary SQLite and filesystem permissions.
- Structured educational outputs use a bounded retry. A valid JSON schema does not establish academic correctness. Numerical scoring compares a finite decimal with the saved proposed key. Written and code answers receive rubric-based AI estimates.
- Only completed section generations replace saved material. Generation cancellation waits for a packet boundary or timeout during a blocked Ollama read. Exam generation saves each valid exercise as it goes.
- New PDFs retain original bytes. Original PDFs imported under V1 must be reimported for embedded viewing. The reader can still display their migrated extracted pages. Text-only Qwen uses excerpts, transcripts or notes for multimedia resources.
- The optional Git view shows staged file names and status. It does not parse arbitrary repository commands or write changes. Automatic execution remains deferred pending isolation on Fedora.
- Public-page reading supports public HTTP(S) HTML and text with bounded reads and redirects. Login-only and JavaScript-rendered content may require manual notes or imported text.
- Revision intervals and priorities are deterministic heuristics. Goals use calendar-day and rolling seven-day focus totals. The graph draws up to 48 concepts at once and lists the remaining concepts below. CSV analysis previews up to 1,000 data rows.
- Generated notes and schedules enter the workspace through separate, approved drafts. Rich in-place AI editing, mixed-format exams within one attempt and multi-document exam synthesis remain future improvements.
