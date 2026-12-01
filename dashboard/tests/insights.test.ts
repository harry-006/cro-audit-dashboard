import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { experimentProblems, readInsights, scoresOutOfTen, type InsightInput } from '../lib/insights';
import { readReport } from '../lib/report';

const finding = (id: string, priority: string, category = 'UX') => ({
  id, title: `Title of ${id}`, priority, category,
  page: 'home', problem: '', evidence: '', evidence_image: '', why_it_costs_sales: '', fix: '', effort: '',
  skeptic_verdict: '', sources: [],
});

const input = (changes: Partial<InsightInput> = {}): InsightInput => ({
  score: 73,
  categories: [{ name: 'Tracking', score: 40, weight: 100 }],
  readiness: { verdict: 'NOT_TESTABLE', baseline: 'ASSUMED' },
  findings: [finding('F-01', 'Medium', 'Tracking'), finding('F-04', 'High'), finding('F-05', 'Critical')],
  speed: null,
  gaps: [],
  ...changes,
});

const read = (files: Record<string, string>, changes: Partial<InsightInput> = {}) =>
  readInsights(async (name) => files[name] ?? null, input(changes));

describe('bottom line and next step', () => {
  const audit = (body: string) => ({ 'FULL-AUDIT.md': `# Audit\n\n## Bottom line\n${body}\n\n## Score\nLater.\n` });

  it('takes the closing "First" sentence when nothing is labelled', async () => {
    const found = await read(audit('The **button** is hidden on a phone.\nFirst add a `sticky` bar.'));
    expect(found.bottomLine).toBe('The button is hidden on a phone. First add a sticky bar.');
    expect(found.nextStep).toEqual({ text: 'First add a sticky bar.', source: 'bottom-line' });
  });

  it('prefers a labelled next step and keeps it out of the bottom line', async () => {
    const found = await read(audit('The price is missing.\n\n**Next step:** Publish a starting price.'));
    expect(found.bottomLine).toBe('The price is missing.');
    expect(found.nextStep).toEqual({ text: 'Publish a starting price.', source: 'stated' });
  });

  it('reads a next step under its own heading', async () => {
    const found = await read({ 'ACTION-PLAN.md': '## Next steps\n- Count the bookings.\n' });
    expect(found).toMatchObject({ bottomLine: null, nextStep: { text: 'Count the bookings.', source: 'stated' } });
  });

  it('accepts a labelled paragraph instead of a heading', async () => {
    const found = await read({ 'FULL-AUDIT.md': '# Audit\n\n**Bottom line:** The page loads slowly.\n' });
    expect(found.bottomLine).toBe('The page loads slowly.');
    expect(found.nextStep).toBeNull();
  });

  it('does not guess a next step', async () => {
    const found = await read(audit('First impressions are weak. The price is missing.'));
    expect(found.nextStep).toBeNull();
  });
});

describe('research plan', () => {
  it('reads numbered items with bold titles', async () => {
    const plan = '## Research Plan\n1. **Confirm the baseline:** count bookings\n   for 3 months.\n2. Watch five buyers.\n\n## Other\n- no';
    expect((await read({ 'ACTION-PLAN.md': plan })).research).toEqual({
      heading: 'Research Plan',
      items: [
        { title: 'Confirm the baseline', text: 'count bookings for 3 months.' },
        { title: null, text: 'Watch five buyers.' },
      ],
    });
  });

  it('reads sub-headings and tables', async () => {
    const plan = '## Usability research\n| Method | Detail |\n|---|---|\n| Poll | One question |\n\n### Interviews\nAsk clients.\n';
    expect((await read({ 'ACTION-PLAN.md': plan })).research?.items).toEqual([
      { title: null, text: 'Poll · One question' },
      { title: 'Interviews', text: 'Ask clients.' },
    ]);
  });

  it('is null without such a section', async () => {
    const plan = '## High\n### [H-1] Research the price\n- **Fix:** Add it.';
    expect((await read({ 'ACTION-PLAN.md': plan })).research).toBeNull();
  });
});

describe('experiments from experiments.json', () => {
  const entry = {
    id: 'E1', title: 'Sticky button', priority: 'high', hypothesis: 'Because we saw X, we believe Y.',
    findings: ['F-04', 'F-99'], evidence: ['audit', 'F-01'], method: 'ship + baseline', metric: 'clicks',
    steps: ['Build it', 7, { no: 1 }], duration: '4 weeks', decide: 'Keep if clicks rise', html: '<b>x</b>',
  };

  it('copies known fields only and drops unknown finding ids', async () => {
    const found = await read({ 'experiments.json': JSON.stringify([entry]) });
    expect(found.experimentPlan).toEqual({
      source: 'experiments.json',
      experiments: [{
        id: 'E1', title: 'Sticky button', priority: 'High', hypothesis: 'Because we saw X, we believe Y.',
        findingIds: ['F-04', 'F-01'], change: null, steps: ['Build it', '7'], metric: 'clicks',
        duration: '4 weeks', decide: 'Keep if clicks rise', method: 'ship + baseline',
      }],
    });
  });

  it('leaves absent values empty', async () => {
    const found = await read({ 'experiments.json': '{"experiments":[{"title":"T","hypothesis":"H","metric":""}]}' });
    expect(found.experimentPlan?.experiments[0]).toEqual({
      id: null, title: 'T', priority: null, hypothesis: 'H', findingIds: [], change: null, steps: [],
      metric: null, duration: null, decide: null, method: null,
    });
  });

  it('drops entries without a hypothesis and A/B tests the site cannot run', async () => {
    const list = [
      { title: 'No hypothesis' },
      { ...entry, id: 'E2', method: 'A/B test' },
      { ...entry, id: 'E3', method: 'synthetic A/B' },
    ];
    const files = { 'experiments.json': JSON.stringify(list) };
    expect((await read(files)).experimentPlan?.experiments.map((e) => e.id)).toEqual(['E3']);
    const ready = await read(files, { readiness: { verdict: 'READY', baseline: 'CONFIRMED' } });
    expect(ready.experimentPlan?.experiments.map((e) => e.id)).toEqual(['E2', 'E3']);
  });

  it.each(['{', 'null', '"text"', '[]', '[1, null, []]', '{"experiments": 4}'])(
    'falls back to the action plan for %s',
    async (bad) => {
      const plan = '## High\n### [H-1] Add a button (F-04)\n- **Fix:** Add it.\n';
      const found = await read({ 'experiments.json': bad, 'ACTION-PLAN.md': plan });
      expect(found.experimentPlan?.source).toBe('action-plan');
    },
  );

  it('names what is wrong without quoting the file', () => {
    const findings = JSON.stringify({ readiness: { verdict: 'NOT_TESTABLE' }, findings: [{ id: 'F-04' }] });
    expect(experimentProblems(null, findings)).toEqual(['experiments.json was not written.']);
    expect(experimentProblems('{secret', findings)).toEqual(['experiments.json is not a JSON list of experiments.']);
    expect(experimentProblems(JSON.stringify([{ ...entry, steps: [], method: 'A/B test' }]), findings)).toEqual([
      'experiments.json: experiment 1 needs steps.',
      'experiments.json: experiment 1 uses an A/B test, but the site is NOT_TESTABLE.',
    ]);
    expect(experimentProblems(JSON.stringify([entry]), findings)).toEqual([]);
  });
});

describe('experiments from ACTION-PLAN.md', () => {
  const plan = `# Plan
## Critical
No Critical findings.

## High
### [H-1] Keep a button in reach (F-04)
- **Evidence:** \`pages/home/page.html\`: \`.nav\`
- **Fix:** Add a bar. Do this with M-1.
- **Effort:** Easy · **How to validate:** ship + baseline

## Low
### [L-1] Move the notes (F-01, F-05)
- **Evidence:** x. **Fix:** Move them. **Effort:** Easy · **How to validate:** usability test

## Research Plan
### Interviews
- Ask clients.
`;

  it('holds only what the plan says', async () => {
    const found = (await read({ 'ACTION-PLAN.md': plan })).experimentPlan;
    const empty = { hypothesis: null, steps: [], metric: null, duration: null, decide: null };
    expect(found).toEqual({
      source: 'action-plan',
      experiments: [
        { ...empty, id: 'H-1', title: 'Keep a button in reach', priority: 'High', findingIds: ['F-04'], change: 'Add a bar. Do this with M-1.', method: 'ship + baseline' },
        { ...empty, id: 'L-1', title: 'Move the notes', priority: 'Low', findingIds: ['F-01', 'F-05'], change: 'Move them.', method: 'usability test' },
      ],
    });
  });

  it('reads plain labels and keeps a parenthesis that is not a reference', async () => {
    const other = '## Medium priority\n### Rewrite the hero (v2)\nFix: Name the buyer.\nMetric: clicks\nDuration: 4 weeks\nFindings: F-05\n';
    expect((await read({ 'ACTION-PLAN.md': other })).experimentPlan?.experiments[0]).toMatchObject({
      id: null, title: 'Rewrite the hero (v2)', priority: 'Medium', change: 'Name the buyer.',
      metric: 'clicks', duration: '4 weeks', findingIds: ['F-05'],
    });
  });

  it('prefers a test backlog written as a table', async () => {
    const other = `${plan}\n## A/B Test Backlog\n| ID | Test | Hypothesis | ICE | Duration |\n|--|--|--|--|--|\n| T1 | Hero | Because of F-05, naming the buyer helps | 7 | 3 weeks |\n`;
    expect((await read({ 'ACTION-PLAN.md': other })).experimentPlan?.experiments).toEqual([
      expect.objectContaining({
        id: 'T1', title: 'Hero', hypothesis: 'Because of F-05, naming the buyer helps', duration: '3 weeks', findingIds: ['F-05'],
      }),
    ]);
  });

  it('reads big-swing tests written as headings or a list', async () => {
    const headed = '## Big-Swing Tests\n### New pricing page\nBecause nobody sees a price, we believe showing one will help.\n- **Duration:** 8 weeks\n';
    expect((await read({ 'ACTION-PLAN.md': headed })).experimentPlan?.experiments[0]).toMatchObject({
      title: 'New pricing page', hypothesis: 'Because nobody sees a price, we believe showing one will help.', duration: '8 weeks',
    });
    const listed = '## Big-Swing Tests\nAt most two.\n\n1. **New offer** - Lead with the free call.\n2. Move the price up.\n   Duration: 6 weeks\n';
    expect((await read({ 'ACTION-PLAN.md': listed })).experimentPlan?.experiments).toEqual([
      expect.objectContaining({ title: 'New offer', change: 'Lead with the free call.', hypothesis: null }),
      expect.objectContaining({ title: 'Move the price up.', change: null, duration: '6 weeks' }),
    ]);
  });

  it('is null when there is nothing to plan', async () => {
    expect((await read({ 'ACTION-PLAN.md': '# Plan\n## High\nNothing.\n' })).experimentPlan).toBeNull();
  });
});

describe('scores out of 10', () => {
  it('follows results_hub.py', () => {
    const speed = {
      source: '', strategy: 'mobile', performance_score: null, field_data: null, field_data_scope: null,
      lab: { LCP: '0.9 s (FAST)', CLS: '0.122 (AVERAGE)', TBT: '0 ms (FAST)', FCP: '9 s' },
    };
    expect(scoresOutOfTen({ ...input(), speed })).toEqual([
      {
        key: 'audit', value: 7.3, basis: 'overall score out of 100, divided by ten',
        toReach10: [{ findingId: 'F-04', text: 'Title of F-04' }, { findingId: 'F-05', text: 'Title of F-05' }],
      },
      {
        key: 'speed', value: 8.3,
        basis: "homepage metric checks against Google's limits: LCP, CLS, TBT, from one phone lab load, with half marks between good and poor",
        toReach10: [{ findingId: null, text: 'Homepage CLS is 0.122 (average); good is 0.1 or less' }],
      },
      {
        key: 'tracking', value: 4, basis: 'tracking category score out of 100, divided by ten',
        toReach10: [{ findingId: 'F-01', text: 'Title of F-01' }],
      },
    ]);
  });

  it('leaves out what was not measured', () => {
    const speed = {
      source: '', strategy: '', performance_score: null, field_data: null, field_data_scope: null,
      lab: { LCP: 'not measured' },
    };
    expect(scoresOutOfTen({ score: null, categories: [], findings: [], speed })).toEqual([]);
  });
});

describe('review summary', () => {
  const table = `| Id | Verdict | New priority | Reason (with evidence) | Fixed wording |
|----|---------|----|--------|-----|
| F-01 | CONFIRMED | High | Seen. | - |
| F-02 | **REJECT** | - | One tag only: \`a|b\`. | - |
| F-03 | DOWNGRADE | Low | Overstated. | New words |
`;
  const review = async (text: string, gaps: string[] = []) =>
    (await read({ 'findings/skeptic.md': text }, { gaps })).review;

  it('reads the totals line, the rejected rows and the gaps', async () => {
    const gaps = ['Only the homepage.', 'Rejected by the skeptic: duplicate tag.'];
    const text = `Status: complete\n\n${table}\nCounts: CONFIRMED 6, DOWNGRADE 16, REWORD 1, REJECT 5\n`;
    expect(await review(text, gaps)).toEqual({
      status: 'complete',
      counts: { confirmed: 6, downgraded: 16, reworded: 1, rejected: 5 },
      countsFrom: 'summary',
      rejected: [{ id: 'F-02', title: null, reason: 'One tag only: a|b.' }],
      gapNotes: ['Rejected by the skeptic: duplicate tag.'],
    });
  });

  it('counts the rows when no totals are stated', async () => {
    expect(await review(table)).toMatchObject({
      status: null, countsFrom: 'table', counts: { confirmed: 1, downgraded: 1, reworded: 0, rejected: 1 },
    });
  });

  it('adds the overlap of older summaries and leaves unstated totals empty', async () => {
    expect(await review('Counts: KEEP 3, REWORD 11 (also DOWNGRADE: 2), REJECT 1')).toMatchObject({
      counts: { confirmed: 3, downgraded: 2, reworded: 11, rejected: 1 },
    });
    expect((await review('- CONFIRMED: 4\n- REJECT: 1\n- DOWNGRADE F-01 to Low'))?.counts).toEqual({
      confirmed: 4, downgraded: null, reworded: null, rejected: 1,
    });
  });

  it('reads verdicts written as lines', async () => {
    const text = 'Status: partial\n### F-01: CONFIRMED\n- **F-02** REJECTED - not on the page.\n';
    expect(await review(text)).toMatchObject({
      status: 'partial', rejected: [{ id: 'F-02', title: null, reason: 'not on the page.' }],
    });
  });

  it('is null with no review and no note of one', async () => {
    expect((await read({})).review).toBeNull();
    expect(await review('The reviewer ran out of time.')).toBeNull();
    expect(await review('', ['Rejected: a claim.'])).toMatchObject({ counts: null, rejected: [] });
  });
});

describe('untrusted input', () => {
  const NAMES = ['FULL-AUDIT.md', 'ACTION-PLAN.md', 'experiments.json', 'findings/skeptic.md'];
  const NOTHING = { bottomLine: null, nextStep: null, experimentPlan: null, research: null, review: null };

  it('yields nothing from files that cannot be read', async () => {
    const found = await readInsights(async () => {
      throw new Error('too large');
    }, input());
    expect(found).toMatchObject(NOTHING);
    expect(found.scores).toHaveLength(2);
  });

  it('copes quickly with hostile Markdown', async () => {
    const long = ' '.repeat(60_000);
    const hostile = [
      `## Bottom line${long}x`, `Counts: CONFIRMED${long}x`, `F-01${long}x`, `- **Fix:** a\n${'\n'.repeat(60_000)}x`,
      `## High\n### ${'('.repeat(20_000)}`, '[a]('.repeat(20_000), `| Verdict |\n|---|\n|${'`'.repeat(20_000)}`,
      '**x**'.repeat(20_000), '\u0000\u202e## Research Plan\n- \u0007\n',
    ].join('\n');
    const started = Date.now();
    await read(Object.fromEntries(NAMES.map((name) => [name, hostile])));
    expect(Date.now() - started).toBeLessThan(3000);
  });

  it('returns Markdown and markup as plain strings', async () => {
    const found = await read({ 'FULL-AUDIT.md': '## Bottom line\n[Site](https://x.example/) <script>1</script>\u202e' });
    expect(found.bottomLine).toBe('Site (https://x.example/) <script>1</script>');
  });
});

describe('in a report', () => {
  const FIXTURE = fileURLToPath(new URL('./fixtures/report-full', import.meta.url));
  let base: string;
  let dir: string;

  beforeEach(async () => {
    base = await mkdtemp(path.join(tmpdir(), 'cro-insights-'));
    dir = path.join(base, 'audit');
    await cp(FIXTURE, dir, { recursive: true });
    await mkdir(path.join(dir, 'findings'));
  });
  afterEach(() => rm(base, { recursive: true, force: true }));

  const put = (name: string, text: string) => writeFile(path.join(dir, name), text);

  it('is read with the report', async () => {
    const { insights } = await readReport(dir);
    expect(insights).toMatchObject({
      bottomLine: 'The headline does not say what is sold.',
      research: { items: [{ title: null, text: 'Ask five buyers what the shop sells.' }] },
      review: null,
    });
  });

  it('checks the new files for email addresses', async () => {
    await put('experiments.json', '[{"title":"t","hypothesis":"ask owner\\u0040example.org"}]');
    await put('findings/skeptic.md', '| Id | Verdict | Reason |\n|--|--|--|\n| F-9 | REJECT | from other**@**example.net |\n');
    const report = await readReport(dir);
    expect(report.emails).toEqual([
      { address: 'other@example.net', files: ['findings/skeptic.md'], onSite: false },
      { address: 'owner@example.org', files: ['experiments.json'], onSite: false },
    ]);
    expect(report.insights?.review?.rejected[0].reason).toContain('other@example.net');
  });

  it.each(['experiments.json', 'findings/skeptic.md'])('still reads the report when %s is huge', async (name) => {
    await put(name, 'x'.repeat(11 * 1024 * 1024));
    const report = await readReport(dir);
    expect(report.findings).toHaveLength(2);
    expect(report.insights?.review).toBeNull();
  });
});
