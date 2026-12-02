# CRO audit dashboard

Enter a website address and read a conversion audit of its homepage. Runs on your own computer
and uses your Claude Code login. This is a Next.js (React, TypeScript) app on Node.js that calls
the Python capture scripts in `../skills/` and the `claude` command.

## You need

- Node.js 20.9 or later, Python 3.9 or later
- Claude Code, installed and logged in (`claude`, then `/login`)

## Set up once

```bash
npm install
../skills/cro/scripts/cro-py doctor.py # builds the Python env and headless browser
cp .env.example .env                   # optional: add a PageSpeed key
npm run set-password                   # required: nobody can sign in without one
```

## Start

Run it from this folder:

```bash
npm run dev          # or: npm run build && npm start
```

Open http://127.0.0.1:3000. Run only one copy at a time.

## Sign-in

**The shared password is currently switched off** (set `REQUIRE_PASSWORD=true` to turn it back on); access is limited by `ALLOWED_IPS` alone. The rest of this section applies when it is on.

One shared password. `.env` stores only its hash. To change it, run `npm run set-password` (type
your own, 12 characters or more) or `npm run set-password -- --generate`, then restart the app.
Sessions last 12 hours.

**Wrong passwords.** Five wrong attempts in 15 minutes lock sign-in for that visitor only on
Railway (when `RAILWAY_PUBLIC_DOMAIN` is set), where the edge writes the visitor's address into
`X-Real-IP`; an IPv6 visitor is counted by `/64`. Anywhere else, or without a usable address, no
header is trusted and everyone shares one count. The counts are held in memory, for at most 10,000
visitors, and a restart clears them. At most two passwords are checked at once, with 50 waiting;
beyond that the answer is "busy, try again" and no attempt is counted. After 20 wrong passwords
from everyone together within 15 minutes, every answer to a password takes 2 seconds longer.

**Log out** ends that session for every copy of its cookie. Signed-out sessions are listed in
`revoked-sessions.json` beside the audits folder (`data/`, or the parent of `CRO_DATA_DIR`) until
they would have expired. If that file cannot be read or is damaged, nobody can sign in. To
recover, delete it and also run `npm run set-password` (or change `SESSION_SECRET`), because
deleting it alone brings signed-out cookies back to life. If a sign-out cannot be saved (a full
disk, for example), the session is refused only until the next restart and the server logs it.

## Sample mode (default)

Submitting the form saves the name, email and website, shows the progress steps and then a copy of
the newest real report, labelled as sample data. No page is captured and Claude is not called. It
needs one finished audit in `data/audits/`. Set `AUDIT_MODE=live` in `.env` for real audits.

## Client PDF

**Download PDF** on a finished report makes an A4 report that can be sent to the client: cover,
summary with the bottom line and next step, scores out of 100 and out of 10, fixes in priority
order, every finding with its screenshot, the proposed changes or experiment plan, how to check
results with low traffic, speed, tracking and what could not be checked. It leaves out reviewer
names, sceptic verdicts, the review summary and rejected claims, evidence notes, the unreviewed
tracking issues and the contact's email and traffic numbers ("Prepared for" uses the name only).
Read it before you send it: the audit's wording is printed as written, and internal sentences are
recognised only by their wording.

- A sample report is marked as a sample on every page.
- No PDF is made while the report holds an email address that was not found on the audited site.
- The text is escaped, scripts and network access are off while it is printed, and only the audit's
  own screenshots are embedded.

**Deployment:** the PDF needs Python and Chromium on the server, not only Node.js. The app runs
`../skills/cro/.venv/bin/python scripts/render_pdf.py`, so keep the `skills/` folder next to
`dashboard/`, start the app from `dashboard/` (it reads `styles/`, `public/brand/` and the fonts in
`node_modules/` at run time) and run `doctor.py` (above) on that machine. On Linux, Chromium may
also need system libraries (`python -m playwright install-deps chromium`). Hosts that run only
Node.js, such as most serverless platforms, cannot make the PDF. One PDF is made at a time, with a
60 second limit.

## Queue

Submitting an audit always succeeds. Audits wait in first-in, first-out order and start when a slot
is free. `AUDIT_CONCURRENCY` sets how many run at once (default 1; each runs Chromium and Claude).
The queue is the saved jobs in `data/audits/`: after a restart, audits still waiting start again,
and audits that were mid-run are marked failed (and the lead gets the failure email).

## Email

Set `RESEND_API_KEY`, `EMAIL_FROM` and `APP_URL` to email each lead through Resend (no extra
dependency). Three emails, each sent at most once per audit (flags in `job.json`): "we got it" on
submit, "report ready" with a link and the client PDF attached (link only if the PDF cannot be made),
and a short apology on failure with no internal error text. Names and addresses are HTML-escaped.
Without `RESEND_API_KEY` the app logs `email skipped` and carries on; email never blocks an audit.
Sample-mode audits send nothing unless `EMAIL_IN_SAMPLE=1`.

The report link is `APP_URL/audits/<id>`, which still needs the sign-in and IP allowlist. A signed
public link for leads is a later task.

## Good to know

- Audits queue and use your Claude plan allowance (see Queue). The two real test runs took
  about 6 to 7 minutes.
- Only the homepage is audited.
- Audits are saved in `data/audits/`, including each contact's name and email (`job.json`).
- If the app crashes during the analysis, a `claude` process may keep running. Check with
  `pgrep -fl "claude -p"`.
- Locally `ANTHROPIC_API_KEY` is not passed to Claude: the app uses your login, which is for your
  own use. A server sets `CLAUDE_AUTH=api-key`.

## Restrict to your IP

Set `ALLOWED_IPS` (comma separated, IPv4 or IPv6, e.g. `150.129.104.74`) in the host's settings.
Pages and every API route answer 403 to any other address; only `/api/health` stays open for the
healthcheck. On Railway the address comes from `X-Real-IP` only; if `ALLOWED_IPS` is empty,
everyone is refused. Locally the app is assumed to be reached from this computer. The password
sign-in still applies on top. There is no limit on how many audits an allowed visitor can run.

## Network protection

Browsers that open an audited site send every connection through a local filter
(`skills/cro/scripts/netguard.py`) that refuses private and local addresses, redirects and
WebSockets included. Two limits remain: behind an `HTTP_PROXY` the filter is not used (the app does
not pass proxy variables to the scripts), and the plain-HTTP fetch checks a name just before
connecting, so a DNS server that changes its answer in between is not covered.

IPv6 addresses that carry an IPv4 address (`64:ff9b::/96`, `2002::/16`, `::/96`) count as private.

## Size limits

At most 10 MB of one page or sitemap is read, counted after unpacking, and no more than 10 MB of
rendered HTML is saved. Larger responses are refused, never cut short. If the page itself is too
large the audit fails and says so; a sitemap, or a rendered page the crawl can do without, is listed
among the report's gaps. The limit is for HTML and sitemaps; it does not limit what the browser
downloads while it loads a page.

## Deploy to Railway

The `Dockerfile` at the repository root builds everything. In Railway:

1. New project, deploy from this GitHub repository, branch `main`, root directory `/`.
2. Add a volume mounted at `/app/dashboard/data`.
3. Variables: `DASHBOARD_PASSWORD_HASH` and `SESSION_SECRET` (make them with
   `npm run set-password`). For real audits also `AUDIT_MODE=live`, `CLAUDE_AUTH=api-key`,
   `ANTHROPIC_API_KEY` and, optionally, `PAGESPEED_API_KEY`.
4. Healthcheck path `/api/health`. One replica.
5. Generate a domain. Add `APP_DOMAIN=your.domain` only for a custom domain.

Without `AUDIT_MODE=live` the server shows the made-up sample report in `sample/`.

Pushing to `main` redeploys. A service with a volume is briefly offline during a redeploy, and an
audit running at that moment is marked failed.

## Tests

```bash
npm test && npm run typecheck
```
