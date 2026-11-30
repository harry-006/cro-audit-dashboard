# Local CRO Audit Dashboard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Enter a URL on a local web app and read the CRO audit in a clean dashboard.

**Architecture:** A Next.js app in `dashboard/` runs the existing Python scripts, then headless Claude Code for analysis. Each audit is a folder on disk; there is no database.

**Tech Stack:** Next.js (App Router), TypeScript, plain CSS tokens, Vitest, existing Python scripts, Claude Code CLI.

**Spec:** `docs/superpowers/specs/2026-11-30-audit-dashboard-design.md`

**UI reference:** `dashboard/design/DESIGN-PLAN.md`, `tokens.css`, `app.css` and the three mockups.
**Proven command:** `dashboard/spike/run-analysis.sh` and `NOTES.md`.

## Global Constraints
- Server binds to `127.0.0.1` only.
- Child processes use argument arrays, never a shell string.
- The Claude child env is an allowlist (`HOME USER LOGNAME PATH LANG TMPDIR`) plus `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1` and `CLAUDE_CODE_DISABLE_BACKGROUND_TASKS=1`.
- Claude runs with `--model sonnet --restricted --strict-mcp-config --setting-sources "" --permission-mode acceptEdits --permission-prompts none --no-session-persistence`.
- The plugin folder is a staged copy of `agents/` outside the audit folder; the audit folder gets `refs/` (skill and reference files).
- Claude tools: `Read, Write, Edit, Glob, Grep, Agent`. No Bash, no WebFetch.
- One running audit at a time. No MiroFish.
- UI follows Hallmark app-screen rules: tokens only, one accent, no invented figures.
- Do not change files under `skills/` or `agents/`.

## Review Focus
- Private or non-http URL (`localhost`, `192.168.x.x`, `file://`): rejected before any script runs (Task 2).
- Bot wall (`capture.py` exit 3): audit fails with "site blocked the capture", no report (Task 3).
- Subscription limit or logged-out CLI: failed state with the CLI message, retry possible (Task 4).
- App restarted mid-audit: job shows failed, not running forever (Task 2).
- Missing categories or screenshot: report renders and says what is missing (Task 6).
- Account email appearing in a report: flagged before display or download (Task 6).

## Types (`dashboard/lib/types.ts`)
- `Step = 'queued'|'crawl'|'capture'|'tracking'|'analysis'|'validate'|'done'|'failed'`
- `Job = {id: string; url: string; createdAt: string; step: Step; error?: string; conversions?: number; cvr?: number}`
- `Report = {score: number|null; rating: string|null; categories: {name: string; score: number; weight: number}[]; readiness: {verdict: string; baseline: string}; findings: Finding[]; tracking: Tracking; speed: unknown; gaps: string[]}` (weights from `scoring.md`, rescaled for missing categories)
- `Finding = {id; title; priority; page; category; problem; evidence; evidence_image; why_it_costs_sales; fix; effort; skeptic_verdict: string; sources: string[]}` (others strings; `evidence_image` may be empty)
- `Tracking = {has_analytics: boolean; tools: {vendor: string; ids: string[]}[]; issues: {severity; page; issue; detail}[]; access_requests: string[]}`

---

### Task 0: Tooling and headless spike
Proves the riskiest part before any UI.
**Files:** Create `dashboard/spike/NOTES.md`
- [ ] (Pending, optional, owner runs it) `/plugin install superpowers@claude-plugins-official`; `npx skills add nutlope/hallmark`
- [x] Run `skills/cro/scripts/cro-py doctor.py`; expected: all checks pass
- [x] Capture one real site with `capture.py`
- [x] Run `claude -p` over that folder with `--plugin-dir`, `--tools`, `--permission-mode`, `--strict-mcp-config`, `--setting-sources`, `--output-format stream-json`, without `--bare`
- [x] Verify: subscription auth used, the `cro-*` agents run, Bash is unavailable, writes stay in the audit folder, the three output files exist
- [x] Record exact command, duration and plan usage in `NOTES.md`; stop and review with the owner

### Task 1: App scaffold and design tokens
**Files:** Create `dashboard/` (Next.js), `dashboard/styles/tokens.css`, `dashboard/app/layout.tsx`, `dashboard/lib/types.ts`
**Produces:** the types above; CSS tokens used by every screen
- [x] Scaffold with TypeScript and Vitest; dev script uses `-H 127.0.0.1`
- [x] Copy `dashboard/design/tokens.css` and `base.css` (Coral theme); self-host the fonts if their licences allow
- [x] Verify `npm run build` passes; commit

### Task 2: URL validation and job store
**Files:** Create `dashboard/lib/url.ts`, `dashboard/lib/jobs.ts`; tests in `dashboard/tests/`
**Produces:** `parseTarget(input: string): Promise<URL>`; `createJob(url, opts): Promise<Job>`, `getJob(id)`, `listJobs()`, `updateJob(id, patch)`, `recoverStale()`. Data in `dashboard/data/audits/<id>/job.json` (gitignored).
- [x] Failing tests: `adds https to bare domain`; `rejects file, localhost, private IP, name resolving to private IP`; `rejects id with path characters`; `marks running job failed after restart`; `refuses second running job`
- [x] Implement; tests pass; commit

### Task 3: Script pipeline
**Files:** Create `dashboard/lib/scripts.ts`, test `dashboard/tests/scripts.test.ts`
**Consumes:** `Job`, `updateJob`
**Produces:** `collect(job: Job, dir: string): Promise<void>` writing `crawl.json`, `pages/home/*`, `tracking.json`, `TRACKING.md`, `readiness.txt`
- [x] Failing tests with a fake runner: `passes URL as one argument`; `exit 3 fails as blocked`; `timeout fails the job`; `without numbers writes ASSUMED and NOT_TESTABLE`; `passes PAGESPEED_API_KEY to scripts only`
- [ ] OPEN: browser paths do not block redirects to private addresses (checked, gap confirmed). Proposed fix: filtering proxy in `netenv.launch_chromium`; needs owner approval because it changes `skills/`. PAUSED by owner: unverified work is in `git stash`
- [x] Implement (`--conversions N --cvr X` when both given; per-script timeout 300 s); tests pass; commit

### Task 4: Claude analysis runner
**Files:** Create `dashboard/lib/claude.ts`, `dashboard/lib/prompt.md`, `dashboard/lib/run.ts`; tests
**Consumes:** `collect`, the command proven in Task 0
**Produces:** `analyze(dir: string, onProgress: (msg: string) => void): Promise<void>`; `runAudit(id: string): Promise<void>`
- [x] Start from `dashboard/spike/prompt.md`, which pins the JSON shape; it `cro-audit` Steps 4–7 at quick depth, forbids questions, requests an unbranded report
- [x] Failing tests with a fake CLI: `child env holds only allowlisted keys`; `stages plugin and refs`; `uses the last result event`; `reports plan limit from rate_limit_event`; `surfaces CLI error text`; `fails when findings.json missing`; `repairs once when validation fails`; `stops after 30 minutes`
- [x] Implement; tests pass; commit
- [x] Replace the placeholder in `dashboard/lib/start.ts` with `runAudit`

### Task 5: API routes
**Files:** Create `dashboard/app/api/audits/route.ts`, `.../[id]/route.ts`, `.../[id]/files/[...path]/route.ts`; tests
**Produces:** `POST /api/audits` → `201 {id}` / `400` / `409`; `GET /api/audits` → `Job[]`; `GET /api/audits/:id` → `{job, report?}`
- [x] Failing tests: status codes above; `blocks path traversal`; `rejects foreign Origin`
- [x] Implement; tests pass; commit

### Task 6: Report reader
**Files:** Create `dashboard/lib/report.ts`, test with fixtures
**Produces:** `readReport(dir: string): Promise<Report>`
- [x] Failing tests: `reads full audit`; `missing categories gives empty list and a gap`; `malformed JSON raises a readable error`; `rejects findings with wrong shape`; `flags an email address in output`; `reads speed and gaps from capture files`
- [x] Implement; tests pass; commit

### Task 7: Home and progress screens
**Files:** Create `dashboard/app/page.tsx`, `dashboard/app/audits/[id]/page.tsx`, `dashboard/components/{AuditForm,History,Progress}.tsx`
**Consumes:** Task 5 routes
- [x] Build with Hallmark, including loading, empty, error and full states; poll every 3 s
- [x] Verify in a browser at 375 px and 1280 px; commit
- [x] Render `ReportView` / `ReportSkeleton` for done and loading audits; wire `onRunAgain`; move the shared primitives out of `styles/report.css`

### Task 8: Report dashboard
**Files:** Create `dashboard/components/{ScoreSummary,Categories,Findings,FindingDetail,Screenshots,Tracking,Speed}.tsx`
**Consumes:** `Report`
- [x] Follow the mockup; label tracking issues "raw inventory, not reviewed"; priority filter in the URL; render all audit text as text, never raw HTML
- [x] Run Hallmark `sloplint.mjs --scope app --render`; fix every FAIL
- [x] Verify with a fixture and one partial fixture; commit
- [x] Show email flags (stronger warning when `onSite` is false), including in the unreadable-report state; offer only files the API serves; skip duplicate gap lines

### Task 9: End-to-end check and README
**Files:** Create `dashboard/README.md`, `dashboard/.env.example`
- [ ] Test logged-out, plan-limit and blocked-capture failures
- [ ] Audit three real sites (SaaS, store, local service); record time and plan usage
- [ ] Check each report's top 5 findings against the screenshots
- [ ] Document setup and start command; run all tests; commit

## Decisions (proposed, owner may change)
- No cancel button and no per-step durations in this version.
- "Run again" starts from scratch.
