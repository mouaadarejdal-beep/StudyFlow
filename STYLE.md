# StudyFlow Studio — OBSIDIAN Design System

**Status:** Approved visual direction; implementation specification  
**Theme:** OBSIDIAN · Precision engineering  
**Motion:** Balanced  
**Density:** Comfortable  
**Target:** Local, desktop-first data science and academic IDE (React + TypeScript; existing FastAPI/Ollama backend)  
**Version:** 1.0 · 2026-11-26

> A quiet, precise scientific instrument for learning. Carbon surfaces, electric lime signals, readable typography and purposeful motion. The workbench is the product; the AI is part of the instrument, not the whole interface.

## 1. Mandate for Codex

Apply this specification to the existing StudyFlow Studio repository. Read `DISCOVERY.md`, `COMPONENTS.md` and `INTEGRATION_PLAN.md` when available. Those documents govern functionality and integration; this file governs the presentation and interaction of that functionality. Preserve working features, API contracts, user data, document contents and model configurations. Do not restart the project or implement deferred capabilities just to satisfy a mockup.

The chosen theme, motion level and density are binding design choices. Exact component dimensions, timing curves, semantic colors and responsive breakpoints below are initial design decisions; tune them only when necessary for accessibility, compatibility or measured usability, and record deviations. Do not substitute a generic template.

### Design principles

- **Precision over decoration:** flat carbon surfaces, crisp lines, restrained lime, meaningful measurement. No purple-gradient AI dashboard, glassmorphism, rainbow accents, heavy shadows, animated wallpaper or neon text glow.
- **Comfortable, not sparse:** preserve IDE information density while giving controls and educational content enough room. The document or experiment owns the largest area.
- **One workbench:** stable navigation, shared editor tabs, contextual side panels and recoverable layout. Do not create a separate full-screen dashboard for every feature.
- **Readable science:** equations, code, data and charts are first-class content. Do not apply visual styling that changes the meaning of a scientific result.
- **Local-first:** interface, fonts, icons and essential assets must remain usable offline after installation. No analytics, remote font requests or decorative network calls.
- **Honest intelligence:** show real AI, indexing and training states. Never present fictional progress, speed, accuracy, citations, reasoning or completed operations as actual results.

## 2. Color system

Use semantic CSS variables in one canonical token file; do not scatter raw hex values through components. OBSIDIAN dark is the default and mandatory theme. A light variant may be added later, not by inverting the entire UI. Original PDF colors must remain intact by default.

| Token | Hex | Role |
|---|---|---|
| `--surface-app` | `#0B0D0E` | Main canvas, activity rail |
| `--surface-sidebar` | `#131719` | Explorer, toolbar, AI sidebar |
| `--surface-panel` | `#191E21` | Editor tabs, controls, inspector |
| `--surface-raised` | `#1D2427` | Popovers, tool panels, elevated surfaces |
| `--surface-hover` | `#222B2E` | Hovered rows and controls |
| `--surface-selected` | `#263321` | Selected item, subtle lime tint |
| `--border-subtle` | `#2B3439` | Decorative separators only |
| `--border-control` | `#78858B` | Essential control boundaries |
| `--text-primary` | `#E7EEED` | Main content |
| `--text-secondary` | `#B8C4C3` | Labels and supporting text |
| `--text-muted` | `#9AA9A8` | Metadata, timestamps, placeholders |
| `--accent` | `#A3E635` | Primary action, active state, focus |
| `--accent-hover` | `#B7F052` | Primary hover |
| `--accent-pressed` | `#8FCB2D` | Primary pressed |
| `--on-accent` | `#0B0D0E` | Text on lime buttons |
| `--secondary` | `#6DC6B7` | Knowledge links, secondary scientific series |
| `--success` | `#74D6A0` | Confirmed completion |
| `--warning` | `#F2C36B` | Attention, limitations, resource pressure |
| `--danger` | `#FF8B88` | Errors and destructive actions |
| `--info` | `#83B8F7` | Informational notices |
| `--pdf-paper` | `#FFFFFF` | Default PDF page background |
| `--pdf-ink` | `#202124` | Text in synthetic document previews only |

Rules:

- The majority of the interface must remain neutral. Use lime for the single primary action in a local context, active tabs, focus and selected states; avoid full-width lime headers or large lime surfaces.
- Use teal for related knowledge, secondary chart series or document references, not competing primary buttons.
- Semantic status colors override branding. Include an icon and readable label, not color alone. Lime is an action color, not proof of success.
- Use dark text on bright lime. Do not use white text on lime buttons. Dark surfaces should be differentiated by luminance, not ornamental outlines around every section.
- `--border-subtle` is not a sufficient focus indicator or essential input boundary. Use `--border-control` or a validated higher contrast color where the boundary is necessary to understand the control.

### Canonical CSS starter

```css
:root, [data-theme="obsidian"] {
  color-scheme: dark;
  --surface-app: #0b0d0e;
  --surface-sidebar: #131719;
  --surface-panel: #191e21;
  --surface-raised: #1d2427;
  --surface-hover: #222b2e;
  --surface-selected: #263321;
  --border-subtle: #2b3439;
  --border-control: #78858b;
  --text-primary: #e7eeed;
  --text-secondary: #b8c4c3;
  --text-muted: #9aa9a8;
  --accent: #a3e635;
  --accent-hover: #b7f052;
  --accent-pressed: #8fcb2d;
  --on-accent: #0b0d0e;
  --secondary: #6dc6b7;
  --success: #74d6a0;
  --warning: #f2c36b;
  --danger: #ff8b88;
  --info: #83b8f7;
  --pdf-paper: #ffffff;
  --pdf-ink: #202124;
  --font-ui: "Space Grotesk", system-ui, sans-serif;
  --font-code: "JetBrains Mono", ui-monospace, monospace;
  --space-1: 4px; --space-2: 8px; --space-3: 12px;
  --space-4: 16px; --space-5: 20px; --space-6: 24px;
  --space-8: 32px; --space-10: 40px; --space-12: 48px;
  --radius-sm: 4px; --radius-md: 6px; --radius-lg: 10px;
  --motion-fast: 120ms; --motion-normal: 180ms;
  --motion-panel: 220ms; --motion-data: 280ms;
  --ease-standard: cubic-bezier(.2, .0, .0, 1);
  --ease-exit: cubic-bezier(.4, .0, 1, 1);
  --focus-ring: 2px solid var(--accent);
}
:focus-visible { outline: var(--focus-ring); outline-offset: 3px; }
```

## 3. Typography and iconography

Use Space Grotesk for application UI and headings, JetBrains Mono for code, numeric telemetry, IDs and terminal output. Use the system sans fallback for long reading if preferred by the user. Use system fallback stacks for Arabic, French accents and other missing glyphs; respect `dir="auto"` for user text. Source documents retain their original typography. Bundle only licensed font subsets needed by the app (retain license notices); if unavailable use fallbacks, not a CDN.

| Role | Size / line height | Weight |
|---|---|---|
| Workspace / view title | 26 / 34 px | 600 |
| Section heading | 20 / 28 px | 600 |
| Panel heading | 15 / 22 px | 600 |
| UI body / controls | 14 / 21 px | 400–500 |
| Long notes / AI explanation | 16 / 26 px | 400 |
| File tree / tabs | 14 / 20 px | 400–500 |
| Metadata / status | 12 / 18 px | 400–500 |
| Code / terminal | 14 / 22 px | 400 |
| Key metrics | 26–32 / 1.2 | 500–600, tabular numerals |

Keep long prose approximately 65–80 characters per line when space permits. Use relative units for text; honor browser zoom. Uppercase only small section labels (e.g. EXPLORER, MODEL INSPECTOR), never long prose. Do not use monospace for entire articles. Use a single line-icon family (prefer the project's existing Lucide icon library if present), 18 px default, 20–22 px activity rail. Icon-only buttons need accessible names and tooltips. Maintain consistent file-type icons; show file extensions as text as well.

## 4. Comfortable density and surfaces

Base spacing unit: 4 px. Standard panel padding: 16 px; reading view: 24–32 px; gaps: 12–16 px. Default control height: 36 px; primary actions: 40 px; icon hit area: 36–40 px; tree row: 32 px; tab: 38 px; table row: 38–44 px. Allow 44 px targets for touch-oriented layouts. Compact secondary status bar is acceptable (26–30 px high); interactive targets must still meet accessibility requirements.

Use 4–6 px radii for most controls, 10 px for dialogs only. Limit shadows to overlays where elevation matters. Use simple 1 px dividers. Avoid the nested-card effect: a PDF reader, notebook or dataset table is a continuous editor surface, not a grid of cards. A compact density preference may be offered later; Comfortable is the default.

## 5. Workbench layout

Desktop-first, inspired by VS Code's workbench structure, not its exact colors or branding. Use the existing React shell if present; integrate Dockview only if approved by the integration plan and compatible with the existing dependency versions. Keep navigation, activity rail and editor registry independent of the docking implementation.

```text
┌─────────────────────────────────────────────────────────────────────┐
│ StudyFlow Studio   Workspace / Information Theory     Search  [AI] │ 44
├─────┬───────────────┬─────────────────────────────┬─────────────────┤
│     │ EXPLORER      │ Course.pdf | TD01.pdf | +   │ QWEN / CONTEXT  │
│  ◇  │ ▾ Courses     ├─────────────────────────────┤ Source chips    │
│  ▤  │   Course.pdf  │                             │ Explain / Ask   │
│  ⌕  │ ▾ TDs         │ Active PDF / note / code /  │                 │
│  ∿  │   TD01.pdf    │ dataset / experiment        │ Response stream │
│  ⊞  │ ▾ Experiments │                             │ Citations       │
│     │   entropy     │                             │ Tool proposals  │
│  ⚙  │               ├─────────────────────────────┤                 │
│     │               │ OUTPUT | JOBS | VARIABLES   │ Composer / Stop │
├─────┴───────────────┴─────────────────────────────┴─────────────────┤
│ ● Ollama ready  | Workspace saved | Model: qwen3:4b | CPU mode       │ 28
└─────────────────────────────────────────────────────────────────────┘
```

Dimensions are defaults, not fixed pixel layouts. Activity rail: 48 px; explorer: 248 px (180–360); AI panel: 336 px (280–480); editor minimum: 360 px when multiple regions fit; bottom panel: 200 px, collapsed initially unless needed. Top bar: 44 px; status bar: 28 px; editor tab row: 38 px. Splitters: 1 px visual line with at least 8 px drag area and keyboard-adjustable alternative. CSS grid/flex and overflow containment prevent whole-window horizontal scrolling.

At widths ≥1440 px show both sidebars when requested. At 1100–1439 px make secondary sidebar collapsible; restore it on explicit request. Below 1100 px default to one open sidebar and avoid shrinking the content to unreadability. At narrow widths use a single primary editor with accessible drawers for explorer/AI; preserve access to features without promising a full mobile IDE. Test 1366×768, 1920×1080 and 1280×720 as well as 200% browser zoom. Panel geometry is persisted per workspace, validated/clamped on restore, and resettable from View → Reset layout. Never discard open files on layout changes.

Activity rail: Explorer, Search, Knowledge, Data Science Lab, Model Studio, Planner, Settings (only expose working features). Bottom panel: output, model jobs, variables and errors; terminal only if actually supported. Command palette opens via Ctrl+K where it does not conflict with browser shortcuts; also expose a visible action and remappable shortcut. Tabs have close, pin, dirty indicator and clear focus. Close with unsaved changes only after save/discard/cancel. Support split left/right, move tab, close others and keyboard navigation. Use stable document IDs, not filenames as keys.

## 6. Components and interaction states

| Component | OBSIDIAN treatment |
|---|---|
| Primary button | Solid lime, dark label, 6 px radius, no gradient; hover/pressed tokens |
| Secondary button | Neutral surface, visible border, pale text; hover changes surface |
| Destructive button | Neutral or danger treatment, explicit label; confirm irreversible actions |
| Input / select | Panel surface, control border, readable placeholder, visible lime focus; inline validation |
| Slider | Thin track, lime filled segment, 14 px thumb, editable numeric value and units, keyboard arrows |
| Explorer row | File icon, label, optional metadata; selection tint + lime edge + semantic selection state |
| Editor tab | Flat surface, 2 px lime top line for active tab, clear close target, dirty dot with text equivalent |
| Dialog | Raised surface, 10 px radius, restrained scrim, title and clear action order; focus management |
| Tooltip | Raised surface, concise label/shortcut, no interactive controls inside |
| Notification | Small nonblocking region, state icon and text; errors stay until dismissed or resolved |
| Tables | Sticky header when useful, subtle row separators, aligned numeric columns, units and sorting state |
| Context chip | Neutral surface, teal document marker, readable source label, remove action if editable |
| Empty state | Plain text explaining next useful action, one real CTA; never show fake activity |

All components support default, hover, keyboard focus, active/pressed, disabled, loading and error states as applicable. Disabled controls explain why when practical. Loading actions must prevent accidental duplicate submissions, not block unrelated navigation. Error messages give cause and recovery action. Distinguish queued from actively running and cancel-requested from cancelled. Do not use toast-only feedback for important failures.

## 7. Signature interactions

These are the recognizable elements of OBSIDIAN, not decorative animations.

### 7.1 Precision rail

The active file, editor or tool has a thin lime edge. When focus changes, the edge follows the selected item with a short transition, while focus remains visibly distinct from selection. Only the current area receives strong accent treatment. Do not animate all sidebar rows.

### 7.2 Context trace

When a user selects text in a PDF or note, offer a compact context toolbar: Explain, Example, Visualize, Exercise, Save to note (only available actions). When an action is triggered, show a brief connection cue from the selected excerpt to a persistent source chip in the AI panel. The chip displays document, page and optional selection. For off-screen selections use a simple chip fade, not a long animated path. Users can inspect and remove context. AI responses cite real sources and open them in the correct editor/page. Never display a decorative trace as evidence of source retrieval.

### 7.3 Instrument activation

Starting an actual experiment changes Run to Stop/Cancel (where supported), activates its status strip and updates metrics/plots from real computations. Parameters stay editable only if changing them is supported; otherwise changes become a new run. Completed results stay visible with run ID, dataset, configuration and timestamp. No fake counters, loss curves or training animation. If no progress signal exists, show elapsed time and indeterminate state.

### 7.4 Focus mode

A command hides explorer, AI sidebar and output panel without closing anything, maximizing the selected reader or experiment. Restore previous layout on exit. A short fade or panel transition is sufficient; no full-screen cinematic transitions. Keep a visible exit control and keyboard shortcut.

## 8. Feature-specific visual language

### PDF Studio

Render original page appearance with a neutral dark surround, centered page, clear zoom controls, current page/total, fit-width and fit-page, search, bookmarks, thumbnails (lazy-loaded) and page-linked notes. Use selectable text and real annotation overlays. Do not invert colors globally; optional reading modes must be reversible and preserve diagrams. Lime may indicate active selection controls; translucent teal/lime highlights must preserve document readability. Use contrasting highlight treatment on white paper (dark text, not lime text). For scanned pages without text extraction, say so and expose only supported actions; no claims that Qwen3-4B can directly interpret images. Page selection anchors survive reopening; store document ID, page index and coordinates/text as supported.

### Notebook and code editors

Use a flat toolbar and editable tabs; Markdown preview, equations, code and references are visually differentiated. Autosave status: Editing → Saving → Saved or Save failed. Provide retry without losing text. Map Monaco theme tokens: comments muted, strings teal, keywords blue, numbers amber, types lime sparingly, errors red, active selection a contrasting neutral tint. Preserve syntax contrast. Jupyter/marimo integrations are optional per roadmap; use supported theme APIs rather than injecting brittle global CSS. Clearly indicate execution state and unavailable sandbox support.

### Data Science Lab and Tool Factory

Present an instrument layout: controls on the left or above, large graph/output in center, explanation and evidence on the right. Controls carry parameter names, units, ranges and exact numeric entry. Show data provenance, train/test split, seed, algorithm/version and validation status when available. Charts use thin grid lines, readable axis labels, explicit legends and accessible summaries; prefer teal for observed data, lime for selected/current model, blue for comparison, amber for validation, red for errors. Differentiate series using marker shape/dash as well as color. Provide table equivalents and export where appropriate. Reserve bright colors for data, not decoration. Tool Factory outputs must be validated declarative widgets first, with schema validation and preview before saving; no arbitrary generated scripts executed merely for visual flair.

### AI Model Studio

Use a dedicated inspector with configuration, model metadata, system prompt editor, inference settings, playground and comparison results. Show installed model ID, quantization, provider and supported capabilities; unsupported controls are hidden or explained. Sliders and number inputs stay in sync. Distinguish runtime settings from actual weight training; RAG indexing is not fine-tuning. Display real elapsed time, token count, generation rate and stop reason when supplied; absent metrics show `—` with explanation. Use a diff viewer for prompts and settings, and accessible side-by-side comparison with stacked fallback on narrow screens.

### Qwen companion

The header identifies the actual model and status. Show scope chips (workspace, file, page, selection), then conversation, then input with Send/Cancel. Stream text as produced, preserving formatting and avoiding jumps while the user scrolls. A neutral job strip lists truthful phases: queued, retrieving (only when retrieval runs), waiting for model, generating, completed, failed or cancelled. Show elapsed time; do not invent percent completion or chain-of-thought. Thinking mode is a setting, not permission to fabricate internal reasoning. Tool calls show structured previews, results and required approvals. Keep composer and independent workbench operations responsive during slow CPU inference. User can leave the panel and return to the same job. Offline mode retains existing files, notes and saved responses; AI-only actions report unavailable service and recovery steps.

### Knowledge, search and planning

Use list/tree views as the primary navigation. Graphs are optional detail views, not the sole way to access knowledge. Use teal edges and neutral nodes, lime selection, status labels for mastery. Global search offers file, note, concept and command categories; distinguish lexical search from semantic search when enabled. Planner uses clear dates, deadlines, real progress and minimal status indicators. No meaningless dashboard statistics.

## 9. Motion — Balanced

Motion communicates state, location or causality. Animate `opacity` and `transform` where practical; avoid expensive animated blur, box shadow, filters and repeated layout recalculation. User-driven resizing should track the pointer directly rather than lag behind a transition.

| Interaction | Duration | Behavior |
|---|---:|---|
| Hover / press | 120 ms | Surface/border change; optional 1 px press offset |
| Tab switch | 160 ms | New editor fades in; no large slide |
| Selection edge | 140 ms | Accent indicator transition |
| Context chip / toolbar | 180 ms | Fade + 4 px translation |
| Sidebar expand/collapse | 220 ms | Controlled slide; content not remounted unnecessarily |
| Command palette / dialog | 180 ms | Fade + scale 0.98→1; restore focus on close |
| Toast | 160 ms | Fade + 6 px translation |
| Chart update | 280 ms | Interpolate actual values only if useful; disable for rapid updates |
| Focus mode | 220 ms | Coordinated panel transition |
| AI active indicator | 1200–1600 ms | Small, nonflashing pulse while active, static label remains |

Keep most one-shot motion under 300 ms; never delay access to controls until animation finishes. Do not animate every generated token. No parallax, particle backgrounds, perpetual grid animation, page-load choreography or smooth-scroll hijacking. Stop decorative activity when hidden, idle, or reduced motion is requested. Rapid chart updates may be batched at a reasonable frequency (e.g. 5–10 updates/s for training telemetry), preserving actual data and final metrics.

```css
.sf-control { transition: background-color var(--motion-fast) var(--ease-standard),
  border-color var(--motion-fast) var(--ease-standard); }
@media (prefers-reduced-motion: reduce) {
  :root { --motion-fast: 0ms; --motion-normal: 0ms;
    --motion-panel: 0ms; --motion-data: 0ms; }
  .sf-decorative-motion { animation: none !important; }
  .sf-scroll-region { scroll-behavior: auto; }
}
[data-motion="reduced"] {
  --motion-fast: 0ms; --motion-normal: 0ms;
  --motion-panel: 0ms; --motion-data: 0ms;
}
[data-motion="reduced"] .sf-decorative-motion { animation: none !important; }
```

Provide a persisted motion preference (System/Balanced/Reduced); system reduced-motion setting takes precedence. Ensure library animations, chart transitions and JavaScript-driven effects respect the same preference, not just CSS.

## 10. Accessibility and usability

Target WCAG 2.2 AA for the web interface. Validate actual rendered contrast, including hover, selected, focus, placeholders and status states: at least 4.5:1 for normal text, 3:1 for qualifying large text and essential non-text UI boundaries/graphics. Provide visible focus that is not obscured by sticky panels; use an explicit 2 px outline with offset where possible. All meaningful actions reachable by keyboard; no drag-only operations. Provide at least 24×24 CSS px targets or applicable spacing exceptions, with larger defaults defined above. Use semantic landmarks, heading hierarchy, native controls, correct tab/dialog/list patterns and accessible labels. Announce completed AI jobs and errors through restrained live regions rather than every streamed token. Restore focus when closing overlays; keep keyboard navigation local to active panes. Support zoom, reflow, screen-reader descriptions, text direction, and reduced motion. PDF contents may have their own accessibility limitations; distinguish reader UI accessibility from source document accessibility.

References: [WCAG 2.2](https://www.w3.org/TR/WCAG22/), [contrast minimum](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html), [MDN reduced motion](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/%40media/prefers-reduced-motion). These are implementation targets, not a claim of audited compliance.

## 11. Performance and local hardware

Target Fedora KDE, Intel i5-7300U, 15 GiB RAM, Intel HD Graphics 620, Ollama Qwen3-4B Q4_K_M. AI inference can be slow; the UI cannot depend on inference completing. Keep CSS light, virtualize genuinely large trees/tables/lists, lazily load PDF pages and heavyweight editors, reuse worker instances appropriately, clean up observers/listeners/timers and release resources from closed tabs when safe. Avoid loading all notebook engines or models at startup. Use bounded response rendering and memoization where measured; do not sacrifice document contents or user data to optimize.

Performance targets (verify on the actual laptop): immediate visual acknowledgement of user input, aim for under 100 ms for ordinary local interaction feedback; smooth resizing and scrolling under normal load; no long blocking task caused by streamed text; notes and navigation usable while inference is active. These are targets, not measured benchmarks. Profile before adding dependencies or optimizing; record measurements and remaining bottlenecks. No new animation framework is required; use CSS/SVG and existing library capabilities first.

## 12. Implementation structure and rules

Adapt paths to the current repo rather than creating parallel duplicate systems. Suggested frontend organization:

```text
src/
  styles/
    tokens.css          # single source of truth
    base.css            # typography, focus, resets
    motion.css          # motion preferences and reusable transitions
    workbench.css       # layout rules, density, splitters
  components/ui/        # buttons, inputs, menus, tabs, status, overlays
  workbench/            # shell, editor registry, commands, persisted layout
  features/             # existing PDF, notes, AI, lab, model studio features
  theme/                # preferences and adapters for Dockview/Monaco/charts
```

- Map existing component styles to tokens; use a shared theme adapter for third-party editors and graphs. Do not globally override third-party styles in ways that break text selection, editing, accessibility or chart meaning.
- Reuse existing components and dependencies first. Keep dependency lockfiles and license notices. Any new dependency must have a purpose and approval consistent with integration plan. No remote scripts, public deployment, paid services or OS changes.
- Implement actual states using backend events/response metadata. No frontend fake inference, mock metrics in production, placeholder pages presented as finished, or automatic data mutation by Qwen without existing safety gates.
- Persist UI preferences separately from academic data, with versioned defaults and safe fallback if saved layouts are invalid. Never include secrets, document contents or AI conversations in layout preferences.
- Add an internal component-gallery route or development story file if useful, not a new user-facing destination. Include all component states and sample content explicitly labeled as fixture/test data.

## 13. Delivery sequence and acceptance criteria

1. Audit existing frontend, dependencies, screenshots/layout, theme tokens and active features. Record checkpoint and baseline tests. Do not migrate backend or database for cosmetic work.
2. Establish token stylesheet, typography, common controls and accessible states. Remove old conflicting palette values in the updated surfaces.
3. Apply OBSIDIAN to shell, explorer, tabs, workbench panels, status strip and command palette; verify layout persistence and keyboard operation.
4. Apply theme to PDF reader, notes, Qwen companion and existing data/model panels. Implement context trace and instrument activation only where corresponding features exist.
5. Add balanced motion and reduced-motion behavior. Test responsive sizes and slow inference. Preserve existing data and functionality.
6. Run frontend build, type checks and existing tests; add targeted tests for layout, theme, accessibility and job states. Run manual browser checks or provide exact local validation commands if environment blocks them.

Definition of done:

- [ ] OBSIDIAN is recognizable by carbon neutrals, electric lime, teal, precision rails and restrained scientific typography; no legacy purple theme leaking into migrated surfaces.
- [ ] Comfortable defaults are applied consistently; content fits 1366×768 without inaccessible controls.
- [ ] Workbench tabs, split panels and focus mode preserve context and saved content when implemented.
- [ ] PDF reading, text selection and annotations remain legible; source page colors are unchanged by default.
- [ ] AI status and model metrics reflect real backend data; ordinary UI actions remain available during inference.
- [ ] Keyboard navigation, focus visibility, reduced motion, actual rendered contrast and zoom are checked; report failures, not just automated tool scores.
- [ ] No broken buttons, fabricated data, destructive migrations, remote dependencies at runtime or new security regressions.
- [ ] Tests/build pass or blockers are explicitly reported; capture before/after screenshots of the workbench, PDF+AI, and an existing experiment/model view if browser access permits.

Deliver a `STYLE_IMPLEMENTATION_REPORT.md` listing changed files, component coverage, decisions/deviations, test results, screenshots where available, accessibility and performance findings, deferred features, and exact launch/verification commands. Do not claim visual inspection, live Ollama testing or hardware measurements without performing them. This style specification is a design contract, not evidence of implementation.
