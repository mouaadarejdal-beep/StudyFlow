# StudyFlow

StudyFlow is a local computer science study workspace. V2 adds a React and TypeScript desktop interface and a FastAPI backend to the existing learning, assessment and document services. Notes, tasks, resources, saved lessons, objective grading, review scheduling, visualization and focus timers work offline. Generation uses your installed Qwen3:4b model through Ollama.

## Launch StudyFlow Studio V4 on Fedora

Stop the existing StudyFlow launcher. From the repository, run:

```bash
./launch_v4.sh
```

Open **http://127.0.0.1:5173** with the same browser profile and URL you used for V3. V4 uses the [existing Python and frontend dependencies](#launch-v2). It copies the selected V3 database into `data/studyflow-v4.db`. Use `STUDYFLOW_V3_DB` for another source and `STUDYFLOW_V4_DB` for another destination.

Open or create a subject, then use **Subject files** to attach an existing Fedora directory or create one. Imported V3 files with available originals are copied into **StudyFlow Notes** and **StudyFlow Resources** without overwriting existing files. **Retry migration** resumes a pending copy. Legacy PDFs without originals remain readable as extracts in **Library**.

Open a PDF, move to a page, drag a region, and create a linked note. Paste a PNG, JPEG, or WebP into the note and preview it. CSV previews read a bounded prefix. Refresh files after external changes, or return focus to Studio. Use **Relink file** when Studio needs help locating a moved file. Home reopens each subject's own editors, PDF page and region, and selected study task. Local OCR is available when Fedora has Tesseract installed.

For rollback, stop V4 and run `./launch_v3.sh` with the original V3 database and browser URL. For a V4 backup, stop Studio and copy the V4 database, its SQLite sidecar files if present, and every attached subject folder together. After a restore, use **Relink subject folder** if Studio reports that the directory changed. Browser recovery drafts stay in the browser profile.

To verify with disposable databases and folders, run `CHROME_BIN=/usr/bin/google-chrome node scripts/verify_v4.mjs`.

## Launch StudyFlow Studio V3

Stop the V2 launcher, then use the same browser profile and URL you used for V2:

```bash
./launch_v3.sh
```

Open **http://127.0.0.1:5173**. V3 uses the same dependencies as V2 and creates **data/studyflow-v3.db** from a consistent copy of **data/studyflow-v2.db**. Set `STUDYFLOW_V2_DB` to choose another source or `STUDYFLOW_V3_DB` to choose another destination. The initial upgrade preserves saved study history and imported files. Use **Recoverable drafts** in the note editor to review a copied V2 draft. V3 keeps its drafts under a separate browser storage key.

To roll back, stop V3 and run `./launch_v2.sh` with the original V2 database and browser URL. Work created after switching stays in V3. The [original V2 source](https://github.com/mouaadarejdal-beep/StudyFlow/tree/42b1ef309c2ad07e7c007f09ae9a81024a125dda) is available if you need to roll back the application code as well.

Generation cancellation respects saved study records. Exam correction resumes from completed items, and the note editor can keep both versions when a draft conflicts with a saved revision. Saved lessons, notes and objective grading remain available while Ollama is offline. See the [V3 decision log](docs/v3-decisions.md).

Run `node scripts/verify_v3.mjs` to exercise the V2-to-V3 upgrade, note recovery, study workflow, and rollback in Chrome using temporary workspaces and a temporary browser profile.

## Launch V2

On this Fedora machine the project-local Python environment, frontend packages and production bundle have been prepared. From a normal terminal run:

```bash
cd ~/StudyFlow
./launch_v2.sh
```

Open **http://127.0.0.1:5173**. FastAPI listens at **127.0.0.1:8765**. The Vite frontend proxies API and event-stream requests. Ctrl+C stops both servers. The launcher uses a single inference worker. Run one V2 launcher per database.

For a fresh checkout, use Python 3.13, Node 22.12+ and npm. Install packages in the project first:

```bash
cd ~/StudyFlow
test -x .venv-v2/bin/python || uv venv --python 3.13 .venv-v2
uv pip install --python .venv-v2/bin/python -r requirements-v2.txt
(cd frontend && npm ci && npm run build)
./launch_v2.sh
```

Package installation needs a package index or local cache. Runtime uses local assets, SQLite and Ollama. Check `ollama list` for `qwen3:4b`. If your Ollama service is stopped, run `ollama serve` in another terminal.

## Your existing workspace

The migrated database is **data/studyflow-v2.db**. It contains your V1 subject and five modules. The V1 database remains at **data/studyflow.db**. The two versions have independent histories after the migration. Changes made subsequently in either version stay in that version.

On first startup with a new destination, V2 snapshots V1 with SQLite's online backup API, checks integrity, adds the V2 tables to a temporary copy, then publishes the complete database. Set `STUDYFLOW_DB` to select a different V1 source and `STUDYFLOW_V2_DB` to select a different V2 destination. With no V1 source, the app opens an empty workspace collection.

The pre-upgrade source archive, original database snapshot and checksum manifest are in `data/checkpoints/`. To inspect a recovery copy without touching current work:

```bash
cd ~/StudyFlow
sha256sum -c data/checkpoints/SHA256SUMS
restore_dir=$(mktemp -d)
tar -xzf data/checkpoints/v1-source.tar.gz -C "$restore_dir"
mkdir -p "$restore_dir/data"
cp data/checkpoints/v1-before-upgrade.db "$restore_dir/data/studyflow.db"
```

Stop V2 before making a filesystem backup of its database and SQLite sidecar files. Uploaded originals for new PDFs and images are included in the database. Legacy V1 PDFs have extracted pages only. Layout, open tabs and uncommitted recovery drafts use this browser's local storage. Use the same browser and localhost address to restore these preferences.

## Working in V2

- **Workspace switcher and Create** manage subjects and projects. Choose a template notebook or begin with a blank workspace. Overview settings rename, archive and restore workspaces.
- **Ctrl+K** finds pages and searches across active workspaces, including note bodies and document excerpts. Files and concepts open in tabs. Resize the companion by dragging its left edge.
- **Learning path** opens existing modules. Generate a module's concepts or add concepts manually. Each lesson has separate examples, revision, exercise and discussion sections. Regeneration replaces a section only after a valid response. Concept edits support prerequisite IDs, which appear in the path.
- **Notebook** autosaves Markdown with revision checks. Preview supports tables, checklists, code highlighting and LaTeX. File details link notes to concepts and resources. Use internal links such as `[Indexing](#w/1/concept/3)` with IDs from the corresponding workspace. Export downloads Markdown or source code.
- **Library** imports PDFs, Markdown, text, PNG/JPEG/WebP, CSV, JSON and C/C++/Python files. Select an excerpt for page-aware explanations or linked notes. Save video links with supplied transcripts and timestamped notes. For a saved website, **Read public page** fetches its public HTML or text after your click. Review the extracted text before saving a linked note. Imported files have a 16 MiB limit.
- **Companion** uses the active workspace, selected text, linked source and recent learning evidence. Choose a role and ask a question. The context panel identifies selected items, and **Sources used** shows the bounded text included in the request. Enable **Use workspace tools** to request a read or draft operation. Review each proposed write and approve or decline it. Draft notes are saved as separate notes. Generated responses remain in History.
- **Revision and exams** provide due flashcards, cross-workspace concept relationships, saved attempts, deadlines and correction. When taking an exam, select **Save answer** for each response before submitting. Timed exams reject edits after expiry. Numeric and multiple-choice grading works offline. Written answers receive labeled rubric estimates when Qwen is available.
- **Planner** stores deadlines, priorities, weekly calendar entries, daily and rolling seven-day goals and focus intervals. Starting a timer records its deadline in SQLite, so closing the tab or waiting for Qwen preserves elapsed time.
- **Code lab** edits source files, previews highlighting, exports code and records manually observed stdin and output. The application provides trusted-code terminal instructions. Connect a local Git working tree to inspect staged filenames and statuses. Automatic code execution is deferred until a suitable isolation mechanism is available.
- **Visualizations** provide parameterized functions and normal distributions, bubble-sort and binary-search traces, binary trees, regression and imported CSV statistics. CSV exploration uses up to 1,000 data rows and 48 columns.

## Verification

```bash
cd ~/StudyFlow
.venv-v2/bin/python -m unittest discover -s tests_v2 -v
(cd frontend && npm test && npm run build)
./verify_v2.sh --offline
./verify_v2.sh
```

Both shell verification modes run V1 and V2 regression tests, build the frontend, launch isolated services on ports **5175 and 8766**, and use installed Chrome to create a note, verify its database save, reload it and navigate the application. Select another compatible Chromium binary with `CHROME_BIN`. The default mode also generates a real path, lesson, exercise and companion response against the installed Ollama model. These checks use temporary databases and a temporary browser profile. Allow several minutes for live inference.

In the build sandbox, TCP sockets and Chrome startup were blocked. The in-process API tests and production build ran successfully. See [V2_DEVELOPMENT_REPORT.md](V2_DEVELOPMENT_REPORT.md) for exact results and outstanding checks.

## V1 fallback

```bash
cd ~/StudyFlow
./launch.sh
```

Open **http://127.0.0.1:8501**. V1 uses `.venv` and `requirements.txt`. For a clean install use `uv venv --python 3.12 .venv` followed by `uv pip install --python .venv/bin/python -r requirements.txt`. Its live verification remains available through `./verify_local.sh`.

[Architecture and API contracts](ARCHITECTURE.md) · [V2 implementation checklist](V2_PROGRESS.md) · [Original V1 development report](DEVELOPMENT_REPORT.md)
