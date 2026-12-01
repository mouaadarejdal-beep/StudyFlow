# V2 implementation checklist

## Delivered

- [x] Audited V1, ran its regression suite, archived source, created a verified database checkpoint and tested migration of populated history.
- [x] Migrated the actual V1 subject and modules to a separate V2 database with all legacy table contents preserved.
- [x] Added the local FastAPI API and React/TypeScript/Vite shell, workspace switcher, collapsible navigation, document tabs, search, command palette, generation activity, resizable companion, theme and saved layout.
- [x] Added six workspace types with optional starter notebooks, editable paths and prerequisites, saved lesson sections, regeneration and contextual discussion.
- [x] Connected versioned notes, autosave recovery, tags, folders, Markdown export, syntax highlighting, equations, checklists and internal links.
- [x] Added file and link readers, page-aware PDF imports, uploaded images, CSV/JSON and source previews, linked annotations, video timestamps, pasted transcripts and explicit public-page extraction.
- [x] Implemented six AI roles, bounded visible sources, eleven validated tools, reviewable proposals, approval logging, streamed output, background queueing, cancellation and restart recovery.
- [x] Added an interactive prerequisite graph, related concept links, manual and proposed cards, due reviews, timed and untimed exams, correction and mistake history.
- [x] Added tasks, calendar, deadlines, timer history, daily and weekly goals, deterministic recommendations and editable schedule proposals.
- [x] Added the manual-execution code laboratory, read-only Git index inspection and predefined numerical, algorithmic, graph and CSV demonstrations.
- [x] Ran V1 regressions, V2 service/API integration tests, frontend calculation tests, server-rendered screen checks, TypeScript checking and the Vite production build.

## Pending external verification

- [ ] Run the real Chrome walkthrough from the normal Fedora terminal using ./verify_v2.sh --offline.
- [ ] Run the real Qwen learning and streaming workflow using ./verify_v2.sh.
- [ ] Measure inference speed, thermal load and educational quality on the target hardware.

## Scope boundaries

- [ ] Automatic code execution awaits a verified isolated runner. V2 supports manual runs and observed output capture.
- [ ] Rich diff editing, Git commits, transcript downloads, OCR, image recognition, transcription and semantic search are deferred.
- [ ] The exam builder currently selects one question type and up to one source excerpt per attempt. Multiple concept selection is supported.
- [ ] Planner proposals create reviewable tasks. Relationship suggestions are applied manually through the knowledge map.
