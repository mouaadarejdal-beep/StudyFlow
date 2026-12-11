# StudyFlow

StudyFlow is a local computer science study workspace. V2 adds a React and TypeScript desktop interface and a FastAPI backend to the existing learning, assessment and document services. Notes, tasks, resources, saved lessons, objective grading, review scheduling, visualization and focus timers work offline. Generation uses your installed Qwen3:4b model through Ollama.

## 20-second demo: PDF → local Qwen → source evidence

![Three captures from a real StudyFlow session, showing a PDF excerpt, a local Qwen prompt, and the answer with the source expanded](docs/media/local-qwen-demo.gif)

Captured from a real run of StudyFlow V2 with Qwen3:4B via local Ollama and a synthetic two-page PDF. The clip shows the app’s **Sources used** panel, so the answer can be checked against the original passage.

## Quickstart: V2 on Linux

**V2 is the version on the default branch.** The [V3 reliability work](https://github.com/mouaadarejdal-beep/StudyFlow/pull/1) and [V4 subject workspaces](https://github.com/mouaadarejdal-beep/StudyFlow/pull/2) are separate pull requests.

Install Python 3.13, Node.js 22.12+ with npm, and uv. From a fresh checkout:

```bash
git clone https://github.com/mouaadarejdal-beep/StudyFlow.git
cd StudyFlow
uv venv --python 3.13 .venv-v2
uv pip install --python .venv-v2/bin/python -r requirements-v2.txt
(cd frontend && npm ci && npm run build)
./launch_v2.sh
```

Open **http://127.0.0.1:5173**. The API uses loopback port 8765. Press Ctrl+C to stop the launcher. Use one launcher per database.

The core workspace runs without Ollama: open a document, create a Markdown note, and reload to see it persist. For generation, install Ollama, pull `qwen3:4b` with `ollama pull qwen3:4b`, and make sure the Ollama service is running. In a workspace, import a PDF, select an excerpt and use **Explain selection**. Use the Companion to send a question grounded in the passage and inspect **Sources used**. The screenshot shows the selected excerpt in the composer, not a generated answer.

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
