# Integration plan for approval

## Recommendation

Retain React + TypeScript + Vite, FastAPI, SQLite, Ollama and Qwen3-4B, and reuse StudyFlow's Python domain services. They already satisfy the product's main architecture and have a populated V1 migration path. Do not import a second workspace application or run external services.

## Proposed sequence

1. **Keep core**: reuse the present app shell, database, scoped API, versioned note service, resource extraction, background job queue, Qwen provider, role prompts, proposals, tests and deterministic planner.
2. **Strengthen retrieval**: check SQLite FTS5 support, add an indexed content table and incremental index for notes, concepts and extracted chunks, then issue workspace-scoped parameterized queries. Benchmark on the actual local course library. MiniLM is a later opt-in only if lexical search misses demonstrated use cases.
3. **Improve review**: if the user approves replacing simple intervals, integrate ts-fsrs in TypeScript or implement a version-pinned Python equivalent. Migrate by retaining historical review rows, mapping the existing streak/due date to initial card state, and replaying tests against fixed scenarios before switching. Never rewrite past assessment evidence.
4. **Improve readers selectively**: keep PyMuPDF extraction. Consider PDF.js after a user walkthrough shows native iframe page navigation inadequate. Consider Papa Parse for large or quoted CSV files. Cap file size/rows and display formula cells as text.
5. **Improve authoring selectively**: retain raw Markdown, Mistune, Pygments and KaTeX. Add an AST editor only after a round-trip prototype proves tables, tasks, code, math and links remain lossless. Keep a plain-text recovery path.
6. **Improve code lab**: add Monaco as a lazy-loaded optional editor if diagnostics or multi-file navigation are desired. Keep manual execution. Any execution proposal requires an independently threat-reviewed Linux isolation layer and resource limits before it is enabled.
7. **Improve maps/charts**: preserve current dependency graph SVG and deterministic plots until pan/zoom, graph editing or chart interaction is needed. Add React Flow or a chart library per screen, not wholesale.
8. **Review and measure**: capture dependency lockfiles, license notices, browser bundle size, startup RSS, model resident memory, package security notices and offline behavior. Run the existing migration, API and frontend suites plus a browser walkthrough. Update V2_PROGRESS.md and V2_DEVELOPMENT_REPORT.md.

## Proposed minimal additions

No additional AI model, dataset, service or application repository is needed. If approved, first additions should be limited to SQLite FTS5 (built-in), ts-fsrs (one small scheduler package), and Papa Parse only if current CSV import needs robust streaming. PDF.js, Monaco, remark/rehype and React Flow are conditional. This minimizes dependencies and memory use while preserving V2 interfaces.

## Approval boundary

Discovery documents are complete. No candidate application source, dependency, model, dataset, or architecture change has been applied. Full implementation remains paused until the component choices are approved. The user can approve the minimal set as written, name candidates to include or exclude, or request a narrower selection. After approval, update this plan and progress checklist before implementation.
