// Shared setup for the analysis runner tests. No test may reach the real Claude CLI: every
// call names the fake one.
import { existsSync } from 'node:fs';
import { chmod, copyFile, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { runProcess, type Run } from '../../lib/scripts';

export const AUDIT = `# CRO Audit: example.com
**CRO Health Score:** 62/100 — Moderate

## Test Readiness
**Baseline:** no traffic numbers given — ASSUMED
**Verdict:** NOT_TESTABLE

## Score
| Category | Score | Weight | Weighted |
|----------|-------|--------|----------|
| UX | 62/100 | 100% | 62.0 |

## Gaps in this audit
- Only the homepage was audited.
`;

export const PLAN = `# CRO Action Plan: example.com
## High
### [H-1] Say what is sold
- **Evidence:** pages/home/page.html shows a slogan

## Research Plan
- Watch five visitors use the page.
`;

export const FINDING = {
  id: 'F-01',
  title: 'Say what is sold',
  priority: 'High',
  page: 'home',
  category: 'UX',
  problem: 'The headline is a slogan.',
  evidence: 'pages/home/page.html',
  evidence_image: '',
  why_it_costs_sales: 'Visitors cannot tell what is sold.',
  fix: 'Name the product.',
  effort: 'Easy',
  sources: ['cro-ux'],
  skeptic_verdict: 'CONFIRMED',
  published_tests: [],
};

export const findingsJson = (changes: object = {}) =>
  JSON.stringify({
    score: 62,
    rating: 'Moderate',
    categories: [{ name: 'UX', score: 62 }],
    readiness: { baseline: 'ASSUMED', verdict: 'NOT_TESTABLE' },
    findings: [FINDING],
    ...changes,
  });

export const OUTPUTS = {
  'FULL-AUDIT.md': AUDIT,
  'ACTION-PLAN.md': PLAN,
  'findings.json': findingsJson(),
};

export const success = (text = 'Score 62.') => ({
  type: 'result',
  subtype: 'success',
  is_error: false,
  result: text,
});
export const failed = (text: string, subtype = 'success') => ({
  type: 'result',
  subtype,
  is_error: true,
  result: text,
});
export const limit = (status: string, rateLimitType = 'five_hour', resetsAt = 1796035800) => ({
  type: 'rate_limit_event',
  rate_limit_info: { status, rateLimitType, resetsAt },
});

export type FakeRun = {
  files?: Record<string, string>;
  events?: unknown[];
  stderr?: string;
  exit?: number;
  hang?: boolean;
  grandchild?: boolean;
  look?: string[];
};

export const GOOD: FakeRun = { files: OUTPUTS, events: [success()] };

export type FakeCall = {
  args: string[];
  env: Record<string, string>;
  cwd: string;
  stdin: string;
  plugin: string[];
  pluginJson: string;
  refs: string[];
  seen: Record<string, string>;
};

/** Copies the fake CLI into `folder` with the runs it should play, one per call. */
export async function fakeCli(folder: string, runs: FakeRun[]) {
  const command = path.join(folder, 'fake-claude.mjs');
  await copyFile(path.join(import.meta.dirname, 'fake-claude.mjs'), command);
  await chmod(command, 0o755);
  await writeFile(path.join(folder, 'scenario.json'), JSON.stringify({ runs }));
  const calls = async (): Promise<FakeCall[]> => {
    const log = path.join(folder, 'calls.jsonl');
    if (!existsSync(log)) return [];
    return (await readFile(log, 'utf8')).split('\n').filter(Boolean).map((line) => JSON.parse(line));
  };
  return { command, calls };
}

const VALIDATOR = path.resolve(process.cwd(), '..', 'skills', 'cro', 'scripts', 'validate_report.py');

/** The real validator, run with the system Python: it needs only the standard library. */
export const validate: Run = (_file, [, folder], options) =>
  runProcess('python3', [VALIDATOR, folder], {
    ...options,
    env: { ...options.env, PATH: process.env.PATH! },
  });
