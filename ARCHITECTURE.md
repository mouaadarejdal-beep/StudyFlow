# StudyFlow V2 architecture

The [V3 decision log](docs/v3-decisions.md) records the release requirements and updated behavior for job commits, exam correction, and draft recovery.

## Local processes

The browser loads a React and TypeScript single-page application from Vite. Vite serves local assets and proxies /api requests to FastAPI. Both listeners bind to 127.0.0.1. Python owns persistent domain data, assessment decisions, resource processing and inference. A single background thread reads inference work from SQLite. A file lock prevents a second V2 worker from claiming the same database. Only that worker calls Ollama for generation. Model availability checks use the model list endpoint.

| Area | Implementation |
| --- | --- |
| Shell, workspace switcher, tabs, notifications, companion and command palette | frontend/src/main.tsx |
| Notes, autosave, source code and resource readers | frontend/src/writing.tsx |
| Learning paths, concept sessions, graph, flashcards and exams | frontend/src/study.tsx |
| Focus, calendar and predefined experiments | frontend/src/labs.tsx and core.ts |
| Local API, request validation and lifecycle | studyflow/v2/api.py and models.py |
| Database fork, schema, scoped lookups and workspace summaries | studyflow/v2/store.py and schema.sql |
| Role prompts, bounded context, read tools and proposals | studyflow/v2/prompts/ and tools.py |
| Background jobs, stream consumption and recovery | studyflow/v2/queue.py |
| Local file imports, Markdown and public text extraction | studyflow/v2/readers.py and webreader.py |
| Explicitly linked Git projects and staged-file inspection | studyflow/v2/projects.py |
| Shared learning, grading and planning services | studyflow/learning.py, assessment.py and planner.py |

## Persistence and rollback

V2 uses a separate SQLite file with user_version 2. It backs up the source using SQLite's backup API, performs an additive migration on a temporary copy, validates foreign keys and integrity, and atomically renames the completed database. An initialization lock serializes the operation. Existing V2 files are opened directly. Each V1 subject maps to one workspace. Previously unassigned documents receive a course inbox when necessary. A legacy PDF can be read by its extracted pages. Uploaded V2 PDFs also retain the original bytes.

Notes and code files share versioned text storage. An update includes the editor's base version. SQLite updates only a matching revision. A conflict returns HTTP 409 and the browser retains its local draft. The editor debounces writes, serializes outstanding saves, attempts a flush on navigation and recovers unsaved text from browser local storage. New generated notes are separate proposals that create new rows on approval.

Focus intervals are stored as epoch timestamps and target durations. On access the backend closes expired sessions at their scheduled end. A unique index enforces one active timer. Exam deadlines use server time. Every saved exam answer is checked against the attempt's start, deadline and submission status. Grading records the exam item and assessment evidence within the same transaction, so retrying correction can skip graded items.

## API contracts

Machine-readable OpenAPI is available at **http://127.0.0.1:8765/api/openapi.json** while running. Pydantic rejects unknown request fields and validates lengths, ranges, enumerations and IDs. Browser mutations send the X-StudyFlow header with value local. Origin and Host checks restrict local browser access. The local operating-system account is the trust boundary.

| Request | Contract |
| --- | --- |
| GET or POST /api/workspaces | List workspaces or create one from name, objective, template and study preferences. Creation returns an id. |
| GET or PATCH /api/workspaces/{wid} | Read the scoped workspace summary, rename or archive a workspace. |
| POST …/notes, GET or PUT …/notes/{id} | Create, read and save notes or source files. PUT supplies the full editable fields and version, and returns the next version. |
| POST …/files?name=… | Send raw file bytes. The API checks type and size, extracts pages where supported and returns a resource id. |
| GET …/resources/{id}, GET …/chunks/{id} | Read metadata, previews, page index and individual excerpts. The /file endpoint returns stored original bytes where available. |
| POST …/jobs | Submit a typed operation. HTTP 202 returns its id. The worker validates workspace ownership at submission and execution. |
| GET …/jobs/{id}/stream | Server-sent events carry state, partial companion text, sources, result or error. Terminal results can also be read with GET …/jobs/{id}. |
| POST …/proposals/{id}?approve=true | Apply a reviewed draft in a transaction. Repeated decisions return its recorded state. |
| POST …/exams/{id}/start or /finish | Start the clock or close the attempt and enqueue correction. PUT …/answers/{qid} saves a response inside an open attempt. |
| GET /api/knowledge and /api/search | Cross-workspace discovery for the student. The model's search tool uses a separate workspace-scoped query. |

Ellipses above represent /api/workspaces/{wid}. See the OpenAPI document for tasks, review actions, goals, progress, layout-independent timer operations and project links.

## Model communication and permissions

V2 keeps the V1 Ollama provider interface and validated schemas. Its streaming provider reads newline-delimited JSON, requires a terminal done frame and reports errors. New workspaces without saved inference preferences use 4,096 context tokens, up to 1,536 output tokens, thinking off and a 600-second transport timeout. Saved V1 settings take precedence. Edit inference preferences in AI settings. Content is cached by concept and section. An explicit regeneration replaces the section after a valid response.

Jobs transition through queued, running and one of done, failed or cancelled. Queued work survives a restart. Previously running work is marked interrupted so the student can decide whether to retry. Cancellation is cooperative between streamed packets and generation stages. A blocked read can occupy the worker until the transport timeout. Navigation and other API handlers run independently. Intermediate exam generation can leave valid exercises in the concept's saved bank if a later item fails.

The companion assembles at most 4,100 characters of source text. The user request and tool metadata are separate. It includes bounded slices of the named workspace, selection, note, resource, current lesson, pending tasks, recent mistakes, progress and recent sessions. Source labels and excerpts are persisted with the job. Input references are resolved against the workspace on the server.

Each of six roles has an editable prompt and an explicit allowlist of tools. Tool requests use an Ollama output schema followed by Python argument validation. Search, lesson, note, excerpt and progress reads can run immediately. Learning paths, tasks, flashcards, revision sessions, study plans and draft notes create proposals. Approval validates the payload and applies a single transaction. The tool log stores read results, validation failures and proposal decisions. Filesystem paths, Git operations, arbitrary SQL and shell commands are outside the registry.

Add generation providers by implementing chat(messages, schema, settings). For streaming, adapt the worker's provider factory, cancellation callback and token emission. Add a role by registering its prompt and tool permissions. A future transcription, OCR or vision service can produce labeled text segments that reference a resource and page or timestamp. Vision and audio inference are currently absent.

## Local content handling

Markdown parsing escapes HTML and suppresses embedded remote images. Pygments highlights code. The browser lazy-loads the bundled MIT-licensed KaTeX renderer only for equations, using MathML output and trust disabled. Uploaded images use a dedicated local file endpoint. The optional public-page reader runs only after a user action, validates public addresses on each redirect, pins the destination address, limits response size and extracts text without JavaScript execution. It does not use browser cookies. The model treats retrieved text as untrusted data.

Code files are edited, exported and reviewed as text. Manual run history records the student's reported inputs and outputs. Git inspection requires an explicitly linked working tree and lists staged filenames through a fixed read-only command. Hooks, filesystem monitoring, external diffs, text conversion, lazy fetching and external protocols are disabled for that command.

## Scoring and retention

Multiple choice checks the selected option against the generated key. Numeric mathematics uses exact finite Decimal equality, including equivalent decimal representations. “Objective” describes the comparison method. The question and proposed key originate with Qwen. Short answers, conceptual responses and code receive a labeled AI estimate. Qwen rates accuracy and reasoning from zero to two each. Python multiplies their sum by 25. Code is treated as text throughout.

Each distinct exercise contributes only its latest score. Mastery is the rounded mean across the five most recently answered distinct exercises for the concept. Two or more distinct exercises and at least 80% establish proficiency. A due review or a score below 60% displays “Needs review”. Otherwise the state is “Mastered” for proficiency, “Learning” for an opened session, or “Not started”. The history retains every attempt, including earlier mistakes.

A score below 75 schedules a review tomorrow and resets the streak. Successful sessions schedule reviews after 2, 4, 7, 14 and then 30 days. Repeated successes on the same calendar day keep the interval. Scoring and scheduling update in the same transaction as the answer.

The planner considers concepts whose prerequisites have proficiency evidence. It prioritizes due reviews, weak concepts, unfinished concepts, new concepts, then early refreshers. Within a tier it considers session length, recorded mistakes, score and keyword overlap with the learning objective. Remaining ties follow stored path order. The session duration is capped at the selected budget. Qwen can explain the selected activity using the goal and recent difficulty. The Python decision works offline.
