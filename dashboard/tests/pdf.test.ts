import { existsSync } from 'node:fs';
import { chmod, cp, mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as getPdf } from '../app/api/audits/[id]/pdf/route';
import { createJob, jobDir, updateJob } from '../lib/jobs';
import { loadAssets, type Assets } from '../lib/pdf/assets';
import { clean, clientGaps, clientInsights, pdfFilename, preparedFor, refusal, summaryLines } from '../lib/pdf/content';
import { buildDocument, cssString } from '../lib/pdf/document';
import { slices } from '../lib/pdf/layout';
import { PdfError, renderPdf } from '../lib/pdf/render';
import type { Experiment, Insights } from '../lib/insights';
import { readReport } from '../lib/report';
import type { Finding, Job, Report } from '../lib/types';
import { signIn, signOut } from './fixtures/auth-env';

// The route is tested without a browser: `render` stands in for it. The real renderer is tested
// below with a stand-in program, and once with Python when it is installed.
const render = vi.hoisted(() => vi.fn());
vi.mock('../lib/pdf/render', async (original) => {
  const real = await original<typeof import('../lib/pdf/render')>();
  return { ...real, renderPdf: vi.fn((...args: Parameters<typeof real.renderPdf>) => (render.getMockImplementation() ? render(...args) : real.renderPdf(...args))) };
});

const FIXTURE = fileURLToPath(new URL('./fixtures/report-full', import.meta.url));
const HOST = '127.0.0.1:3000';
const SITE = 'http://93.184.216.34/';
const LEAD = { name: 'Asha Rao', email: 'asha@agency.example' };

let dir: string;
let cookie: string;

beforeEach(async () => {
  cookie = signIn();
  dir = await mkdtemp(path.join(tmpdir(), 'cro-pdf-test-'));
  process.env.CRO_DATA_DIR = path.join(dir, 'audits');
  render.mockReset();
});

afterEach(async () => {
  signOut();
  delete process.env.CRO_DATA_DIR;
  await rm(dir, { recursive: true, force: true });
});

const finding: Finding = {
  id: 'F-07',
  title: 'No price is shown',
  priority: 'Medium',
  page: 'home',
  category: 'Copy',
  problem: 'The page gives no price.',
  evidence: 'pages/home/page.html .price-list is empty',
  evidence_image: 'pages/home/desktop.png',
  why_it_costs_sales: 'Buyers cannot tell whether they can afford it.',
  fix: 'Show a starting price.',
  effort: 'Easy',
  skeptic_verdict: 'DOWNGRADE (merged two candidates)',
  sources: ['cro-copy', 'cro-ux'],
};

const report: Report = {
  score: 63,
  rating: 'Moderate',
  categories: [
    { name: 'UX', score: 70, weight: 60 },
    { name: 'Copy', score: 50, weight: 40 },
  ],
  readiness: { verdict: 'NOT_TESTABLE', baseline: 'ASSUMED' },
  findings: [
    { ...finding, id: 'F-09', title: 'A low one', priority: 'Low', evidence_image: '' },
    finding,
    { ...finding, id: 'F-01', title: 'The urgent one', priority: 'High' },
  ],
  tracking: {
    has_analytics: true,
    tools: [{ vendor: 'Example Analytics', ids: ['G-EXAMPLE01'] }],
    issues: [{ severity: 'high', page: 'site', issue: 'duplicate_tag', detail: 'Example is loaded 2 times' }],
    access_requests: ['Example Analytics: viewer access'],
  },
  speed: {
    source: 'local-lab',
    strategy: 'mobile',
    performance_score: null,
    field_data: null,
    field_data_scope: null,
    lab: { LCP: '3.1 s (AVERAGE)' },
  },
  gaps: ['Nothing was clicked.'],
  emails: [],
};

const job: Job = {
  id: '20261130101500-0123abcd',
  url: 'https://shop.example/',
  createdAt: '2026-11-30T10:15:00.000Z',
  step: 'done',
  conversions: 4321,
  cvr: 7.77,
  lead: LEAD,
};

const PIXEL = { uri: 'data:image/png;base64,AAAA', width: 1440, height: 900 };
const assets: Assets = { css: '', logo: 'data:image/png;base64,BBBB', shots: new Map([['pages/home/desktop.png', PIXEL]]) };
const build = (over: Partial<Report> = {}, who: Partial<Job> = {}) =>
  buildDocument({ ...job, ...who }, { ...report, ...over }, assets);
/** What a reader sees: the body without its tags. */
const printed = (html: string) => html.slice(html.indexOf('<body>')).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('the client document', () => {
  it('holds the cover, the scores, every finding in priority order and the summaries', () => {
    const text = printed(build());
    for (const part of [
      'shop.example',
      '30 November 2026',
      'Prepared for Asha Rao',
      '63 / 100',
      'No price is shown',
      'The page gives no price.',
      'Buyers cannot tell whether they can afford it.',
      'Show a starting price.',
      'Effort: Easy',
      '3.1 s',
      'Example Analytics',
      'G-EXAMPLE01',
      'Example Analytics: viewer access',
      'What we could not check.',
      'Nothing was clicked.',
      'Speed is a lab run only, with no real-user data.',
    ]) {
      expect(text).toContain(part);
    }
    const detail = text.slice(text.indexOf('Findings in detail.'));
    expect(detail.indexOf('The urgent one')).toBeLessThan(detail.indexOf('No price is shown'));
    expect(detail.indexOf('No price is shown')).toBeLessThan(detail.indexOf('A low one'));
  });

  it('leaves out internal material and the contact details', () => {
    const html = build();
    for (const secret of [
      'cro-copy',
      'cro-ux',
      'DOWNGRADE',
      'Downgraded',
      'Sceptic',
      'merged two candidates',
      'page.html',
      '.price-list',
      'pages/home',
      'F-07',
      LEAD.email,
      '4321',
      '7.77',
    ]) {
      expect(html).not.toContain(secret);
    }
  });

  it('never prints the unreviewed tracking issues', () => {
    const html = build();
    expect(html).not.toContain('Example is loaded 2 times');
    expect(html).not.toContain('duplicate_tag');
    expect(printed(html)).not.toMatch(/Issues|Raw inventory/);
  });

  it('shows audit and form text as text, never as markup', () => {
    const hostile = '</style><script>alert(1)</script><img src="https://evil.example/x.png" onerror=alert(2)>';
    const html = buildDocument(
      { ...job, url: 'javascript:alert(3)', lead: { ...LEAD, name: hostile } },
      {
        ...report,
        findings: [{ ...finding, title: hostile, problem: hostile, fix: hostile, why_it_costs_sales: hostile, effort: hostile, category: hostile }],
        tracking: { ...report.tracking!, tools: [{ vendor: hostile, ids: [hostile] }], access_requests: [hostile] },
        speed: { ...report.speed!, lab: { LCP: hostile } },
        gaps: [hostile],
      },
      assets,
    );
    expect(html).not.toMatch(/<script|<img src="https|href="(?!#)/i);
    expect(html.match(/<\/style>/g)).toHaveLength(1);
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    for (const [, source] of html.matchAll(/<img[^>]*\ssrc="([^"]*)"/g)) expect(source).toMatch(/^data:/);
    expect(html).toContain("default-src 'none'");
  });

  it('cannot be broken out of in the page margins', () => {
    const escaped = cssString('a"b\\c}</style>\nd');
    expect(escaped.slice(1, -1)).toMatch(/^(?:[A-Za-z0-9 ]|\\[0-9a-f]+ )*$/);
    expect(build({}, { url: 'https://x.example/"}</style><script>' }).match(/<\/style>/g)).toHaveLength(1);
  });

  it('removes characters that reorder text', () => {
    expect(clean('safe‮gnp.exe\u0000')).toBe('safegnp.exe');
    expect(clean('`a` **b**')).toBe('a b');
  });

  it('marks a sample on the cover and on every page, naming the source of the data', () => {
    const html = build({}, { url: 'https://client.example/', sample: { source: 'https://shop.example/' } });
    const margins = html.slice(html.indexOf('@page {'), html.indexOf('</style>'));
    expect(margins).toContain(`content: ${cssString('SAMPLE: not an audit of client.example')}`);
    expect(margins).toContain(`content: ${cssString('Sample data from an audit of shop.example')}`);
    // The first page keeps the mark in its header.
    expect(margins.slice(margins.indexOf('@page :first'))).toContain(cssString('SAMPLE: not an audit of client.example'));
    expect(html).toContain('<div class="watermark" aria-hidden="true">SAMPLE</div>');
    const text = printed(html);
    expect(text).toContain('This is a sample report. No audit was run for client.example.');
    expect(text).toContain('come from an earlier audit of shop.example');
    expect(text).not.toContain('Prepared for');
    expect(text).not.toContain('Asha');
    expect(html).toContain('<title>SAMPLE: ');
  });

  it('does not mark a real report as a sample', () => {
    const html = build();
    expect(html).not.toMatch(/class="watermark"|SAMPLE|sample report/i);
  });

  it('says what is missing instead of inventing it', () => {
    const text = printed(
      build({ score: null, rating: null, categories: [], findings: [], tracking: null, speed: null, gaps: [], readiness: { verdict: '', baseline: '' } }),
    );
    for (const part of [
      'Not scored',
      'No category scores were recorded.',
      'The report lists no findings.',
      'Speed was not measured',
      'Tracking was not checked.',
      'Test readiness was not recorded.',
    ]) {
      expect(text).toContain(part);
    }
    expect(text).not.toContain('/ 100');
    expect(text).not.toContain('Screenshot evidence');
  });

  it('prints only the speed figures that were measured', () => {
    const text = printed(build());
    expect(text).toContain('Largest contentful paint');
    expect(text).not.toContain('Layout shift');
    expect(text).toContain('Not available');
  });

  it('says when a finding has no screenshot, or one it may not embed', () => {
    const html = build({ findings: [{ ...finding, evidence_image: 'pages/home/crop.jpg' }] });
    expect(printed(html)).toContain('No screenshot is attached to this finding.');
    expect(printed(html)).toContain('The screenshot for finding 1 could not be included in this PDF.');
    expect(html).not.toContain('crop.jpg');
  });

  it('stores each screenshot once, however many findings cite it', () => {
    const html = build();
    expect(html.split(PIXEL.uri)).toHaveLength(2);
    expect(printed(html)).toMatch(/Cited by findings 1 , 2/);
  });
});

describe('client wording', () => {
  it('summarises only what the report holds', () => {
    expect(summaryLines(report, 'shop.example')).toEqual([
      'We reviewed the homepage of shop.example.',
      'It scores 63 out of 100, a rating of Moderate.',
      'There are 3 findings: 1 high, 1 medium and 1 low priority.',
      'The lowest category score is Copy, at 50 out of 100.',
    ]);
  });

  it('keeps the limits and drops notes about how the report was made', () => {
    const gaps = clientGaps(
      {
        ...report,
        gaps: [
          'Rejected by the skeptic and not presented as findings: duplicate tag.',
          'Assumptions: the business sells online. The report is unbranded. No published test evidence is attached because there is no evidence database.',
          'FULL-AUDIT.md was not written.',
          'The rating in findings.json did not match the score, so the rating shown follows the score.',
          'Screenshot pages/home/mobile.png was not captured.',
          'The screenshot for finding F-07 is not available.',
          'Only the homepage was captured.',
        ],
      },
      new Map([['F-07', 2]]),
    );
    expect(gaps).toEqual([
      'Speed is a lab run only, with no real-user data.',
      'The baseline is assumed, not confirmed.',
      'Assumptions: the business sells online.',
      'The phone screenshot was not captured.',
      'The screenshot for finding 2 is not available.',
      'Only the homepage was captured.',
    ]);
  });

  it('refuses only for addresses that were not found on the site', () => {
    expect(refusal({ emails: [{ address: 'hello@shop.example', files: ['findings.json'], onSite: true }] })).toBeNull();
    expect(refusal({ emails: [{ address: 'me@private.example', files: ['findings.json'], onSite: false }] })).toContain(
      'me@private.example',
    );
  });

  it('prepares a report for a name, never for an address or for a sample', () => {
    expect(preparedFor({ lead: LEAD })).toBe('Asha Rao');
    expect(preparedFor({ lead: { name: 'asha@agency.example', email: 'a@b.example' } })).toBeNull();
    expect(preparedFor({ lead: LEAD, sample: { source: SITE } })).toBeNull();
    expect(preparedFor({})).toBeNull();
  });

  it('names the download with safe characters only', () => {
    expect(pdfFilename(job)).toBe('homepage-audit-shop.example-2026-11-30.pdf');
    expect(pdfFilename({ ...job, sample: { source: SITE } })).toBe('SAMPLE-homepage-audit-shop.example-2026-11-30.pdf');
    expect(pdfFilename({ ...job, url: '"; rm -rf /\r\n../..', createdAt: 'x' })).toMatch(/^[A-Za-z0-9.-]+\.pdf$/);
  });

  it('cuts a very long screenshot into columns that fit the page', () => {
    expect(slices({ width: 1440, height: 900 }, 178, 200, 4)).toEqual({ columns: 1, width: 178, height: 111.25 });
    const tall = slices({ width: 1125, height: 11721 }, 178, 200, 4);
    expect(tall.columns).toBe(3);
    expect(tall.height).toBeLessThanOrEqual(200);
    expect(tall.width * tall.columns + 4 * (tall.columns - 1)).toBeLessThanOrEqual(178);
    const endless = slices({ width: 100, height: 60_000 }, 178, 200, 4);
    expect(endless.height).toBeLessThanOrEqual(200.001);
  });
});

const change: Experiment = {
  id: 'H-1', title: 'Show a price', priority: 'High', hypothesis: null, findingIds: ['F-07'],
  change: 'Add a starting price. Do this before M-2.', steps: [], metric: null, duration: null, decide: null,
  method: 'ship + baseline',
};

const insights: Insights = {
  bottomLine: 'Buyers cannot see a price. First show one.',
  nextStep: { text: 'First show one.', source: 'bottom-line' },
  experimentPlan: { source: 'action-plan', experiments: [change] },
  research: { heading: 'Research Plan', items: [{ title: 'Interviews', text: 'ask five buyers.' }] },
  scores: [
    { key: 'audit', value: 6.3, basis: 'overall score out of 100, divided by ten', toReach10: [{ findingId: 'F-01', text: 'The urgent one' }] },
    { key: 'speed', value: 10, basis: 'homepage metric checks', toReach10: [] },
    { key: 'tracking', value: 4, basis: 'tracking category score', toReach10: [] },
  ],
  review: {
    status: 'complete',
    counts: { confirmed: 11, downgraded: 12, reworded: 13, rejected: 1 },
    countsFrom: 'summary',
    rejected: [{ id: 'F-30', title: 'The tag fires twice', reason: 'Only one tag is in the markup.' }],
    gapNotes: ['Rejected and not presented as findings: doubled tag.'],
  },
};

const withInsights = (over: Partial<Insights> = {}) => build({ insights: { ...insights, ...over } });
const times = (text: string, part: string) => text.split(part).length - 1;
const numbers = new Map([['F-01', 1], ['F-07', 2], ['F-09', 3]]);

describe('the written audit in the client document', () => {
  it('prints the bottom line, next step, scores, changes and checks', () => {
    const text = printed(withInsights());
    for (const part of [
      'Bottom line',
      'Buyers cannot see a price.',
      'Next step',
      'Scores out of 10',
      '6.3 out of 10',
      'The urgent one ( finding 1 )',
      'Nothing is left to do on this measure.',
      'Nothing specific was listed, although the score is below 10.',
      'Proposed changes.',
      'No hypothesis, metric, duration or decision rule was recorded, so these are proposed changes, not experiments.',
      'H-1',
      'Show a price',
      'Add a starting price. Do this before M-2.',
      'How to check results with low traffic.',
      'Interviews: ask five buyers.',
    ]) {
      expect(text).toContain(part);
    }
    expect(times(text, 'First show one.')).toBe(1);
    expect(text).not.toContain('Experiment plan');
    expect(text).not.toContain('Hypothesis');
  });

  it('never prints the review summary or a rejected claim', () => {
    const html = withInsights();
    for (const secret of [
      'Only one tag is in the markup',
      'The tag fires twice',
      'doubled tag',
      'F-30',
      'Internal review',
      'Downgraded',
      'Reworded',
      'Confirmed',
      '>12<',
      '>13<',
    ]) {
      expect(html).not.toContain(secret);
    }
    expect(printed(html)).not.toMatch(/[Rr]eject/);
  });

  it('drops whatever points at a rejected claim, or cannot be tied to a finding', () => {
    const entries: Experiment[] = [
      change,
      { ...change, id: 'H-2', title: 'Fix the double load (F-30)', findingIds: [] },
      { ...change, id: 'H-3', title: 'Untied idea', change: 'Remove one tag.', findingIds: [] },
      { ...change, id: 'H-4', title: 'The tag fires twice', findingIds: ['F-07'] },
      { ...change, id: 'H-5', title: 'Mixed one', change: 'As F-31 says, remove it.' },
    ];
    const text = printed(
      withInsights({
        bottomLine: 'Prices are hidden. F-30 shows a double tag. The tag fires twice on load.',
        nextStep: { text: 'Fix F-30 first.', source: 'stated' },
        experimentPlan: { source: 'action-plan', experiments: entries },
        research: {
          heading: 'Research Plan',
          items: [
            { title: 'Check F-30', text: 'watch the network.' },
            { title: null, text: 'Rejected claims: doubled tag. It was double on the home page.' },
            { title: null, text: 'Ask buyers.' },
          ],
        },
      }),
    );
    expect(text).toContain('Prices are hidden.');
    expect(text).toContain('Ask buyers.');
    expect(text).toContain('Show a price');
    expect(text).not.toMatch(/double|F-3\d|fires twice|Untied idea|Remove one tag|Mixed one|Next step|watch the network/i);
  });

  it('keeps unlinked changes when nothing was rejected', () => {
    const text = printed(
      withInsights({
        review: null,
        experimentPlan: { source: 'action-plan', experiments: [{ ...change, findingIds: [] }] },
      }),
    );
    expect(text).toContain('Show a price');
  });

  it('drops internal sentences and leaves the others as written', () => {
    const kept = clientInsights(
      {
        ...report,
        insights: {
          ...insights,
          bottomLine:
            'The price is hidden. The skeptic agreed. Persona runs stalled. See pages/home/page.html for it. Check /pages/pricing too.\n\ntest_readiness.py was not run.',
          nextStep: { text: 'The baseline is ASSUMED. Show the price (F-07).', source: 'stated' },
          research: {
            heading: 'Research Plan',
            items: [
              { title: 'Persona runs', text: 'Ask cro-ux. Watch buyers.' },
              { title: null, text: 'The verdict is NOT_TESTABLE.' },
            ],
          },
        },
      },
      numbers,
    );
    expect(kept.paragraphs).toEqual(['The price is hidden. Check /pages/pricing too.']);
    expect(kept.nextStep).toBe('Show the price (finding 2).');
    expect(kept.research?.items).toEqual([{ title: null, text: 'Watch buyers.' }]);
    expect(JSON.stringify(kept)).not.toContain('review');
  });

  it('shows a written experiment plan with its recorded parts', () => {
    const text = printed(
      withInsights({
        experimentPlan: {
          source: 'experiments.json',
          experiments: [{ ...change, id: 'E1', hypothesis: 'A price helps.', metric: 'Calls', duration: '4 weeks', decide: 'Keep if up', steps: ['Ship it'] }],
        },
      }),
    );
    for (const part of ['Experiment plan.', 'Hypothesis A price helps.', 'Metric Calls', 'Duration 4 weeks', 'Decision rule Keep if up', 'Ship it', 'ship + baseline']) {
      expect(text).toContain(part);
    }
    expect(text).not.toContain('not experiments');
  });

  it('leaves out each part that was not recorded', () => {
    const nothing: Insights = { bottomLine: null, nextStep: null, experimentPlan: null, research: null, scores: [], review: null };
    for (const html of [build(), build({ insights: nothing })]) {
      expect(printed(html)).not.toMatch(/Bottom line|Next step|out of 10\b|Proposed changes|Experiment plan|with low traffic/);
    }
  });

  it('escapes the written audit', () => {
    const hostile = '</style><script>alert(1)</script>';
    const html = withInsights({
      bottomLine: hostile,
      nextStep: { text: hostile, source: 'stated' },
      experimentPlan: { source: 'action-plan', experiments: [{ ...change, id: hostile, title: hostile, change: hostile, method: hostile }] },
      research: { heading: hostile, items: [{ title: hostile, text: hostile }] },
      scores: [{ key: 'speed', value: 1, basis: hostile, toReach10: [{ findingId: null, text: hostile }] }],
    });
    expect(html).not.toContain('<script');
    expect(html.match(/<\/style>/g)).toHaveLength(1);
  });

  it('keeps the review out of a PDF made from the audit files', async () => {
    const audit = path.join(dir, 'audit');
    await cp(FIXTURE, audit, { recursive: true });
    await mkdir(path.join(audit, 'findings'));
    await writeFile(
      path.join(audit, 'findings', 'skeptic.md'),
      'Status: complete\n\n| Id | Verdict | Reason |\n|--|--|--|\n| F-30 | REJECT | Zebra reason, see pages/home/page.html |\n\nCounts: CONFIRMED 2, REJECT 1\n',
    );
    await writeFile(
      path.join(audit, 'FULL-AUDIT.md'),
      '# Audit\n\n## Bottom line\nThe headline is vague. First name the product.\n\n## Gaps in this audit\n- Rejected after review: zebra banner. It was a zebra.\n- Only the homepage was captured.\n',
    );
    await writeFile(
      path.join(audit, 'ACTION-PLAN.md'),
      '## High\n### [H-1] Zebra banner (F-30)\n- **Fix:** Remove the zebra.\n\n## Research Plan\n- Ask buyers.\n',
    );
    const read = await readReport(audit);
    expect(read.insights?.review?.rejected).toHaveLength(1);
    const html = buildDocument(job, read, assets);
    expect(printed(html)).toContain('The headline is vague.');
    expect(printed(html)).toContain('Ask buyers.');
    expect(html).not.toMatch(/zebra|F-30|skeptic|page\.html|Rejected/i);
  });
});

describe('embedded files', () => {
  const cited = (...names: string[]) => ({ findings: names.map((evidence_image, i) => ({ ...finding, id: `F-${i}`, evidence_image })) });

  it('embeds only allowed screenshots from the audit folder', async () => {
    const audit = path.join(dir, 'audit');
    await cp(FIXTURE, audit, { recursive: true });
    const outside = path.join(dir, 'outside.png');
    await cp(path.join(audit, 'pages/home/desktop.png'), outside);
    await mkdir(path.join(audit, 'pages/other'), { recursive: true });
    await symlink(outside, path.join(audit, 'pages/other/desktop.png'));
    await writeFile(path.join(audit, 'pages/other/mobile.png'), 'not a picture');
    await cp(outside, path.join(audit, 'pages/home/crop.png'));

    const { shots, css, logo } = await loadAssets(
      audit,
      cited(
        'pages/home/desktop.png',
        'pages/other/desktop.png',
        'pages/other/mobile.png',
        'pages/home/crop.png',
        'pages/home/page.html',
        'pages/home/mobile-full.png',
        '../outside.png',
        outside,
        '',
      ),
    );
    expect([...shots.keys()]).toEqual(['pages/home/desktop.png']);
    expect(shots.get('pages/home/desktop.png')!.uri).toMatch(/^data:image\/png;base64,/);
    expect(logo).toMatch(/^data:image\/png;base64,/);
    // The fonts and tokens travel inside the document.
    expect(css).toContain('url(data:font/woff2;base64,');
    expect(css).not.toMatch(/url\((?!data:)/);
    expect(css).toContain('--chartreuse');
  });
});

describe('GET /api/audits/:id/pdf', () => {
  const request = (headers: Record<string, string> = {}) =>
    new Request(`http://${HOST}/api/audits/x/pdf`, { headers: { host: HOST, cookie, ...headers } });
  const ask = (id: string, headers?: Record<string, string>) => getPdf(request(headers), { params: Promise.resolve({ id }) });
  const fake = () => render.mockImplementation(async () => Buffer.from('%PDF-1.7 test'));

  async function finished(patch: Partial<Job> = {}): Promise<string> {
    const { id } = await createJob(SITE, { lead: LEAD });
    await cp(FIXTURE, jobDir(id), { recursive: true });
    await updateJob(id, { step: 'done', ...patch });
    return id;
  }

  it('sends the PDF of a finished audit as a download', async () => {
    fake();
    const id = await finished();
    const response = await ask(id);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/pdf');
    expect(response.headers.get('content-disposition')).toMatch(/^attachment; filename="homepage-audit-93\.184\.216\.34-[\d-]+\.pdf"$/);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(Buffer.from(await response.arrayBuffer()).toString()).toBe('%PDF-1.7 test');
    const [document] = render.mock.calls[0] as [string];
    expect(document).toContain('Headline does not say what is sold');
    expect(document).not.toContain(LEAD.email);
    expect(document).not.toContain('loaded 2 times');
  });

  it('refuses a visitor who is not signed in, and another site', async () => {
    fake();
    const id = await finished();
    expect((await ask(id, { cookie: '' })).status).toBe(401);
    expect((await ask(id, { cookie: 'god_session=1.abc' })).status).toBe(401);
    expect((await ask(id, { host: 'evil.example' })).status).toBe(403);
    expect((await ask(id, { origin: 'https://evil.example' })).status).toBe(403);
    expect(render).not.toHaveBeenCalled();
  });

  it.each(['..', '../..', '20261130101500-0123ABCD', '20261130101500-0123abcd/..', 'x; rm -rf /', '20261130101500-0123abcd'])(
    'answers 404 for the id %s',
    async (id) => {
      fake();
      expect((await ask(id)).status).toBe(404);
      expect(render).not.toHaveBeenCalled();
    },
  );

  it('waits for the audit to finish', async () => {
    fake();
    const { id } = await createJob(SITE, { lead: LEAD });
    expect((await ask(id)).status).toBe(409);
    expect(render).not.toHaveBeenCalled();
  });

  it('says why an unreadable report has no PDF', async () => {
    fake();
    const id = await finished();
    await writeFile(path.join(jobDir(id), 'findings.json'), 'not json');
    const response = await ask(id);
    expect(response.status).toBe(422);
    expect((await response.json()).error).toContain('not valid JSON');
    expect(render).not.toHaveBeenCalled();
  });

  it('refuses a report with an email address that is not on the audited site, and says why', async () => {
    fake();
    const id = await finished();
    const file = path.join(jobDir(id), 'FULL-AUDIT.md');
    await writeFile(file, `${await readFile(file, 'utf8')}\nRun by owner@private.example\n`);
    const response = await ask(id);
    expect(response.status).toBe(409);
    const { error } = await response.json();
    expect(error).toContain('not found on the audited site');
    expect(error).toContain('owner@private.example');
    expect(render).not.toHaveBeenCalled();
  });

  it('makes the PDF when the only address is one quoted from the site', async () => {
    fake();
    const id = await finished();
    const file = path.join(jobDir(id), 'FULL-AUDIT.md');
    await writeFile(file, `${await readFile(file, 'utf8')}\nContact hello@shop.example.com\n`);
    expect((await readReport(jobDir(id))).emails).toMatchObject([{ onSite: true }]);
    expect((await ask(id)).status).toBe(200);
  });

  it('marks a sample job in the document and the file name', async () => {
    fake();
    const id = await finished({ sample: { source: 'https://shop.example.com/' } });
    const response = await ask(id);
    expect(response.headers.get('content-disposition')).toContain('filename="SAMPLE-');
    expect(render.mock.calls[0][0]).toContain('class="watermark"');
  });

  it('still makes a PDF when screenshots and other files are missing', async () => {
    fake();
    const id = await finished();
    for (const name of ['pages', 'tracking.json', 'ACTION-PLAN.md', 'FULL-AUDIT.md']) {
      await rm(path.join(jobDir(id), name), { recursive: true, force: true });
    }
    expect((await ask(id)).status).toBe(200);
    const [document] = render.mock.calls[0] as [string];
    expect(document).toContain('No screenshot is attached to this finding.');
    expect(document).toContain('Speed was not measured');
    expect(document).not.toContain('was not written');
  });

  it('makes one PDF at a time and recovers after a failure', async () => {
    const id = await finished();
    let release!: (error: Error) => void;
    render.mockImplementation(() => new Promise((_, reject) => (release = reject)));
    const first = ask(id);
    await vi.waitFor(() => expect(render).toHaveBeenCalled());
    expect((await ask(id)).status).toBe(429);
    release(new PdfError('The PDF took too long to make. Try again.', 504));
    const failed = await first;
    expect(failed.status).toBe(504);
    expect((await failed.json()).error).toContain('too long');
    fake();
    expect((await ask(id)).status).toBe(200);
  });

  it('does not pass on the detail of an unexpected failure', async () => {
    const id = await finished();
    render.mockImplementation(async () => {
      throw new Error('/secret/path exploded');
    });
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const response = await ask(id);
    log.mockRestore();
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain('/secret/path');
  });
});

describe('the renderer process', () => {
  /** A stand-in for Python: a Node program that receives the same arguments, input and environment. */
  async function program(body: string): Promise<string> {
    const file = path.join(dir, 'fake-python');
    await writeFile(file, `#!${process.execPath}\n${body}\n`);
    await chmod(file, 0o755);
    return file;
  }
  const report = `let input = ''; process.stdin.on('data', (c) => (input += c)).on('end', () => {
    process.stdout.write('%PDF-' + JSON.stringify({ argv: process.argv.slice(2), env: process.env, cwd: process.cwd(), input }));
  });`;
  const secrets = {
    HOME: '/home/someone',
    PATH: process.env.PATH,
    SESSION_SECRET: 's',
    DASHBOARD_PASSWORD_HASH: 'h',
    PAGESPEED_API_KEY: 'k',
    ANTHROPIC_API_KEY: 'a',
    HTTPS_PROXY: 'http://proxy',
  };

  it.skipIf(process.platform === 'win32')('gets the document on stdin, fixed arguments and no secrets', async () => {
    const pdf = await renderPdf('<p>"$(touch x)"; hello</p>', { python: await program(report), script: '/app/render_pdf.py', env: secrets });
    const seen = JSON.parse(pdf.toString().slice(5));
    expect(seen.input).toBe('<p>"$(touch x)"; hello</p>');
    expect(seen.argv).toEqual(['-I', '-B', '/app/render_pdf.py']);
    // macOS adds __CF_USER_TEXT_ENCODING to every process.
    delete seen.env.__CF_USER_TEXT_ENCODING;
    expect(Object.keys(seen.env).sort()).toEqual(['HOME', 'LANG', 'PATH', 'TEMP', 'TMP', 'TMPDIR']);
    // Its temporary folder is private, and gone afterwards.
    expect(path.basename(seen.env.TMPDIR)).toMatch(/^cro-pdf-/);
    expect(existsSync(seen.env.TMPDIR)).toBe(false);
  });

  const leftovers = async () => (await readdir(tmpdir())).filter((name) => /^cro-pdf-(?!test-)/.test(name));
  const failing = async (body: string, status: number, timeoutMs = 10_000) => {
    const before = await leftovers();
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(renderPdf('x', { python: await program(body), script: 'x', timeoutMs })).rejects.toMatchObject({
      name: 'PdfError',
      status,
    });
    log.mockRestore();
    expect(await leftovers()).toEqual(before);
  };

  it.skipIf(process.platform === 'win32')('stops a renderer that takes too long and removes its files', async () => {
    await failing(
      `require('node:fs').writeFileSync(process.env.TMPDIR + '/part', 'x'); process.on('SIGTERM', () => {}); setInterval(() => {}, 1000);`,
      504,
      300,
    );
  }, 15_000);

  it.skipIf(process.platform === 'win32')('reports a failed or empty render', async () => {
    await failing('process.exit(1)', 500);
    await failing(`process.stdout.write('<html>')`, 500);
    await failing(`process.stderr.write("No module named 'playwright'"); process.exit(1)`, 503);
  });

  it('says how to set Python up when it is missing', async () => {
    await expect(renderPdf('x', { python: path.join(dir, 'nothing') })).rejects.toThrow('doctor.py');
  });

  const venv = fileURLToPath(new URL('../../skills/cro/.venv/bin/python', import.meta.url));

  it.skipIf(!existsSync(venv))(
    'makes a real PDF without running scripts or reaching the network',
    async () => {
      const hits: string[] = [];
      const server = createServer((request, response) => {
        hits.push(request.url!);
        response.end('x');
      });
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      try {
        // Deliberately unescaped: the browser must hold even if the escaping were to fail.
        const pdf = await renderPdf(
          `<!doctype html><link rel="stylesheet" href="${base}/css"><style>body{background:url(${base}/bg)}</style>
<img src="${base}/img"><iframe src="${base}/frame"></iframe><script src="${base}/script"></script>
<script>fetch('${base}/fetch'); document.title = 'scripts-ran'</script><meta http-equiv="refresh" content="0;url=${base}/refresh">
<title>quiet</title><p>Hello</p>`,
        );
        expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
        expect(pdf.toString('latin1')).not.toContain('scripts-ran');
        expect(hits).toEqual([]);
      } finally {
        server.close();
      }
    },
    60_000,
  );
});
