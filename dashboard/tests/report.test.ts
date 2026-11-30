import { cp, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { findEmails, readReport, ReportError } from '../lib/report';

const FIXTURE = fileURLToPath(new URL('./fixtures/report-full', import.meta.url));

let base: string;
let dir: string;

beforeEach(async () => {
  base = await mkdtemp(path.join(tmpdir(), 'cro-report-'));
  dir = path.join(base, 'audit');
  await cp(FIXTURE, dir, { recursive: true });
});

afterEach(async () => {
  await rm(base, { recursive: true, force: true });
});

const at = (file: string) => path.join(dir, file);
const put = (file: string, text: string) => writeFile(at(file), text);
const drop = (file: string) => rm(at(file));
const append = async (file: string, text: string) => put(file, (await readFile(at(file), 'utf8')) + text);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;
async function edit(file: string, change: (data: Json) => void) {
  const data = JSON.parse(await readFile(at(file), 'utf8'));
  change(data);
  await put(file, JSON.stringify(data));
}
const editFindings = (change: (data: Json) => void) => edit('findings.json', change);

describe('readReport', () => {
  it('reads full audit', async () => {
    const report = await readReport(dir);
    expect(report.score).toBe(63);
    expect(report.rating).toBe('Moderate');
    expect(report.categories.map((c) => [c.name, c.score, c.weight])).toEqual([
      ['UX', 70, 25], ['Copy', 60, 20], ['Trust', 50, 15], ['Visual', 65, 15],
      ['Forms', 55, 10], ['Performance', 80, 10], ['Tracking', 40, 5],
    ]);
    expect(report.readiness).toEqual({ verdict: 'NOT_TESTABLE', baseline: 'ASSUMED' });
    expect(report.findings).toHaveLength(2);
    expect(report.findings[0]).toEqual({
      id: 'F-01',
      title: 'Headline does not say what is sold',
      priority: 'High',
      page: 'home',
      category: 'Copy',
      problem: 'The first line is a slogan.',
      evidence: "pages/home/page.html h1: 'Live well'",
      evidence_image: 'pages/home/desktop.png',
      why_it_costs_sales: 'Visitors cannot tell what is sold.',
      fix: 'Name the product in the headline.',
      effort: 'Easy',
      skeptic_verdict: 'CONFIRMED',
      sources: ['cro-copy', 'cro-ux'],
    });
    expect(report.findings[1].evidence_image).toBe('');
    expect(report.emails).toEqual([]);
  });

  it('raises a readable error when the folder is missing', async () => {
    await expect(readReport(path.join(base, 'nowhere'))).rejects.toThrow(/audit folder was not found/);
  });

  it('raises a readable error when findings.json is missing', async () => {
    await drop('findings.json');
    await expect(readReport(dir)).rejects.toThrow(ReportError);
    await expect(readReport(dir)).rejects.toThrow('findings.json was not written.');
  });

  it.each(['{"findings": [', '', 'not json'])('malformed JSON raises a readable error %j', async (text) => {
    await put('findings.json', text);
    await expect(readReport(dir)).rejects.toThrow(ReportError);
    await expect(readReport(dir)).rejects.toThrow(/^findings\.json is not valid JSON: /);
  });

  it('keeps email addresses out of the parser message', async () => {
    await put('findings.json', 'owner@example.org');
    await expect(readReport(dir)).rejects.toThrow(/not valid JSON/);
    await expect(readReport(dir)).rejects.not.toThrow(/owner@example\.org/);
  });

  it('rejects an oversized file', async () => {
    await put('findings.json', ' '.repeat(10 * 1024 * 1024 + 1));
    await expect(readReport(dir)).rejects.toThrow('findings.json is too large to read.');
  });

  it('does not read a report file that links outside the audit folder', async () => {
    await cp(at('findings.json'), path.join(base, 'elsewhere.json'));
    await drop('findings.json');
    await symlink(path.join(base, 'elsewhere.json'), at('findings.json'));
    await expect(readReport(dir)).rejects.toThrow('findings.json was not written.');
  });
});

describe('score and categories', () => {
  it.each([
    [100, 'Exceptional'], [90, 'Exceptional'], [89, 'Strong'], [70, 'Strong'], [69, 'Moderate'],
    [50, 'Moderate'], [49, 'Weak'], [30, 'Weak'], [29, 'Critical'], [0, 'Critical'],
  ])('rates %i as %s', async (score, rating) => {
    await editFindings((d) => Object.assign(d, { score, rating }));
    expect(await readReport(dir)).toMatchObject({ score, rating });
  });

  it('takes the rating from the score and reports a file that disagrees', async () => {
    await editFindings((d) => (d.rating = 'Exceptional'));
    const report = await readReport(dir);
    expect(report.rating).toBe('Moderate');
    expect(report.gaps).toContain('The rating in findings.json did not match the score, so the rating shown follows the score.');
  });

  it.each([undefined, null])('shows no score when it is %j', async (score) => {
    await editFindings((d) => (d.score = score));
    const report = await readReport(dir);
    expect(report).toMatchObject({ score: null, rating: null });
    expect(report.gaps).toContain('No overall score was recorded.');
  });

  it.each(['63', -1, 101, {}])('rejects score %j', async (score) => {
    await editFindings((d) => (d.score = score));
    await expect(readReport(dir)).rejects.toThrow(/findings\.json: "score"/);
  });

  it.each([undefined, null, []])('missing categories gives empty list and a gap (%j)', async (categories) => {
    await editFindings((d) => (d.categories = categories));
    const report = await readReport(dir);
    expect(report.categories).toEqual([]);
    expect(report.gaps).toContain('No category scores were recorded.');
    expect(report.findings).toHaveLength(2);
  });

  it('rescales the weights when a category is missing', async () => {
    await editFindings((d) => (d.categories = d.categories.filter((c: Json) => c.name !== 'Forms')));
    const report = await readReport(dir);
    expect(report.categories.map((c) => c.weight.toFixed(1))).toEqual(['27.8', '22.2', '16.7', '16.7', '11.1', '5.6']);
    expect(report.categories.reduce((sum, c) => sum + c.weight, 0)).toBeCloseTo(100);
    expect(report.gaps).toContain('Forms was not scored. The other weights were rescaled to total 100%.');
  });

  it('treats a category with a null score as not scored', async () => {
    await editFindings((d) => (d.categories[4].score = null));
    const report = await readReport(dir);
    expect(report.categories.map((c) => c.name)).not.toContain('Forms');
    expect(report.gaps).toContain('Forms was not scored. The other weights were rescaled to total 100%.');
  });

  it('leaves out a category that scoring.md does not weigh', async () => {
    await editFindings((d) => d.categories.push({ name: 'constructor', score: 10 }));
    const report = await readReport(dir);
    expect(report.categories).toHaveLength(7);
    expect(report.gaps).toContain('A category named "constructor" has no weight in the scoring rules and is not shown.');
  });

  it.each([
    ['not a list', {}],
    ['an entry that is not an object', ['UX']],
    ['a score as text', [{ name: 'UX', score: '70' }]],
    ['a score above 100', [{ name: 'UX', score: 700 }]],
    ['a repeated category', [{ name: 'UX', score: 1 }, { name: 'ux', score: 2 }]],
  ])('rejects categories with %s', async (_label, categories) => {
    await editFindings((d) => (d.categories = categories));
    await expect(readReport(dir)).rejects.toThrow(/findings\.json: .*categor/);
  });

  it.each([undefined, 'soon', { verdict: 'GO', baseline: 7 }])('reports unreadable readiness %j', async (readiness) => {
    await editFindings((d) => (d.readiness = readiness));
    const report = await readReport(dir);
    expect(report.readiness).toEqual({ verdict: '', baseline: '' });
    expect(report.gaps).toContain('Test readiness was not recorded.');
  });
});

describe('findings', () => {
  it.each<[string, (d: Json) => void]>([
    ['no findings key', (d) => delete d.findings],
    ['findings as an object', (d) => (d.findings = {})],
    ['a finding that is text', (d) => (d.findings = ['x'])],
    ['a finding that is null', (d) => (d.findings = [null])],
    ['a missing title', (d) => delete d.findings[0].title],
    ['an empty id', (d) => (d.findings[0].id = '')],
    ['a number for a text field', (d) => (d.findings[0].fix = 3)],
    ['a missing evidence_image', (d) => delete d.findings[0].evidence_image],
    ['sources as text', (d) => (d.findings[0].sources = 'cro-ux')],
    ['a source that is not text', (d) => (d.findings[0].sources = [1])],
    ['an unknown priority', (d) => (d.findings[0].priority = 'Urgent')],
    ['a repeated id', (d) => (d.findings[1].id = 'F-01')],
  ])('rejects findings with wrong shape: %s', async (_label, change) => {
    await editFindings(change);
    await expect(readReport(dir)).rejects.toThrow(ReportError);
    await expect(readReport(dir)).rejects.toThrow(/findings\.json: .*finding/);
  });

  it.each(['[]', 'null', '"text"'])('rejects a findings.json that is %s', async (text) => {
    await put('findings.json', text);
    await expect(readReport(dir)).rejects.toThrow(/findings\.json: expected an object/);
  });

  it('writes the priority in its standard form', async () => {
    await editFindings((d) => (d.findings[0].priority = 'critical'));
    expect((await readReport(dir)).findings[0].priority).toBe('Critical');
  });

  it('drops fields the report does not define', async () => {
    await editFindings((d) => (d.findings[0].html = '<script></script>'));
    expect((await readReport(dir)).findings[0]).not.toHaveProperty('html');
  });

  it('says when the list is empty', async () => {
    await editFindings((d) => (d.findings = []));
    const report = await readReport(dir);
    expect(report.findings).toEqual([]);
    expect(report.gaps).toContain('The list of findings is empty.');
  });

  it.each([
    '../secret.png',
    'pages/../../secret.png',
    'pages/home/../home/desktop.png',
    '/etc/hosts',
    '/tmp/secret.png',
    'C:\\secret.png',
    'pages\\home\\desktop.png',
    'file:///tmp/secret.png',
    'https://example.com/track.png',
    '//example.com/track.png',
    'data:image/png;base64,AAAA',
    'javascript:alert(1)',
    'pages/%2e%2e/%2e%2e/secret.png',
    'pages/home/desktop.png?x=1',
    'pages/home/desktop.png\u0000.png',
    'pages/home/page.html',
    'findings.json',
    'pages/home',
    'pages/home/absent.png',
    `pages/${'a'.repeat(5000)}.png`,
  ])('blanks an evidence image that is not a screenshot in the folder: %j', async (image) => {
    await cp(at('pages/home/desktop.png'), path.join(base, 'secret.png'));
    await editFindings((d) => (d.findings[0].evidence_image = image));
    const report = await readReport(dir);
    expect(report.findings[0].evidence_image).toBe('');
    expect(report.gaps).toContain('The screenshot for finding F-01 is not available.');
  });

  it('blanks an evidence image that links outside the folder', async () => {
    await cp(at('pages/home/desktop.png'), path.join(base, 'secret.png'));
    await symlink(path.join(base, 'secret.png'), at('pages/home/linked.png'));
    await symlink(base, at('out'));
    await editFindings((d) => {
      d.findings[0].evidence_image = 'pages/home/linked.png';
      d.findings[1].evidence_image = 'out/secret.png';
    });
    expect((await readReport(dir)).findings.map((f) => f.evidence_image)).toEqual(['', '']);
  });

  it('removes a leading ./ from an evidence image', async () => {
    await editFindings((d) => (d.findings[0].evidence_image = './pages/home/mobile.png'));
    expect((await readReport(dir)).findings[0].evidence_image).toBe('pages/home/mobile.png');
  });

  it('works when the audit folder is reached through a link', async () => {
    await symlink(dir, path.join(base, 'alias'));
    const report = await readReport(path.join(base, 'alias'));
    expect(report.findings[0].evidence_image).toBe('pages/home/desktop.png');
  });
});

describe('tracking', () => {
  it('reads the script inventory rather than the copy in findings.json', async () => {
    await editFindings((d) => (d.tracking = { has_analytics: false, tools: [], issues: [], access_requests: [] }));
    expect((await readReport(dir)).tracking).toEqual({
      has_analytics: true,
      tools: [{ vendor: 'Example Analytics', ids: ['G-EXAMPLE01'] }],
      issues: [{
        severity: 'high', page: 'https://shop.example.com', issue: 'duplicate_tag',
        detail: 'Example Analytics is loaded 2 times on one page load',
      }],
      access_requests: ['Example Analytics: viewer access'],
    });
  });

  it.each([null, '{', '{"has_analytics": "yes"}'])('falls back to findings.json when tracking.json is %j', async (text) => {
    if (text === null) await drop('tracking.json');
    else await put('tracking.json', text);
    const report = await readReport(dir);
    expect(report.tracking).toMatchObject({ has_analytics: true, issues: [] });
    expect(report.tracking?.tools).toHaveLength(1);
    expect(report.gaps).toContain('tracking.json could not be used, so tracking comes from findings.json.');
  });

  it('is null, not "no analytics", when neither source can be used', async () => {
    await drop('tracking.json');
    await editFindings((d) => delete d.tracking);
    const report = await readReport(dir);
    expect(report.tracking).toBeNull();
    expect(report.gaps).toContain('Tracking was not checked.');
  });

  it('rejects an inventory with a malformed entry', async () => {
    await edit('tracking.json', (d) => (d.inventory = [{ vendor: 5 }]));
    await editFindings((d) => (d.tracking.issues = [{ severity: 'high' }]));
    expect((await readReport(dir)).tracking).toBeNull();
  });
});

describe('capture files', () => {
  it('reads speed and gaps from capture files', async () => {
    const report = await readReport(dir);
    expect(report.speed).toEqual({
      source: 'local-lab (headless Chromium, throttled; not Lighthouse, no real-user data)',
      strategy: 'mobile',
      performance_score: null,
      field_data: null,
      field_data_scope: null,
      lab: { LCP: '3.1 s (AVERAGE)', CLS: '0.040 (FAST)', TBT: '280 ms (AVERAGE)' },
    });
    expect(report.gaps).toEqual([
      'PageSpeed API unavailable: lab-only local measurement, no real-user data',
      'Only the homepage was audited.',
      'The baseline is assumed. No traffic numbers were given.',
    ]);
  });

  it('keeps real-user data and drops values of the wrong type', async () => {
    await edit('pages/home/speed.json', (d) => {
      d.performance_score = 91;
      d.field_data = { LCP: { p75: 1800, unit: 'ms', rating: 'FAST' }, CLS: { p75: 'low' }, INP: { p75: 90, unit: 'ms' } };
      d.field_data_scope = 'origin';
      d.lab = { LCP: '1.0 s', CLS: null, TBT: 4 };
    });
    expect((await readReport(dir)).speed).toMatchObject({
      performance_score: 91,
      field_data: { LCP: { p75: 1800, unit: 'ms', rating: 'FAST' }, INP: { p75: 90, unit: 'ms', rating: null } },
      field_data_scope: 'origin',
      lab: { LCP: '1.0 s' },
    });
  });

  it.each([null, '', '{', '[]', '{"lab": {}}'])('reports speed as not measured when speed.json is %j', async (text) => {
    if (text === null) await drop('pages/home/speed.json');
    else await put('pages/home/speed.json', text);
    const report = await readReport(dir);
    expect(report.speed).toBeNull();
    expect(report.gaps).toContain('Speed was not measured.');
  });

  it('says which screenshots and report files are missing', async () => {
    await Promise.all(['pages/home/desktop.png', 'pages/home/mobile.png', 'FULL-AUDIT.md', 'ACTION-PLAN.md'].map(drop));
    expect((await readReport(dir)).gaps).toEqual(expect.arrayContaining([
      'Screenshot pages/home/desktop.png was not captured.',
      'Screenshot pages/home/mobile.png was not captured.',
      'FULL-AUDIT.md was not written.',
      'ACTION-PLAN.md was not written.',
    ]));
  });

  it('reads the gaps section up to the next heading and lists each gap once', async () => {
    await put('FULL-AUDIT.md', '## Gaps in this audit\r\nNo login pages.\r\n\r\n* Only the homepage.\r\n1. Only the homepage.\r\n## Next\r\n- not a gap\r\n');
    await drop('pages/home/gaps.txt');
    expect((await readReport(dir)).gaps).toEqual(['No login pages.', 'Only the homepage.']);
  });
});

describe('email check', () => {
  // Every file the report is built from or offers for download.
  const ALL = [
    'findings.json', 'FULL-AUDIT.md', 'ACTION-PLAN.md', 'tracking.json',
    'pages/home/speed.json', 'pages/home/gaps.txt',
  ];

  it('flags an email address in output', async () => {
    await append('FULL-AUDIT.md', '\nPrepared for Owner@Example.org.\n');
    await editFindings((d) => (d.findings[0].evidence = 'Footer link mailto:hello@shop.example.com'));
    expect((await readReport(dir)).emails).toEqual([
      { address: 'hello@shop.example.com', files: ['findings.json'], onSite: true },
      { address: 'owner@example.org', files: ['FULL-AUDIT.md'], onSite: false },
    ]);
  });

  it.each(ALL)('looks in %s', async (file) => {
    if (file.endsWith('.json')) await edit(file, (d) => (d.note = { nested: ['line one\nowner@example.org'] }));
    else await append(file, '\n_owner@example.org_\n');
    expect((await readReport(dir)).emails).toEqual([{ address: 'owner@example.org', files: [file], onSite: false }]);
  });

  it('lists every file that holds the address', async () => {
    await append('ACTION-PLAN.md', "\n'owner@example.org'\n");
    await append('FULL-AUDIT.md', '\n<owner@example.org>\n');
    expect((await readReport(dir)).emails).toEqual([
      { address: 'owner@example.org', files: ['FULL-AUDIT.md', 'ACTION-PLAN.md'], onSite: false },
    ]);
  });

  it('sees through JSON escapes', async () => {
    const text = await readFile(at('findings.json'), 'utf8');
    await put('findings.json', text.replace('The first line is a slogan.', 'owner\\u0040example.org'));
    expect((await readReport(dir)).emails.map((e) => e.address)).toEqual(['owner@example.org']);
  });

  it('does not take a longer page address as proof the shorter one is on the site', async () => {
    await put('pages/home/page.html', '<p>co-owner@example.org</p>');
    await append('FULL-AUDIT.md', '\nowner@example.org\n');
    expect((await readReport(dir)).emails[0].onSite).toBe(false);
  });

  it.each(['raw.html', 'elements.json'])('finds a site address in %s', async (file) => {
    await put(`pages/home/${file}`, file.endsWith('.json') ? '{"links": ["mailto:team@example.net"]}' : 'team@example.net');
    await append('FULL-AUDIT.md', '\nteam@example.net\n');
    expect((await readReport(dir)).emails[0].onSite).toBe(true);
  });

  it('ignores asset names, package versions and handles', async () => {
    await append('FULL-AUDIT.md', '\nlogo@2x.png hero@3x.min.webp react@18.3.1 jquery@3.7.1.min.js @types/node @handle a@b\n');
    expect((await readReport(dir)).emails).toEqual([]);
  });

  it('still checks the downloads when findings.json cannot be parsed', async () => {
    await put('findings.json', '{ owner@example.org');
    expect(await findEmails(dir)).toEqual([{ address: 'owner@example.org', files: ['findings.json'], onSite: false }]);
  });

  it('raises a readable error from findEmails when the folder is missing', async () => {
    await expect(findEmails(path.join(base, 'nowhere'))).rejects.toThrow(ReportError);
  });
});
