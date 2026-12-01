# Component selection register

Scores are relative to StudyFlow, where 5 is best fit, 1 is poor. Security means suitability after normal configuration, not a security guarantee. Maintenance and exact transitive dependency versions must be checked again before a dependency is added.

## Strong candidates

| Candidate | Fit | License | Code and maintenance | Security and dependency cost | Hardware / integration | Decision |
|---|---:|---|---|---|---|---|
| Existing StudyFlow services | 5 | Project-local | Tests cover V1 scoring and V2 migration, jobs and scoped operations. | Existing local trust boundary and schemas. | Already installed. | REUSE |
| [Ollama](https://github.com/ollama/ollama) with existing [Qwen3-4B](https://huggingface.co/Qwen/Qwen3-4B) | 5 | Ollama MIT; model Apache-2.0 | Active provider; model supports structured generation/thinking. | Keep bound to loopback. No new resident model. Model output remains untrusted. | Fits existing machine and endpoint. | REUSE |
| [Mistune](https://github.com/lepture/mistune) + [Pygments](https://github.com/pygments/pygments) + bundled [KaTeX](https://github.com/KaTeX/KaTeX) | 4 | BSD-3, BSD-2, MIT respectively | Existing V2 renderer already deployed/tested. | Rendered HTML still requires escaping and safe links. | Installed; no second parser. | REUSE |
| SQLite FTS5 | 4 | SQLite public domain | Maintained as part of SQLite. Verify compile option at runtime. | SQL parameters and workspace scoping required. | Tiny; no new service/model. | INTEGRATE |
| [ts-fsrs](https://github.com/open-spaced-repetition/ts-fsrs) | 4 | MIT (verify exact selected release) | Dedicated TypeScript implementation and documented tests/examples. | Keep review records and evaluate migrations. | Very small CPU cost, single npm dependency. | INTEGRATE after scheduler/evidence migration design |
| [Papa Parse](https://github.com/mholt/PapaParse) | 4 | MIT | Focused mature parser, supports streaming and quoted CSV. | Treat rows as data, cap rows/columns, never evaluate formulas. | Small frontend dependency. | INTEGRATE if current CSV reader is insufficient |
| [PDF.js](https://github.com/mozilla/pdf.js) | 4 | Apache-2.0 | Broadly used Mozilla project with explicit viewer/parser. | Parse untrusted PDFs in browser, cap bytes/pages and worker resources. | Medium bundle and worker setup; no model. | INTEGRATE if iframe reader fails usability checks |
| [React Flow](https://github.com/xyflow/xyflow) | 4 | MIT for React Flow core (confirm edition; Pro features separate) | Active graph library with interactions. | Check node HTML, keyboard accessibility and transitive dependencies. | Moderate JS footprint; no backend. | INTEGRATE only after map needs exceed SVG |
| [Monaco Editor](https://github.com/microsoft/monaco-editor) | 4 | MIT | Microsoft editor with extensive source/docs and maintenance. | Isolate worker origins, keep editor extensions controlled. | Largest selected client cost; workers and model metadata affect RAM. | Optional INTEGRATE |
| [uPlot](https://github.com/leeoniya/uPlot) / [Recharts](https://github.com/recharts/recharts) | 3 | MIT | Both established, but V2 already has SVG. | Small surface. | Low/moderate client cost. | DEFER until chart complexity demonstrates need |
| [remark/rehype](https://github.com/remarkjs/remark) | 4 | MIT | AST pipeline and plugins, actively maintained ecosystem. | Plugin supply-chain and sanitization need care. | Several JS packages but no model. | Optional INTEGRATE if structured markdown editing approved |

## Serious alternatives not selected

| Candidate | Why it is credible | Why it is not selected as the base |
|---|---|---|
| [mdSilo](https://github.com/mdSilo/mdSilo-app) | Local-first React/Tauri reading and writing model. | Replacing FastAPI/SQLite with its file-oriented Tauri architecture adds a second application shell and data model. Verify root license and dependency review before any copied code. Adapt information architecture only. |
| [MarkiNote](https://github.com/wink-wink-wink/MarkiNote) | Especially relevant modular React/FastAPI workspace and guarded agent patterns. | Beta release and optional infrastructure exceed this single-user local deployment. Reuse concepts, not application code. Independently inspect pinned license and dependencies before source adaptation. |
| [Anki](https://github.com/ankitects/anki) | Deep, battle-tested scheduler and import/export. | AGPL-3.0-or-later and a large Rust/Python application boundary are disproportionate for StudyFlow cards. ts-fsrs exposes smaller scheduler surface. |
| [Judge0](https://github.com/judge0/judge0) | Existing multi-language execution product and API. | Adds a separately secured service and broad runtime requirements. Does not solve our local isolation boundary by library import. Defer code execution. |
| [all-MiniLM-L6-v2](https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2) | Small embedding model with Apache-2.0 model card. | English-centric, another model artifact and runtime dependency. Measure SQLite FTS5 first. |
| [CodeParrot GitHub Code dataset](https://huggingface.co/datasets/codeparrot/github-code) | Per-file language and upstream-license metadata. | Very large dataset, stale snapshot, heterogeneous licenses and no need for personal inference. Never download for V1/V2. |

## Models, datasets and demos

- Keep installed [Qwen3-4B](https://huggingface.co/Qwen/Qwen3-4B) as sole generator. The HF card is Apache-2.0. Confirm the license and terms corresponding to the locally installed quantized artifact before redistribution.
- Candidate future retrieval [all-MiniLM-L6-v2](https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2), Apache-2.0, English focused. No download approved or needed for this discovery.
- Candidate dataset [CodeParrot GitHub Code](https://huggingface.co/datasets/codeparrot/github-code). Its card says 115M files and per-record licenses across 15 license families, while the HF dataset-level field is “other”. Not suitable as a casual bundled educational corpus.
- Hugging Face Spaces are hosted demos, not local dependencies. Require source repository, pinned commit, license, secret-free configuration, memory profile and offline-compatible assets before adopting a particular Space. No audited Space is selected because the existing features have more maintainable package-level candidates and no Space source is needed.

## Not evaluated as adoption candidates

Remote installers, model weights besides the installed Qwen, public Spaces with opaque environments, repos without an inspectable license, executors without a demonstrated local isolation boundary, and benchmark datasets with unclear distribution rights. Popularity alone is not an adoption criterion.
