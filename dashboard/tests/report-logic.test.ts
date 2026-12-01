import { cp, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  byImportance, categoryRows, DOWNLOADS, emailsInFile, fileUrl, findingsSummary, formatDate, gapLines, isNotCaptured,
  isNotWritten, lowestCategory, parseMeasure, planWording, ratingBand, reachWording, readView, safeHttpUrl, selectFindings, servedImage,
  siteLabel, skepticText, sortFindings, splitBottomLine, splitEmails, viewHref,
} from '../components/report-logic';
import { readReport } from '../lib/report';
import type { Finding, Report } from '../lib/types';

const finding = (id: string, priority: string): Finding => ({
  id, priority, title: id, page: 'home', category: 'UX', problem: '', evidence: '', evidence_image: '',
  why_it_costs_sales: '', fix: '', effort: 'Easy', skeptic_verdict: 'CONFIRMED', sources: [],
});

const view = (query: string) => readView(new URLSearchParams(query));

describe('URL state', () => {
  it('defaults to every finding on the findings tab', () => {
    expect(view('')).toEqual({ tab: 'findings', priority: null, finding: null });
  });

  it('reads the tab, priority and finding', () => {
    expect(view('tab=speed&priority=high&finding=F-02')).toEqual({ tab: 'speed', priority: 'High', finding: 'F-02' });
  });

  it('reads the plan and review tabs', () => {
    expect(view('tab=plan').tab).toBe('plan');
    expect(view('tab=review').tab).toBe('review');
  });

  it('ignores values it does not know', () => {
    expect(view('tab=__proto__&priority=urgent&finding=')).toEqual({ tab: 'findings', priority: null, finding: null });
  });

  it('changes only what it is asked to', () => {
    expect(viewHref('keep=1&priority=low&finding=F-9', { priority: 'High', finding: null }))
      .toBe('?keep=1&priority=high');
    expect(viewHref('tab=files', { tab: 'findings' })).toBe('?');
    expect(viewHref('priority=high', { tab: 'speed' })).toBe('?priority=high&tab=speed');
  });

  it('round-trips an id that needs escaping', () => {
    const href = viewHref('', { finding: 'a&tab=files #1' });
    expect(readView(new URLSearchParams(href))).toMatchObject({ tab: 'findings', finding: 'a&tab=files #1' });
  });
});

describe('findings', () => {
  const list = [finding('F-10', 'Low'), finding('F-9', 'High'), finding('F-11', 'High'), finding('F-2', 'Medium')];

  it('sorts by priority, then by id as numbers', () => {
    expect(sortFindings(list).map((f) => f.id)).toEqual(['F-9', 'F-11', 'F-2', 'F-10']);
    expect(list[0].id).toBe('F-10');
  });

  it('orders by importance, keeping the audit order within a priority', () => {
    expect(byImportance(list).map((f) => f.id)).toEqual(['F-9', 'F-11', 'F-2', 'F-10']);
    const listed = [finding('F-7', 'Medium'), finding('F-5', 'Medium'), finding('F-8', 'Critical')];
    expect(byImportance(listed).map((f) => f.id)).toEqual(['F-8', 'F-7', 'F-5']);
    expect(listed[0].id).toBe('F-7');
  });

  it('selects the first visible finding when the URL names none', () => {
    const result = selectFindings(list, { priority: null, finding: null });
    expect(result.selected?.id).toBe('F-9');
    expect(result.drilled).toBe(false);
  });

  it('drills into the finding the URL names', () => {
    const result = selectFindings(list, { priority: null, finding: 'F-2' });
    expect(result).toMatchObject({ drilled: true, selected: { id: 'F-2' } });
  });

  it('does not drill into a finding the filter hides', () => {
    const result = selectFindings(list, { priority: 'High', finding: 'F-2' });
    expect(result.visible.map((f) => f.id)).toEqual(['F-9', 'F-11']);
    expect(result).toMatchObject({ drilled: false, selected: { id: 'F-9' } });
  });

  it('selects nothing when the filter has no matches', () => {
    expect(selectFindings(list, { priority: 'Critical', finding: null })).toEqual({
      visible: [], selected: null, drilled: false,
    });
  });

  it('summarises the count', () => {
    expect(findingsSummary([])).toBe('None in this report');
    expect(findingsSummary(list)).toBe('4, none critical');
    expect(findingsSummary([...list, finding('F-1', 'Critical')])).toBe('5, 1 critical');
  });
});

describe('links and files', () => {
  it.each(['https://example.com/a?b=1', 'http://example.com'])('links to %s', (url) => {
    expect(safeHttpUrl(url)).toBe(new URL(url).href);
  });

  it.each([
    'javascript:alert(1)', ' JavaScript:alert(1)', 'java\nscript:alert(1)', 'data:text/html,<b>x</b>',
    'file:///etc/hosts', 'mailto:a@example.com', '//example.com', '/api/audits', 'site', '',
  ])('does not link to %j', (url) => {
    expect(safeHttpUrl(url)).toBeNull();
  });

  it('labels a site by host and path', () => {
    expect(siteLabel('https://example.com/')).toBe('example.com');
    expect(siteLabel('https://shop.example:8443/en/')).toBe('shop.example:8443/en');
    expect(siteLabel('not a url')).toBe('not a url');
  });

  it('does not invent a date', () => {
    expect(formatDate('')).toBe('Date not recorded');
    expect(formatDate('2026-11-30T10:15:00')).toBe('30 Nov 2026, 10:15');
  });

  it('builds files route addresses that cannot leave the route', () => {
    expect(fileUrl('id', 'pages/home/desktop.png')).toBe('/api/audits/id/files/pages/home/desktop.png');
    expect(fileUrl('id', 'pages/a b/?x#y.png')).toBe('/api/audits/id/files/pages/a%20b/%3Fx%23y.png');
  });

  it('shows only images the files route serves', () => {
    expect(servedImage('pages/home/desktop.png')).toEqual({ shape: 'desktop', width: 1440, height: 900 });
    expect(servedImage('pages/home/mobile.png')).toEqual({ shape: 'phone', width: 1125, height: 2436 });
    expect(servedImage('pages/pricing/mobile-full.png')).toEqual({ shape: 'phone', width: 1125 });
    for (const name of ['', 'pages/home/hero.png', 'pages/home/desktop.jpg', 'desktop.png', 'pages/../desktop.png']) {
      expect(servedImage(name)).toBeNull();
    }
  });

  it('offers only the three report files', () => {
    expect(DOWNLOADS.map((file) => file.name)).toEqual(['FULL-AUDIT.md', 'ACTION-PLAN.md', 'findings.json']);
  });

  it('recognises the missing files the reader names', async () => {
    const base = await mkdtemp(path.join(tmpdir(), 'cro-view-'));
    try {
      await cp(fileURLToPath(new URL('./fixtures/report-full', import.meta.url)), base, { recursive: true });
      const names = ['FULL-AUDIT.md', 'ACTION-PLAN.md', 'pages/home/desktop.png', 'pages/home/mobile.png'];
      const before = await readReport(base);
      expect(names.filter((n) => isNotWritten(before.gaps, n) || isNotCaptured(before.gaps, n))).toEqual([]);
      await Promise.all(names.map((name) => rm(path.join(base, name))));
      await writeFile(path.join(base, 'pages/home/gaps.txt'), '');
      const { gaps } = await readReport(base);
      expect(names.slice(0, 2).every((name) => isNotWritten(gaps, name))).toBe(true);
      expect(names.slice(2).every((name) => isNotCaptured(gaps, name))).toBe(true);
    } finally {
      await rm(base, { recursive: true, force: true });
    }
  });
});

describe('summary', () => {
  it('keeps a row for a category without a score', () => {
    const rows = categoryRows([{ name: 'UX', score: 0, weight: 100 }]);
    expect(rows.map((r) => r.name)).toEqual(['UX', 'Copy', 'Trust', 'Visual', 'Forms', 'Performance', 'Tracking']);
    expect(rows[0]).toEqual({ name: 'UX', score: 0, weight: 100 });
    expect(rows[4]).toEqual({ name: 'Forms', score: null, weight: 0 });
  });

  it('shows no rows when nothing was scored', () => {
    expect(categoryRows([])).toEqual([]);
  });

  it('places a score in the rating bands of the scoring rules', () => {
    expect([0, 29, 30, 69, 70, 89, 90, 100].map((score) => ratingBand(score)![0])).toEqual(
      ['Critical', 'Critical', 'Weak', 'Moderate', 'Strong', 'Strong', 'Exceptional', 'Exceptional'],
    );
  });

  it('picks the first lowest scored category', () => {
    const rows = categoryRows([{ name: 'UX', score: 40, weight: 50 }, { name: 'Copy', score: 40, weight: 50 }]);
    expect(lowestCategory(rows)?.name).toBe('UX');
    expect(lowestCategory([])).toBeNull();
  });

  it('words the skeptic verdict', () => {
    expect(skepticText('DOWNGRADE')).toBe('Downgraded');
    expect(skepticText('DOWNGRADE (merged F-01 and F-02)')).toBe('Downgraded (merged F-01 and F-02)');
    expect(skepticText('CONFIRMED_BY_HAND')).toBe('CONFIRMED_BY_HAND');
    expect(skepticText('constructor')).toBe('constructor');
    expect(skepticText('Kept with a note')).toBe('Kept with a note');
    expect(skepticText('')).toBe('Not recorded');
  });
});

describe('gaps', () => {
  const report = (gaps: string[], over: Partial<Report> = {}) => ({
    gaps,
    speed: { source: '', strategy: 'mobile', performance_score: null, field_data: null, field_data_scope: null, lab: {} },
    readiness: { verdict: 'NOT_TESTABLE', baseline: 'ASSUMED' },
    ...over,
  });

  it('adds the standing limits that apply', () => {
    expect(gapLines(report(['Forms was not scored.']))).toEqual([
      'Pages other than the homepage were not audited.',
      'Speed is a lab run only, with no real-user data.',
      'The baseline is assumed, not confirmed.',
      'Forms was not scored.',
    ]);
  });

  it('does not repeat what the report already says', () => {
    const gaps = [
      'PageSpeed API unavailable: lab-only local measurement, no real-user data',
      'Only the homepage was audited. Case studies were not captured.',
      'The baseline is assumed. No traffic numbers were given.',
    ];
    expect(gapLines(report(gaps))).toEqual(gaps);
  });

  it('drops lines that differ only in case, spacing or a final full stop', () => {
    const lines = gapLines(report(['No login pages.', 'no  login pages'], {
      speed: null, readiness: { verdict: 'READY', baseline: 'CONFIRMED' },
    }));
    expect(lines).toEqual(['Pages other than the homepage were not audited.', 'No login pages.']);
  });
});

describe('speed', () => {
  it.each([
    ['0.7 s (FAST)', { value: '0.7', unit: 's', rating: 'Fast' }],
    ['0.122 (AVERAGE)', { value: '0.122', unit: '', rating: 'Average' }],
    ['1,240 ms', { value: '1,240', unit: 'ms', rating: '' }],
    ['35 KB', { value: '35', unit: 'KB', rating: '' }],
    ['11', { value: '11', unit: '', rating: '' }],
    ['about a second', { value: 'about a second', unit: '', rating: '' }],
    ['', { value: '', unit: '', rating: '' }],
  ])('splits %j', (text, expected) => {
    expect(parseMeasure(text)).toEqual(expected);
  });
});

describe('email flags', () => {
  const flags = [
    { address: 'a@example.com', files: ['findings.json'], onSite: true },
    { address: 'b@example.org', files: ['FULL-AUDIT.md', 'findings.json'], onSite: false },
  ];

  it('separates addresses that were not on the site', () => {
    expect(splitEmails(flags)).toEqual({ onSite: [flags[0]], offSite: [flags[1]] });
  });

  it('finds the flags for one file', () => {
    expect(emailsInFile(flags, 'findings.json')).toHaveLength(2);
    expect(emailsInFile(flags, 'ACTION-PLAN.md')).toEqual([]);
  });
});

describe('bottom line, scores and plan wording', () => {
  it('takes a quoted next step out of the bottom line once', () => {
    const nextStep = { text: 'First fix it.', source: 'bottom-line' as const };
    expect(splitBottomLine({ bottomLine: 'A.\n\nB. First fix it.', nextStep })).toEqual({
      paragraphs: ['A.', 'B.'], nextStep: 'First fix it.',
    });
    expect(splitBottomLine({ bottomLine: 'A.', nextStep: { text: 'Do it.', source: 'stated' } }).paragraphs).toEqual(['A.']);
    expect(splitBottomLine(undefined)).toEqual({ paragraphs: [], nextStep: null });
  });

  it('says nothing is left only at 10', () => {
    const score = { key: 'tracking' as const, basis: '', toReach10: [] };
    expect(reachWording({ ...score, value: 10 }).note).toBe('Nothing is left to do on this measure.');
    expect(reachWording({ ...score, value: 9.9 }).note).toContain('below 10');
    expect(reachWording({ ...score, value: 10, toReach10: [{ findingId: null, text: 'x' }] }).heading).toBe('Still listed');
  });

  it('names only the parts of an experiment that no entry recorded', () => {
    const entry = {
      id: null, title: 't', priority: null, hypothesis: 'h', findingIds: [], change: null, steps: [],
      metric: null, duration: null, decide: null, method: null,
    };
    expect(planWording({ source: 'action-plan', experiments: [entry] }).note).toBe(
      'No metric, duration or decision rule was recorded, so these are proposed changes, not experiments.',
    );
    const whole = { ...entry, metric: 'm', duration: 'd', decide: 'k' };
    expect(planWording({ source: 'experiments.json', experiments: [whole] })).toEqual({ title: 'Experiment plan', note: '' });
    expect(planWording({ source: 'action-plan', experiments: [whole] }).title).toBe('Proposed changes');
  });
});
