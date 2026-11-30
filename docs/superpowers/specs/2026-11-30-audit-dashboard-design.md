# Local CRO audit dashboard: design (draft, awaiting approval)

## Intent
Enter a website URL, get a CRO audit in a clean, minimal, professional dashboard.
Runs on one Mac, using the owner's own Claude Code subscription login.

## Goals
- One field (URL), one button, visible progress, readable report.
- Audit of the homepage: UX, forms, copy, trust, visual, speed, tracking, skeptic check.
- Past audits stay listed and can be reopened.

## Non-goals (this phase)
MiroFish, Vercel, HubSpot, email delivery, user accounts, public access,
multi-page audits, persona and synthetic visitors.

## Constraints
- Local only: the server binds to 127.0.0.1.
- Subscription login only. The runner removes `ANTHROPIC_API_KEY` from the child process.
- A public lead magnet must not run on a personal subscription. It needs an API key.
  The runner is the only module that knows how Claude is called, so it can be swapped.
- Audited pages are untrusted. Claude gets no Bash and no web access; scripts run first.
- No invented figures. Missing data shows as missing.
- One audit at a time.

## Approaches
| Approach | Trade-off |
|---|---|
| A. Local Next.js app that runs the scripts, then `claude -p` (chosen, pending approval) | Simple, uses the subscription, local only |
| B. Vercel UI with a worker on the Mac | Shareable UI, but needs a queue and exposes the Mac |
| C. Hosted worker with an API key | Right for the public launch, costs per audit |

## Pipeline
1. Validate URL.
2. `crawl_site.py`, `capture.py` (homepage), `tracking_audit.py`, `test_readiness.py` if numbers given.
3. `claude -p` runs the lens agents and skeptic over the captured files and writes
   `FULL-AUDIT.md`, `ACTION-PLAN.md`, `findings.json`.
4. `validate_report.py`; one repair pass if it fails.

No traffic numbers given: verdict is NOT_TESTABLE, baseline ASSUMED, shown as such.

## Screens (Hallmark app-screen rules, modern-minimal)
- **Home:** URL field, optional monthly conversions and conversion rate, audit history table.
- **Audit, running:** step list with the current step and elapsed time.
- **Audit, done:** overall score; category scores as horizontal bars; findings table
  filtered by priority (filter kept in the URL); finding detail with evidence screenshot
  and fix; screenshots; tracking; speed; download of the Markdown files.
- Every data region has loading, empty, error and full states.
- Top bar only. One accent colour. Tabular numerals. Light theme first.
