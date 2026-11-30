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
npm run fonts                          # downloads the two typefaces
../skills/cro/scripts/cro-py doctor.py # builds the Python env and headless browser
cp .env.example .env                   # optional: add a PageSpeed key
```

## Start

Run it from this folder:

```bash
npm run dev          # or: npm run build && npm start
```

Open http://127.0.0.1:3000. Run only one copy at a time.

## Good to know

- One audit runs at a time and uses your Claude plan allowance. The two real test runs took
  about 6 to 7 minutes.
- Only the homepage is audited.
- Audits are saved in `data/audits/`.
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
