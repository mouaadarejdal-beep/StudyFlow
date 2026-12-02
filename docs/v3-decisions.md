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

Draft recovery is supported on the same browser profile and launcher URL. V3 copies recoverable V2 drafts into its own storage and offers them for review when the student opens the corresponding note. Rollback uses the original V2 drafts.

V3 marks copied queued and running jobs as interrupted so the student can retry them explicitly.

## Interrupted work

- **Generation** — Cancellation before the write commits saves no study records. A committed single operation reports completion. Exam correction can retain completed items and report partial completion so the student can retry the remaining work. Exam generation saves the completed exam and its questions together.
- **Notes** — Navigation keeps the current save alive. A revision conflict preserves the draft and the saved revision. The student can keep both as separate notes, replace the reviewed revision, or use the saved version.
- **Exams** — Submission freezes saved answers. The server counts whitespace-only answers as unanswered and correction completes after all answered items have grades. Unanswered items count as zero. A timed exam closes for edits when time expires and the student submits the saved answers explicitly.

## Decision history

- 2026-12-02 — Confirmed the release goal, local runtime, and V2 upgrade and recovery requirements.
- 2026-12-02 — Confirmed three release blockers, copy-based rollback, offline verification with saved content, and explicit proposal approval.
- 2026-12-02 — Selected cancellation, conflict, exam completion and draft transfer behavior for implementation after the student delegated the remaining decisions.
