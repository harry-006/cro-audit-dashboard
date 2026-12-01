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

One shared password. `.env` stores only its hash. To change it, run `npm run set-password` (type
your own, 12 characters or more) or `npm run set-password -- --generate`, then restart the app.
Sessions last 12 hours. Five wrong attempts lock sign-in for 15 minutes for everyone.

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

## Good to know

- One audit runs at a time and uses your Claude plan allowance. The two real test runs took
  about 6 to 7 minutes.
- Only the homepage is audited.
- Audits are saved in `data/audits/`, including each contact's name and email (`job.json`).
- If the app crashes during the analysis, a `claude` process may keep running. Check with
  `pgrep -fl "claude -p"`.
- `ANTHROPIC_API_KEY` is not passed to Claude: the app uses your login. That is for your own use.
  A public service needs an API key and changes to `lib/claude.ts`.

## Known security gap

A website being audited can redirect the capture browser to an address on your computer or local
network, and that content can end up in the report. Audit only sites you trust. Do not offer this
as a public service until it is fixed.

## Tests

```bash
npm test && npm run typecheck
```
