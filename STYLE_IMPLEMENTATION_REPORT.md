# StudyFlow Studio · OBSIDIAN implementation

The existing React workbench now uses the approved carbon surfaces, electric-lime selection and teal source markers. Comfortable density and Balanced motion are the defaults. The light theme remains available under **View preferences**. The system reduced-motion setting takes precedence over the app preference.

## What changed

| Surface | Implemented behavior |
|---|---|
| Workbench | A 48 px activity rail, workspace explorer, editor tabs, contextual companion and 28 px status strip share one grid. Notes and resources open from expandable explorer groups. The central editor keeps its space when sidebars collapse. |
| Panels and focus | Drag the splitters or focus one and use the arrow keys, Home or End. Panel visibility and preferred widths persist per workspace. **View preferences → Reset workspace layout** restores defaults. The focus button or Ctrl+Shift+F hides the navigation and companion while preserving the active editor, reader position, composer and job subscription. |
| Navigation | Ctrl+K opens the searchable command palette. View preferences offers Alt+K as an alternative. Arrow keys, Home and End switch between focused editor tabs. An unsaved note has a dirty indicator and a close guard. Search, forms and menus use native modal dialogs. |
| Reader and notes | The native PDF viewer has a neutral surround and fit-width/fit-page requests. The page/excerpt picker restores the last selected chunk using a workspace and resource ID. Extracted text has its own reading surface. Selecting a passage enables an explanation draft or a page-linked note. The existing Markdown editor distinguishes editing, saving and saved states and retains draft recovery. |
| Companion | The status endpoint supplies the model ID and connection state. Context chips identify the workspace, file, page and selected text. Students can inspect or remove a selection before sending. The job strip shows the actual queue state and elapsed time since submission while active. Historical source excerpts remain inspectable. References backed by a note or resource ID can reopen that file and, when present, its cited chunk. |
| Science | SVG charts use named axes, a legend, point or bin counts, and a keyboard-accessible table of plotted values. Observations use teal dots and fitted lines use a dashed lime stroke. The regression chart includes fitted endpoints in its scale. Function coefficients, distribution width and tree depth accept exact values alongside sliders. Prerequisite graphs use teal edges and retain their list alternative. |
| Responsive behavior | At widths below 1100 CSS px, Explorer and Companion open as mutually exclusive drawers. The editor stays mounted and becomes inert while covered. Desktop geometry is restored on return to a larger viewport. Motion uses small CSS opacity/transform changes. Active job indicators are limited to the job's lifetime. |

## Implementation and preservation

| Files | Responsibility |
|---|---|
| `frontend/src/styles/tokens.css` | Canonical theme palettes, typography stacks, spacing, radii, focus, dimensions and motion timings. |
| `frontend/src/style.css`, `frontend/src/styles/workbench.css`, `frontend/index.html` | Existing view styles mapped to semantic colors, workbench layout, responsive and motion rules, application identity. |
| `frontend/src/ui.tsx`, `frontend/src/workbench.ts`, `frontend/src/shared.tsx` | Local line icons, named controls, splitters, dialogs, shared list rows, layout validation and preference handling. |
| `frontend/src/main.tsx` | Workbench, explorer, file tabs, focus mode, preferences, source context and job presentation. |
| `frontend/src/writing.tsx`, `frontend/src/labs.tsx`, `frontend/src/study.tsx` | Reader and note interactions, scientific instruments, chart alternatives and knowledge-map styling. |
| `frontend/src/core.test.ts`, `frontend/tests/screens.tsx` | Preference recovery, theme contrast, job-state labels and rendered accessibility markup. |
| `scripts/verify_v2.py`, `scripts/walkthrough.mjs` | Optional local browser checks and screenshot capture with a two-page PDF in a disposable workspace. |

The implementation reuses the existing React, SVG, native PDF, Mistune, Pygments and KaTeX components identified in the discovery documents. It adds zero packages, font downloads or remote asset requests. SQLite, FastAPI, the V1 application, prompt files and model settings required no edits or migrations. Presentation preferences use browser storage. Geometry keys contain panel settings, reader anchors contain IDs, and editor history stores file references. Existing note recovery still uses its separate draft store.

A pre-edit frontend source checkpoint was captured at `/tmp/studyflow-pre-obsidian-1795708485.tgz`. It contains the original source, frontend tests, package manifest and HTML entry point. The system temporary directory can be cleared between sessions.

## Validation performed

| Check | Result in this environment |
|---|---|
| Baseline | 15 V1 and 14 V2 Python tests passed. Four frontend logic tests, eight React screen renders, TypeScript and the Vite production build passed. |
| Final backend regression | All 15 V1 and 14 V2 tests passed, including PDF extraction, persisted notes, migrations, scoped operations, job streaming and cancellation. The tests use disposable data. |
| Final frontend | Eight logic tests and eight existing screen renders passed. Additional rendered-markup assertions passed for the keyboard splitter, accessible icon control and plotting interface. TypeScript and the production build passed. |
| Contrast | Relative-luminance calculations covered text, secondary/status colors and accent labels against six surfaces in both themes, including hover and selection. The minimum tested text ratio was **5.46:1** in dark and **5.25:1** in light. All tested control-border and focus pairs met **3:1**. These are token measurements. |
| Production assets | Gzipped main JS grew from 88.08 to 93.29 kB. CSS grew from 3.43 to 6.43 kB. The 77.80 kB gzipped KaTeX chunk remains lazy-loaded. The underlying chart data table mounts on expansion. |
| Browser evidence | The disposable verifier reached the loopback bind probe and exited with `[Errno 1] Operation not permitted`. A direct Chrome headless check failed during socket initialization. Firefox headless exited before rendering, and the computer-use browser host was unavailable. No before/after screenshots were captured. The optional browser verifier passed JavaScript syntax and Python compilation checks. |

Runtime visual layout, native PDF rendering, keyboard focus restoration, screen-reader behavior, actual 200% browser zoom, live inference and frame times on the target laptop still require a Fedora browser run. The test results establish neither an accessibility certification nor an on-device performance benchmark.

## Local launch and screenshot verification

From the project directory with its existing local dependencies:

```bash
cd /home/xmarty/StudyFlow
./launch_v2.sh
```

Open the local workbench at `http://127.0.0.1:5173`. Run frontend checks independently with `(cd frontend && npm test && npm run build)`.

For the browser pass and screenshots, run the following in a normal Fedora terminal:

```bash
cd /home/xmarty/StudyFlow
STUDYFLOW_STYLE_CAPTURE="$PWD/style-captures" ./verify_v2.sh --offline
```

The verifier uses temporary databases, a fresh Chrome profile, and ports 5175 and 8766. It imports a generated PDF fixture, navigates real screens, creates and reopens a note, checks the 1920×1080, 1366×768, 1280×720, 683×384 and 320×640 layouts, checks focus mode and keyboard resizing, reopens page two, samples computed contrast, and checks motion preferences. The 683 px case approximates the reflow width of a 1366 px window at 200% zoom. A successful run writes `workbench-1366.png`, `pdf-companion.png` and `visualization.png` in the specified directory. The offline flag skips live model generation. The browser checks use the configured status endpoint.

## Design decisions and limits

- Space Grotesk and JetBrains Mono were unavailable among the installed system fonts. CSS requests them locally first, then uses the approved system sans and monospace fallbacks.
- Fit, zoom, search and selection inside the PDF plugin depend on the browser. StudyFlow context and page-linked notes follow the **page/excerpt picker**. Scrolling inside the plugin does not synchronize that picker. Exact page totals and selections inside the native plugin are not exposed to React. Text selection for AI uses the extracted passage. App-owned PDF overlays, bookmarks and thumbnail indexing remain deferred.
- Desktop splitters reserve room for the editor and use one open drawer at a time on small screens. Editor-group splitting, pinning, tab reordering and a separate bottom output panel remain outside this styling pass.
- The existing demonstrations recompute synchronously on parameter changes. Their instrument output is the calculated plot or algorithm step. The interface does not introduce training controls, modeled run times or fictional experiment history. Model Studio, Tool Factory, Monaco and additional model integrations remain deferred.
- Source navigation uses recorded job parameters in the active workspace. Aggregate sources such as assessment history display the recorded excerpt. The implementation does not guess a document ID from its title.
