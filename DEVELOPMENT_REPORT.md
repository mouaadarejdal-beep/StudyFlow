# Development report

## Implementation

StudyFlow V1 includes all eight requested screens and the underlying local services. Both practice and evaluation feed the same assessment history. The knowledge map uses expandable concept rows grouped by subject, with prerequisite names, current state, scores and attempt history. Learning paths expand progressively. Documents are processed page by page and analyzed excerpt by excerpt.

The application uses the installed Qwen model via Ollama. QwenLab’s saved configuration informed the initial context size and thinking preference. The project supplies its own client, prompts, database and launcher. All application and test work was project-local or in temporary files.

## Validation in the build environment

The automated core suite exercised the following with temporary databases and explicitly identified test providers.

- Python subject creation, incremental module generation, ordering, dependency checks, deletion and foreign-key enforcement.
- Malformed JSON, schema violations, invalid answer keys, bounded retries, transport errors and successful material reuse.
- Saved lesson stages, contextual follow-ups and persistence after closing and reopening the database.
- Objective choice and decimal scoring, rubric-based programming feedback, mistake history and distinct-question mastery.
- Review intervals, same-day attempts, prerequisite gating and next-activity selection.
- UTF-8 text and Markdown import, chunk size bounds, summaries, source-linked questions and failed-import rollback.
- Ollama request construction, local status failures and read access to cached material while generation fails.

The environment could read the project and cached Python packages, but socket creation was denied. PyPI dependency installation failed at DNS resolution. The live verifier exited at its connection check for qwen3:4b. No live model output, inference latency, Streamlit rendering or actual PDF extraction was verified here.

The test run passed 13 core tests. Two additional tests were skipped because Streamlit and PyMuPDF were unavailable. The PDF test creates an extractable page and a textless PDF, checks page references and validates rollback on an unsupported scan. The Streamlit test navigates all eight screens using a seeded temporary database and checks that a saved lesson opens offline. The package and application modules passed compilation.

Run `./verify_local.sh` after installing the requirements in a normal Fedora terminal for the remaining checks. It requires both previously missing packages, runs the automated suite and exercises the live model against a separate temporary workspace, including a fresh-process Streamlit restart check. The README includes the exact installation commands.

## Limits and remaining improvements

- Generation speed and teaching quality on the target i5 still need live measurement. A slow request shows a spinner and can take up to the configured timeout. There is no background task queue.
- Objective checks rely on a model-proposed answer key. Numerical exercises expect one decimal result. Symbolic equivalence, code execution and OCR are outside V1.
- The document library accepts uploads up to 16 MiB and UTF-8 text. PDF layout and mathematical notation depend on the source text layer. Textless pages in mixed PDFs contribute no chunks. V1 supports source-chunk review and manual linking.
- Planner priorities and mastery use simple inspectable heuristics. Graded written answers contribute AI-estimated evidence. Student calibration and richer long-term retention measurements would benefit a later release.
- The workspace is designed for one local learner. JSON export is available. Full database backup and restore use the SQLite file.
