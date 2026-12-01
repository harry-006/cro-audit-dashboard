> **Superseded on 1 December 2026.** The app now follows the Geeks of Digital brand and UI kit v1.0 (`../styles/tokens.css`). The Coral mockups here are kept for history.

# CRO audit dashboard: UI design plan

Status: draft for owner review. Covers Tasks 1, 7 and 8 of
`docs/superpowers/plans/2026-11-30-audit-dashboard.md`. It follows the binding scope in
`docs/superpowers/specs/2026-11-30-audit-dashboard-design.md` and adds no features to it.

Files in this folder:

| File | What it is |
|---|---|
| `tokens.css` | The design tokens. Copy to `dashboard/styles/tokens.css` in Task 1 |
| `base.css` | Hallmark's base rules (the non-negotiable rules), from the scaffold. Becomes `dashboard/styles/base.css` |
| `app.css` | Component styles used by the mockups. A reference for the components, not to be copied as is |
| `home.html`, `progress.html`, `report.html` | Static mockups. Each has a "Show state" switch, and `?state=` in the URL picks the state |

Every mockup shows a "Mockup with sample data" bar at the top. All sites are reserved names
(`example.com`, `example.org`, `example.net`, `shop.example`). Scores, findings, timings, tag IDs
(`G-EXAMPLE01`) and CLI messages are invented to show the layout and are labelled as samples.

## Picks (inferred, headless run)

**Hallmark v2.0.0**

- **Scope:** app screen (`flow.md`, App screens). No hero, fold or word budget. Every data region gets loading, empty, error and full states.
- **Genre:** modern-minimal (a tool, B2B, a dashboard).
- **Theme:** Coral, card 1 of the 3 the deal offered (seed `local-cro-audit-dashboard-bbc8·32806eb8·2026-11-30·r0`). The other two were Dusk and Console. Both are dark, and the spec says light theme first. Coral brings warm grey paper, warm near-black ink, General Sans for text, Geist Mono for figures, an 8px card radius and letterpress-style controls. In app scope it lends only palette, faces, radius and surfaces. The paper textures, the desk background and the "stamped" ink effect are dropped.
- **Accent use:** one accent, deep coral `--color-accent-2` / `--color-focus`. It is used only for the focus ring, the selected tab underline, the selected finding row and the current-step marker. Coral is **not** used for score bars or "running" tags, because coral next to red reads as "failing". Bars are neutral ink (`--color-bar`). This is a deliberate departure from Hallmark's data-viz rule of drawing a single series in the accent colour.
- **Primary action:** an ink (near-black) button, one per screen: "Run audit" on home, "Run again" on a failed run. The report has no filled button, only quiet ones, because reading is the job there.
- **Shell:** a top bar only. Wordmark "CRO audit" on the left. On the right: a live "Running: <site>" status link when an audit runs, otherwise "All audits". No sidebar (there are only two destinations).
- **Signature:** the findings ledger beside its evidence. A priority-filtered table on the left and the selected finding's problem, evidence screenshot, cost and fix on the right.
- **Data viz:** one figure (the overall score) and one chart (category scores as horizontal bars, baseline at zero, with weight shown). Then one table (findings). No gauges, donuts or KPI walls.
- **Copy voice:** plain, specific and calm. Errors say what happened, why and what to do. No exclamation marks and no "Oops".
- **Sweep:** `sloplint --scope app --render`: 0 FAIL, 0 open REFLEX, 6 WAIVED (49b), 2 ANSWERED (F4), 1 DISMISSED (F25). Details in Verification below.

## Foundations

**Type.** General Sans 400/500/600 for everything that is read. Geist Mono 400 only for figures in columns (scores, weights, durations, elapsed time), IDs (`C-1`, tag IDs), file names and CLI output. Scale is fixed at a 1.2 ratio from a 16px body: page title `--text-display` (27.6px), section `--text-section` (19.2px), labels and table text `--text-sm` (14px). The score figure is `--text-figure` (48px, 40px on phones). Labels and table headers are sentence case and untracked. Never caps.

**Fonts are self-hosted in the app.** The mockups load General Sans from Fontshare and Geist Mono from Google Fonts. The app must not call third-party font servers, because it is local-only. Task 1 puts the woff2 files in `dashboard/public/fonts/` (General Sans: ITF Free Font License; Geist Mono: OFL) or uses `next/font/local`. The fallbacks are `system-ui` and `ui-monospace`.

**Colour.** OKLCH throughout. Surfaces, darkest step last: paper `--color-paper` (page), `--color-paper-2` (wells, hover, state panels), `--color-paper-3` (bar tracks, skeletons), `--color-cotton` (the finding detail card and inputs). Ink is `--color-ink` / `-ink-2` / `--color-muted`. Rules are `--color-rule` / `-rule-2`. Error is `--color-error`. Priority roles: critical uses `--color-error`, high `--color-ink`, medium `--color-ink-2`, low `--color-muted`. Every priority and status also carries its word, so colour is never the only signal.

**Space and layout.** A 4/8-based scale (`--space-*`). One container, `--container-app` 1240px, centred. Gutters are 64px, 24px under 60rem and 16px under 40rem. Controls are `--control-h` 40px with a 44px hit target (48px on coarse pointers). Radius: 8px cards, 6px inputs and buttons, 4px tags, 2px bar ends.

**Motion.** State only: 120ms colour or press, 220ms hover. The only loop is the 0.8s spinner beside "Running". Under `prefers-reduced-motion` it becomes a static ring. No reveals on load.

## Screens

### 1. Home (`/`)

Mockup: `home.html`. States: `full`, `loading`, `empty`, `error`, `url-invalid`, `busy`, `submitting`.

Layout, top to bottom, left-aligned:

1. **Page title** "Audit a homepage", with one muted line under it.
2. **Audit form** (max 44rem wide).
   - Label "Website address", then the URL input and the "Run audit" ink button on one row. They stack under 40rem.
   - A helper line below with a reserved height, so errors do not shift the layout. It says "Public sites only. The homepage is audited; other pages are not."
   - A disclosure, "Add traffic numbers (optional)", holding two number inputs: conversions per month and conversion rate %. Its helper explains that, without both, the report says the baseline is assumed and the site is not testable. The spec's NOT_TESTABLE / ASSUMED rule is stated before the run, not only after.
3. **Past audits** heading, with the storage path as a muted note on the right.
4. **History table:** Site (link), Started, Status (tag plus a short reason), Score (figure plus rating word). The whole row is clickable, and the site name is the real link for keyboard users. Newest first. A running row links to the progress screen, a failed row to its failure screen, a done row to the report.

Form states (from `POST /api/audits`):

| Result | What the user sees |
|---|---|
| idle | Helper text |
| client-side invalid (empty, not a URL) | Error line under the field, `aria-invalid`, focus returns to the field |
| 400 from `parseTarget` (file://, localhost, private IP, a name resolving to a private IP) | "That address points to this computer or a private network, so it was not run. Use a public address such as example.com." |
| 409 (an audit is already running) | Error line naming the running site, with a link to it. The field is *not* marked invalid |
| submitting | Button disabled, `aria-busy`, spinner plus "Starting". Width does not jump |
| 201 | Navigate to `/audits/<id>`. No toast |

History region states:

| State | Treatment |
|---|---|
| loading | Three skeleton rows the shape of the table. A visually hidden "Loading past audits" status |
| empty | "No audits yet" / why it matters / link that focuses the address field |
| error | "Past audits could not be read", naming the folder and the error message, with a "Try again" quiet button |
| full | The table |

### 2. Audit, running (`/audits/[id]` while `step` is not `done` or `failed`)

Mockup: `progress.html`, state `full` (the running state).

1. **Header:** the site as `h1`, then a small facts row: Started, Elapsed (mono, ticking every second on the client from `createdAt`), Traffic numbers (given / not given).
2. **Steps** heading, with the note "Checks for updates every 3 seconds. Closing this page does not stop the audit."
3. **Step list** (an ordered list, max 44rem). One row per `Step`: Queued, Crawl the site, Capture the homepage, Check tracking (with test readiness), Analysis, Check the report. Each row has a 24px marker, a name, a one-line description and a state on the right.
   - done: filled ink circle with a check, "Done" plus duration.
   - current: deep-coral ring with a spinner, "Running" plus elapsed time for that step, `aria-current="step"`. For Analysis, a polite live line shows the latest `onProgress` message as text.
   - waiting: empty ring, "Waiting".

No step durations are promised ahead of time, and there is no fake progress bar.

The page polls `GET /api/audits/:id` every 3 s. When `step` becomes `done` it swaps in place to the report, with no reload button needed.

### 3. Audit, failed (`/audits/[id]` with `step: 'failed'`)

Mockup: `progress.html`, states `failed`, `failed-cli`, `failed-restart`.

The same header (Elapsed becomes "Stopped after"). An error panel sits **above** the step list, so the reason is read first. The step list shows done steps, the failed step (red filled marker, "Failed", short reason) and later steps as "Not run".

| Failure (from Review Focus) | Panel title | Body |
|---|---|---|
| capture exit 3 | The site blocked the capture | Exit code, "nothing was analysed and no report was written", and a note that a retry may stop at the same step |
| CLI logged out or plan limit | Claude Code could not finish the analysis | Which steps finished, then the CLI message verbatim in a mono block (text, never HTML), then how to sign in |
| App restarted mid-audit (`recoverStale`) | The app restarted during this audit | Cannot finish; files written so far are kept |
| Timeout (300 s script / 30 min analysis) | Same pattern: "<step> took longer than <limit>" | What was kept |
| Validation failed after the repair pass | "The report did not pass its check" | The validator's message in the mono block |

Actions: "Run again" (ink primary, starts a new job with the same URL and numbers) and "Back to audits" (quiet).

### 4. Audit, done: the report (`/audits/[id]` with `step: 'done'`)

Mockup: `report.html`. States: `full`, `partial`, `empty`, `loading`, `error`. URL parameters: `?tab=`, `?priority=`, `?finding=`.

1. **Header:** site `h1`; facts Audited (date, time), Page (Homepage), Took (mm:ss). Quiet actions: "Download report" (goes to the Files tab) and "Run again".
2. **Summary band** between two hairlines, in a 4/8 column split.
   - Left, the **score**: `57` at 48px, "/100" muted, the rating word below ("Moderate"). Then a short definition list: Test readiness (verdict plus why), Baseline (Confirmed/Assumed), Findings (count, how many critical).
   - Right, the **category bars** in a grid: Category | bar | Score | Weight. Bars are 12px tall, neutral ink, on a `--color-paper-3` track, starting at zero. A foot note says "Scores out of 100. Bars start at zero."
   - A dropped category (scoring.md: no form, or an agent failed) stays in the list as a dashed empty track with "None" and 0%. The note says why it was dropped and that the other weights were rescaled. The weights shown are the ones the file used.
3. **Tabs** (an underlined row, scrolls sideways on a phone): Findings (default), Screenshots, Tracking, Speed, Files. The active tab lives in `?tab=`.
4. **Findings tab: the ledger.**
   - Priority filter as links: All, Critical, High, Medium, Low, each with its count. Kept in `?priority=`. The active one is ink-filled.
   - Left (7/12): findings table with columns Priority tag | Finding (title plus ID in mono) | Category | Effort. Sorted Critical, High, Medium, Low, then by ID. The selected row has a 2px deep-coral inset and a tinted background.
   - Right (5/12): **finding detail**, a cotton card that sticks below the top bar. It shows: tag and ID; title; Problem; Evidence (text, then the `evidence_image` screenshot from the audit folder via the files route, with a caption); Why it costs sales; Fix; and a footer with Category, Effort and Skeptic verdict. The selection lives in `?finding=`; with none, the first visible finding is shown.
   - The filter has no matches: "No <priority> findings" with a "Show all findings" link.
   - The finding has no `evidence_image`, or the file is missing: the frame is replaced by one muted line saying there is no screenshot and the evidence text is all there is.
5. **Screenshots tab:** "Homepage as captured". Desktop capture (3/4 width) and phone capture (1/4) side by side, from `pages/home/desktop.png` and `mobile.png`, with captions. A missing file becomes a state panel naming the file. Click opens the full-length capture (`mobile-full.png` when present) in a new tab. A modal is the last resort, so none is used.
6. **Tracking tab:** "What fires on the homepage".
   - Left: table of Tool | ID from `tracking.tools`, then the note "The audit sees which tags load, not the numbers behind them."
   - Right: Issues and "Access to ask for" lists.
   - `has_analytics: false` turns the left side into a state panel: "No analytics found on the homepage". It is also a Critical finding in the ledger.
7. **Speed tab:** "Homepage speed, one lab run". A stat row of Largest contentful paint, Layout shift, Total blocking time and Real-user data, each with its unit. Any value that is absent prints "Not measured" or "Not available", never 0. A note says lab figures vary between runs.
8. **Files tab:** a list of `FULL-AUDIT.md`, `ACTION-PLAN.md` and `findings.json`, each with a line on what it is and a quiet "Download" button (served by the files route with `Content-Disposition: attachment`). A missing file shows "Not written" in place of the button.
9. **Gaps panel** (a tinted well, always below the tabs when `report.gaps` is non-empty): "What this audit could not check". It always includes homepage-only, lab-only speed and an assumed baseline when it applies, plus every gap from the reader. It is never hidden behind a tab, because it is the honesty line of the report.

Report region states:

| State | Treatment |
|---|---|
| loading | Skeleton score block and skeleton bars; status text for screen readers |
| full | As above |
| partial | Missing category shown dashed, with the reason and rescaled weights; missing screenshots shown as state panels; gaps list extended |
| empty (`findings: []`) | "No findings in this report", saying this usually means the analysis stopped early, not a perfect page, with "Run again" |
| error (`readReport` throws, e.g. malformed JSON) | "This report could not be read", the parser message in the mono block, a download link for FULL-AUDIT.md if it exists, and "Run again" |
| `score: null` | Score block shows "No score" with the reason from gaps; bars still render whatever categories exist |

### 5. Empty: first run

The app's empty state is the Home screen with the history region in `empty` (`home.html?state=empty`). There is no separate onboarding screen. The form is already the one action that fills the screen.

## Components (for Tasks 7 and 8)

| Component | Notes |
|---|---|
| `TopBar` | Sticky, 56px tall, hairline below. Wordmark links home. The right slot shows a `RunningLink` (polls `GET /api/audits`, shows the running job) or "All audits" |
| `AuditForm` | URL input, details holding two number inputs, submit. All eight control states (default, hover, focus, active, disabled, loading, error, success). Inputs `type="url"` and `inputmode="numeric"`/`"decimal"`, `autocomplete="off"` on the numbers |
| `History` | Table that restacks on phones. Loading, empty, error, full |
| `Progress` | Step list plus failure panel. Polls every 3 s. Elapsed ticks client-side |
| `ScoreSummary` | Score figure, rating, readiness facts |
| `Categories` | Bar grid with missing-category handling and a weights note |
| `Findings` | Filter links, table, selection in the URL. Renders every field as text, never `dangerouslySetInnerHTML` |
| `FindingDetail` | Cotton card. Evidence image through the files route with `width`/`height` and `loading="lazy"`. Missing-image line |
| `Screenshots`, `Tracking`, `Speed` | As above. Each has its own missing-data line |
| `Files` | Download list |
| `StatePanel` | Shared empty/error panel: title, one or two lines, an optional mono message block, actions. The error variant uses `role="alert"` and an error-coloured title |
| `Tag` | Outlined 4px-radius tag for priority and status. Text always present |
| `Skeleton` | Static blocks, no shimmer |

Buttons: `.btn` (ink primary, one per screen), `.btn--quiet` (cotton secondary), `.link` (text). Every interactive element has an instant `:focus-visible` ring (`--color-focus`, 2px, offset 2px; inset on inputs), a hover inside `@media (hover: hover)`, an active press, and the three disabled cues (opacity, `cursor: not-allowed`, native attribute).

## Responsive behaviour

Breakpoints are 60rem (layout) and 40rem (type and density), in rem.

| Width | Behaviour |
|---|---|
| ≥ 60rem | Summary in a 4/8 split. Ledger is the table plus a sticky detail card. Screenshots side by side. Tracking in two columns. Speed stats in a row of four |
| < 60rem | Summary stacks (score above bars). Ledger becomes **drill-in**: the list alone, and tapping a finding shows its detail in place of the list, with "Back to findings" (the `?finding=` URL works for the back button). Screenshots and tracking stack. Speed stats go to two columns |
| < 40rem | 16px gutters. URL input and button stack. Tables restack each row as a labelled block: History shows site and date on line 1, status and score on line 2; Findings shows the tag and effort, then the full-width title, then the category. Bars tighten to 6.25rem labels. Speed stats go to one column. Tabs and the filter scroll or wrap; no label wraps inside a button |

No horizontal scroll from 320 to 1920. Checked at 375 and 1280 by script (below); the render tier also checked 320, 1024, 1440 and 1920.

## Accessibility

- Skip link, landmarks, heading levels that step one at a time.
- `role="status"` for the running link and Analysis progress line; `role="alert"` for failure panels.
- Tabs are links with `aria-selected`, since the state is in the URL.
- The bar grid has table roles, and each bar is backed by its number.
- Contrast passed the render tier. Body ink on paper is about 15:1. Muted text on paper is above 4.5:1. The focus ring and field edges are above 3:1.

## Data mapping (from `lib/types.ts` and findings.json)

| UI | Source |
|---|---|
| Score, rating | `Report.score`, `Report.rating` (rating bands from `skills/cro/references/scoring.md`) |
| Bars | `Report.categories[]` (`name`, `score`). **Weights are not in the `Report` type today**: see open questions |
| Readiness, baseline | findings.json `readiness` (not in `Report` yet: see open questions) |
| Findings ledger | `Report.findings[]`: `id, title, priority, category, effort, problem, evidence, evidence_image, why_it_costs_sales, fix`. Skeptic column from `skeptic_verdict` (not in `Finding` yet) |
| Tracking | `Report.tracking` (`has_analytics`, `tools`, `issues`, `access_requests`) |
| Speed | `Report.speed` (from `pages/home/speed.json`: LCP, CLS, TBT; field data when present) |
| Gaps | `Report.gaps` plus the reader's own (missing files, dropped categories) |
| Steps | `Job.step`, `Job.createdAt`, `Job.error`; per-step durations need timestamps (see open questions) |

## Verification done for this plan

- **Hallmark sloplint**, app scope, genre modern-minimal. Run from the cloned skill in the scratchpad; nothing was installed globally. The static tier was run on these files; the render tier (`--render`) on a scratchpad copy, using `puppeteer-core` installed locally in the scratchpad and the system Chrome.
  - Result: `0 FAIL, 0 WARN, 6 WAIVED, 2 ANSWERED, 1 DISMISSED`.
  - Waived 49b: finding titles are full sentences in table cells and may wrap to two lines.
  - Answered F4: the cotton secondary is Coral's lighter card, not a second ink fill.
  - Dismissed F4 on home: "Run audit" and "Starting" are one button in two states.
  - Dismissed F25: on phones the finding detail is one tap away (drill-in).
- **Screenshots** of every state at 375 and 1280 px (44 full-page captures) with a scratchpad puppeteer script. Checks: no horizontal overflow, no element past the viewport, and General Sans plus Geist Mono actually loaded. Problems found and fixed: a grid track wider than the phone, a clipped weight column, findings rows overflowing on phones, the busy state marking a valid address as invalid, and an error title wrapping too early.
- **Not run:** Hallmark's finish review in fresh context (it needs a reviewer subagent, which this headless run did not start). No dark mode was checked (out of scope). No real report data was rendered (the mockups use sample data only).

## Open questions for the owner

1. **Weights and readiness in `Report`.** The bars show weight and the summary shows the readiness verdict, but `Report` has neither. Proposal: add `categories[].weight`, `readiness: {verdict, baseline}` and `Finding.skeptic_verdict` (all present in findings.json per cro-audit Step 7).
2. **Per-step durations.** `Job` has only `createdAt` and `step`. Showing "Done 0:38" per step needs `stepStartedAt` timestamps (or a `steps: {name, startedAt, endedAt}[]` log). Without it, the progress screen shows only total elapsed time.
3. **Cancel.** Neither the spec nor the plan has a cancel action for a running audit. The mockup has none. Should there be one (it would need to kill the child process and mark the job failed)?
4. **Run again after an analysis failure:** start from scratch, or reuse the captured files and resume at Analysis? The copy currently promises neither.
5. **Shape of `speed`.** `Report.speed` is `unknown`. The design assumes `speed.json`'s lab LCP/CLS/TBT plus optional CrUX field data. Please confirm the keys before Task 6.
6. **Delete an audit.** Not in scope. If added later, use undo rather than a confirm dialog, per the rule that reversible actions take undo.
7. **Fonts.** OK to vendor General Sans (ITF Free Font License) and Geist Mono (OFL) into `dashboard/public/fonts/`, so the local app makes no third-party requests?
8. **Hallmark install.** Task 0 says `npx skills add nutlope/hallmark` at project level. This run used a scratchpad clone and wrote no `.hallmark/` folder or log entry to the repo. Decide whether Task 1 should install it, so `theme.mjs log` and the edit-time hook run in the repo.
