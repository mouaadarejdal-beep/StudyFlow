# StudyFlow Studio V3 decisions

## Release goal

V3 is a reliability release for individual computer science students who already use StudyFlow. The release must demonstrate that a student can open an existing workspace, study a concept, complete an assessment, restart Studio, and resume with their notes and progress intact. New capabilities should serve this workflow.

Generation cancellation, note autosave, and exam completion are release blockers. All three must pass verification before V3 ships.

## Runtime and data ownership

V3 remains single-user and local-first. Notes, saved lessons, and objective grading must work offline, including when Ollama is unavailable. AI generation runs through local Ollama.

The offline release check uses saved lessons and exercises. Studio must clearly show when new generation is unavailable.

The Companion can preview a [proposal](../GLOSSARY.md#proposal). The student must explicitly approve it before Studio changes notes, tasks, flashcards, or other study content.

## V2 upgrade and recovery

V3 must pass a tested upgrade from a populated V2 workspace that preserves study history, imported files, and recoverable drafts. A tested rollback must reopen the pre-upgrade V2 workspace. V2 stores recoverable drafts in the browser, so upgrade verification must cover drafts as well as the database.

V3 upgrades a copy and retains the original V2 data for rollback. Work created after switching stays in V3. See [the upgrade decision](adr/0001-upgrade-a-copy-of-v2-workspace-data.md).

## Decision history

- 2026-12-02 — Confirmed the release goal, local runtime, and V2 upgrade and recovery requirements.
- 2026-12-02 — Confirmed three release blockers, copy-based rollback, offline verification with saved content, and explicit proposal approval.
