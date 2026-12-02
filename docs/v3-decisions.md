# StudyFlow Studio V3 decisions

## Release goal

V3 is a reliability release for individual computer science students who already use StudyFlow. The release must demonstrate that a student can open an existing workspace, study a concept, complete an assessment, restart Studio, and resume with their notes and progress intact. New capabilities should serve this workflow.

## Runtime and data ownership

V3 remains single-user and local-first. Notes, saved lessons, and objective grading must work offline, including when Ollama is unavailable. AI generation runs through local Ollama.

## V2 upgrade and recovery

V3 must pass a tested upgrade from a populated V2 workspace that preserves study history, imported files, and recoverable drafts. A tested rollback must reopen the pre-upgrade V2 workspace. V2 stores recoverable drafts in the browser, so upgrade verification must cover drafts as well as the database.

## Decision history

- 2026-12-02 — Confirmed the release goal, local runtime, and V2 upgrade and recovery requirements.
