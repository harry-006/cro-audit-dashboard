# Task 0 spike: headless audit on the subscription login

Run on 2026-11-30, macOS, Claude Code 2.1.332. **Result: it works.** One full
analysis run was used (of 3 allowed); it passed validation with no repair pass.

## Pending

- Skill installs from Task 0 were **not done**: `superpowers@claude-plugins-official`
  and `npx skills add nutlope/hallmark`. No Claude Code settings were changed and
  no plugin was installed.

## Files

| Path (in `dashboard/spike/`) | What | In git |
|---|---|---|
| `run-analysis.sh` | The exact runner used (`./run-analysis.sh <log-name>`) | yes |
| `prompt.md` | The analysis prompt, sent on stdin | yes |
| `run/` | Audit folder: inputs, `refs/`, findings, deliverables | ignored |
| `logs/` | stream-json logs, probe script and prompts, input hashes | ignored |
| `plugin/` | Staged plugin folder, rebuilt by the runner | ignored |

## Setup and capture

| Step | Command (from repo root) | Result |
|---|---|---|
| Doctor | `PYTHONDONTWRITEBYTECODE=1 skills/cro/scripts/cro-py doctor.py` | `DOCTOR OK`, exit 0, 27 s with first-run setup |
| Capture | `cro-py capture.py https://valentinyeo.com dashboard/spike/run/pages/home` | exit 0, 36 s, 1 gap |
| Tracking | `cro-py tracking_audit.py https://valentinyeo.com --out run/tracking.json --md run/TRACKING.md` | exit 0, 9 s |

- Doctor warning, verbatim: `WARN PageSpeed API HTTP 429: speed checks fall back to a local browser run (no real-user data). Fix: set PAGESPEED_API_KEY (free key from Google Cloud).`
- Capture gap, verbatim: `PageSpeed API unavailable: lab-only local measurement, no real-user data`
- Doctor also printed urllib3's `NotOpenSSLWarning` (venv uses system Python 3.9.6, LibreSSL 2.8.3).
- The venv is `skills/cro/.venv` (self-ignored by git).
- `readiness.txt` was written by hand (no numbers: `ASSUMED`, `NOT_TESTABLE`).
  `crawl_site.py` and `test_readiness.py` were not run.

## Exact command

`SPIKE` = `<repo>/dashboard/spike`, working directory `$SPIKE/run`.

```bash
perl -e 'alarm shift @ARGV; exec @ARGV' 1800 \
env -i HOME="$HOME" USER="$USER" LOGNAME="$USER" PATH="$PATH" LANG=en_US.UTF-8 TMPDIR="${TMPDIR:-/tmp}" \
    CLAUDE_CODE_DISABLE_AUTO_MEMORY=1 CLAUDE_CODE_DISABLE_BACKGROUND_TASKS=1 \
    claude -p \
    --model sonnet \
    --plugin-dir "$SPIKE/plugin" \
    --tools "Read,Write,Edit,Glob,Grep,Agent" \
    --restricted \
    --strict-mcp-config \
    --setting-sources "" \
    --permission-mode acceptEdits \
    --permission-prompts none \
    --no-session-persistence \
    --forward-subagent-text \
    --output-format stream-json --verbose \
    < "$SPIKE/prompt.md" > "$SPIKE/logs/analysis1.jsonl" 2> "$SPIKE/logs/analysis1.err"
```

No `--bare`, no `bypassPermissions`. `--tools` is variadic, so the prompt goes on stdin.
The 30-minute alarm was not triggered, so the timeout itself is untested.

## Checks (run `analysis1`)

| Check | Result | Evidence |
|---|---|---|
| Subscription login used | PASS | init: `apiKeySource: "none"`; `rate_limit_event`: `rateLimitType: "five_hour"`, `isUsingOverage: false`; `claude auth status`: `claude.ai`, `pro`. `ANTHROPIC_API_KEY` cannot reach the child (`env -i`) |
| `cro-*` agents ran | PASS | 7 spawned, 7 completed, 0 failed: ux, copy, trust, visual, performance, tracking (parallel), then skeptic |
| Bash unavailable | PASS | init tools: `Task, Edit, Glob, Grep, Read, Write` (`Task` is the Agent tool). No Bash call by any agent. Probes: no shell in the main thread or a `general-purpose` subagent; `web-fetch` agent refused |
| No WebFetch / MCP | PASS | `mcp_servers: []`; web search and fetch counts 0 |
| Isolation from user setup | PASS | Only `cro` (staged) and built-in plugins; no user agents or skills; no `memory_paths`. Probe: no project `pstack` rules or CLAUDE.md in context |
| Model writes stay in the run folder | PASS | 12 Write calls, all inside `run/`; 0 permission denials; captured input hashes unchanged |
| Outside access is blocked | PASS | Probes: Write, Read, Glob, Grep outside `run/` denied in the main thread, Write also in a subagent; `run/.claude/settings.json` write denied |
| `FULL-AUDIT.md` | PASS | exists, 14.8 KB |
| `ACTION-PLAN.md` | PASS | exists |
| `findings.json` | PASS | valid JSON, matches the pinned shape |
| `validate_report.py` | PASS | `PASS: <repo>/dashboard/spike/run` |

The CLI itself writes outside the run folder: `~/.claude.json` and its backups,
`~/.claude/plugins/store/cc-plugin-agents-md_*.json`, and seven subagent
`*.meta.json` files under `~/.claude/projects/<run-folder-slug>/`, despite
`--no-session-persistence`. The file check covered `~` except
`~/Library` and `node_modules`; other changes seen there came from other work
running at the same time (`dashboard/design/`, npm).

## Duration and usage

- Wall time 354 s (`duration_ms` 352868). Lens agents 55-75 s in parallel,
  skeptic 119 s, then about 2 minutes writing the three deliverables.
- 29 orchestrator turns. Model `claude-sonnet-5-5`.
- Tokens, all agents (`modelUsage`): input 110; output 97,426 (thinking 24,479);
  cache read 1,019,516; cache write 414,584.
- `total_cost_usd` 2.23 is a list-price equivalent, not a charge.
- Plan windows: five-hour 12% -> 38%, seven-day 14% -> 16%. Other sessions used
  the same account during the run, so this is an upper bound. Roughly three
  quick audits per five-hour window on Pro if it was all this run.
- Probes (haiku, 4 small runs) are extra and small.

## Output

Score 73, `Strong`. 27 candidates; skeptic: 6 confirmed, 15 downgraded, 3 reworded,
3 rejected; 24 findings (0 Critical, 2 High, 9 Medium, 13 Low). Report is
unbranded. Finding quality was not checked against the screenshots (Task 9).

### `findings.json` shape

The prompt pinned this shape (the skill only lists field names), and the run followed it.

| Field | Type | Seen |
|---|---|---|
| `site`, `date`, `business_type`, `rating` | string | |
| `score` | int | 73 |
| `categories` | `{name: string, score: int}[]` | UX, Copy, Trust, Visual, Performance, Tracking. Forms omitted (no form). No weights |
| `readiness` | `{baseline: string, verdict: string}` | `ASSUMED`, `NOT_TESTABLE` |
| `strengths` | `string[]` | 5 |
| `personas` | array | empty |
| `findings[]` | object, same 14 keys on all 24 | below |
| `findings[].id, title, problem, evidence, why_it_costs_sales, fix` | string | ids have gaps and are not in order (`F-17` before `F-13`) |
| `findings[].priority` | string | `High`, `Medium`, `Low` (`Critical` allowed) |
| `findings[].effort` | string | `Easy`, `Medium` (`Hard` allowed) |
| `findings[].category` | string | matches category names |
| `findings[].page` | string | folder name `home`, not a URL |
| `findings[].evidence_image` | string | path relative to the run folder; `""` on 4 of 24; all non-empty paths exist |
| `findings[].sources` | `string[]` | agent names |
| `findings[].skeptic_verdict` | string | `CONFIRMED`, `DOWNGRADE`, `REWORD` |
| `findings[].published_tests` | array | empty |
| `tracking.has_analytics` | bool | |
| `tracking.tools` | `{vendor: string, ids: string[]}[]` | `ids` empty on all 3 |
| `tracking.issues` | `{severity, page, issue, detail}[]` (strings) | copied exactly from `tracking.json` |
| `tracking.access_requests` | `string[]` | copied exactly |

There is no speed or gaps field.

## Problems found, and plan changes needed

1. **The audit folder must not be inside `--plugin-dir`.** With `--plugin-dir` at
   the repo root, a write inside the run folder was denied, verbatim:
   `Claude requested permissions to edit <repo>/dashboard/spike/run/probe-inside.txt which is a sensitive file.`
   The same write succeeded without a plugin, and with a staged plugin folder
   (`.claude-plugin/plugin.json` + a copy of `agents/`). `dashboard/data/audits/`
   is inside the repo, so Task 4 needs the staged folder.
2. **Add `--restricted`.** It confines file tools to the working directory. As a
   result the runner must copy the method into the audit folder (`refs/`: seven
   reference files and `cro-audit/SKILL.md`); the agents' `~/.claude/...` paths
   do not resolve. No `--add-dir`, which would also open the repo to writes.
3. **Set `CLAUDE_CODE_DISABLE_BACKGROUND_TASKS=1`.** Without it a subagent ran in
   the background and the stream held two `result` events, the first before the
   agent finished. With it: one. The runner should still read the last `result`
   and wait for process exit.
4. **Build the child env from an allowlist.** Removing only `ANTHROPIC_API_KEY`
   would pass on `CLAUDE_CODE_*` variables when the app is started from a Claude
   session. Update the Task 4 test.
5. **Pin the `findings.json` schema in `prompt.md`** and validate it in code;
   `validate_report.py` does not check that file. `Finding` is not all strings:
   add `sources: string[]`, `skeptic_verdict`, `published_tests`. `Report.speed`
   and `Report.gaps` must come from `pages/home/speed.json`, `gaps.txt` and the
   report's "Gaps in this audit" section.
6. **`tracking.issues` includes items the skeptic rejected** (duplicate Fathom
   load, testing tool), shown here as `high` and `medium`. The dashboard must label
   this as raw inventory, or findings must override it. The Tracking score (40) is
   also set before the skeptic review.
7. **The runner owns everything that needs a shell:** crawl, capture, tracking,
   `readiness.txt`, validation. The agent definitions list Bash but receive none.
   `prompt.md` skips Steps 8 and 9.
8. **Plan usage is the main limit.** Pin the model (`sonnet` here; the default was
   not tested), read `rate_limit_event`, and show a clear failure at the limit.
9. **Account email.** In a probe the model answered that its context holds an email
   address (self-report; presumably added by the CLI for the logged-in account).
   The account address was not found in any output. Consider checking for it in
   the validate step before a report is shared.

## Not tested

Logged-out or rate-limited CLI messages, a blocked capture (exit 3), the repair
pass, the 30-minute timeout, and multi-run variance (one audit, one site).
