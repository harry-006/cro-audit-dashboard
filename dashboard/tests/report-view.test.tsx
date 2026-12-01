import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ReportView, type DoneAudit, type ReportViewProps } from '../components/ReportView';
import type { Finding, Job, Report } from '../lib/types';

// Server rendering only: no effects and no clicks. Those are checked in a real browser.
const url = vi.hoisted(() => ({ query: '' }));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(url.query) }));

const job: Job = { id: '20261130101500-0123abcd', url: 'https://shop.example/', createdAt: '2026-11-30T10:15:00', step: 'done' };

const finding: Finding = {
  id: 'F-01',
  title: '<img src=x onerror=alert(1)>',
  priority: 'High',
  page: 'home',
  category: 'Copy',
  problem: '<script>alert(2)</script>',
  evidence: '[click](javascript:alert(3))',
  evidence_image: 'pages/home/desktop.png',
  why_it_costs_sales: 'Visitors leave.',
  fix: 'Name the product.',
  effort: 'Easy',
  skeptic_verdict: 'CONFIRMED',
  sources: [],
};

const report: Report = {
  score: 63,
  rating: 'Moderate',
  categories: [{ name: 'UX', score: 70, weight: 100 }],
  readiness: { verdict: 'NOT_TESTABLE', baseline: 'ASSUMED' },
  findings: [finding],
  tracking: {
    has_analytics: false,
    tools: [],
    issues: [
      { severity: 'high', page: 'javascript:alert(4)', issue: 'x', detail: 'A tag loads twice' },
      { severity: 'medium', page: 'https://shop.example/cart', issue: 'y', detail: '<b>bold</b>' },
    ],
    access_requests: [],
  },
  speed: null,
  gaps: ['Speed was not measured.'],
  emails: [],
};

const render = (data: DoneAudit, props: Partial<ReportViewProps> = {}) =>
  renderToStaticMarkup(createElement(ReportView, { data, ...props }));
const full = (over: Partial<Report> = {}) => render({ job, report: { ...report, ...over } });
const hrefs = (html: string) => [...html.matchAll(/href="([^"]*)"/g)].map((match) => match[1]);

beforeEach(() => (url.query = ''));

describe('report text', () => {
  it('is shown as text, never as markup', () => {
    for (const tab of ['', 'tab=tracking']) {
      url.query = tab;
      const html = full();
      expect(html).not.toMatch(/<script|<img src=x|<b>bold/);
    }
    url.query = '';
    expect(full()).toContain('&lt;script&gt;alert(2)&lt;/script&gt;');
  });

  it('links only to web addresses and this app', () => {
    for (const tab of ['', 'tab=tracking', 'tab=screens', 'tab=files']) {
      url.query = tab;
      for (const href of hrefs(full())) expect(href).toMatch(/^(\?|https?:\/\/|\/api\/audits\/|\/$)/);
    }
    url.query = 'tab=tracking';
    expect(hrefs(full())).toContain('https://shop.example/cart');
  });

  it('does not link a job address that is not a web address', () => {
    const html = render({ job: { ...job, url: 'javascript:alert(5)' }, report });
    expect(hrefs(html).some((href) => href.startsWith('javascript:'))).toBe(false);
  });
});

describe('views', () => {
  it('shows the score, the weights and the selected finding', () => {
    const html = full();
    expect(html).toContain('<b>63</b>');
    expect(html).toContain('Not testable');
    expect(html).toContain('src="/api/audits/20261130101500-0123abcd/files/pages/home/desktop.png"');
    expect(html).toContain('Not scored: Copy, Trust, Visual, Forms, Performance, Tracking.');
  });

  it('says when there is no score', () => {
    expect(full({ score: null, rating: null })).toContain('No score');
  });

  it('keeps the gaps on every tab', () => {
    for (const tab of ['findings', 'screens', 'tracking', 'speed', 'files']) {
      url.query = `tab=${tab}`;
      expect(full()).toContain('What this audit could not check');
    }
  });

  it('explains an empty findings list and offers another run', () => {
    const html = render({ job, report: { ...report, findings: [] } }, { onRunAgain: () => {} });
    expect(html).toContain('No findings in this report');
    expect(html.match(/Run again/g)).toHaveLength(2);
    expect(full({ findings: [] })).not.toContain('Run again');
  });

  it('offers a way out of a filter with no matches', () => {
    url.query = 'priority=critical';
    expect(full()).toContain('Show all findings');
  });

  it('says when a finding has no screenshot the app can show', () => {
    expect(full({ findings: [{ ...finding, evidence_image: 'pages/home/crop.jpg' }] }))
      .toContain('There is no screenshot for this finding.');
  });

  it('separates unchecked tracking from missing analytics', () => {
    url.query = 'tab=tracking';
    expect(full()).toContain('No analytics found on the homepage');
    expect(full()).toContain('Raw inventory, not reviewed');
    const unchecked = full({ tracking: null });
    expect(unchecked).toContain('Tracking was not checked');
    expect(unchecked).not.toContain('No analytics found');
  });

  it('never prints zero for a figure that was not measured', () => {
    url.query = 'tab=speed';
    const html = full({
      speed: { source: 'x', strategy: 'mobile', performance_score: null, field_data: null, field_data_scope: null, lab: { LCP: '1.2 s' } },
    });
    expect(html.match(/Not measured/g)).toHaveLength(2);
    expect(html).toContain('Not available');
  });

  it('offers no download for a file that was not written', () => {
    url.query = 'tab=files';
    const html = full({ gaps: ['ACTION-PLAN.md was not written.'] });
    expect(html).toContain('Not written');
    expect(hrefs(html).filter((href) => href.startsWith('/api/'))).toEqual([
      `/api/audits/${job.id}/files/FULL-AUDIT.md`,
      `/api/audits/${job.id}/files/findings.json`,
    ]);
  });
});

describe('email warnings', () => {
  const onSite = { address: 'hello@shop.example', files: ['findings.json'], onSite: true };
  const offSite = { address: 'owner@example.org', files: ['FULL-AUDIT.md'], onSite: false };

  it('warns more strongly about an address that was not on the site', () => {
    const quiet = full({ emails: [onSite] });
    expect(quiet).toContain('hello@shop.example');
    expect(quiet).not.toContain('role="alert"');
    const loud = full({ emails: [offSite] });
    expect(loud).toContain('role="alert"');
    expect(loud).toContain('email not found on the audited site');
  });

  it('shows the warning before the score and beside the download', () => {
    url.query = 'tab=files';
    const html = full({ emails: [offSite] });
    expect(html.indexOf('owner@example.org')).toBeLessThan(html.indexOf('/100'));
    expect(html).toContain('not found on the site. Check before sharing.');
    expect(html).not.toContain('mailto:');
  });

  it('keeps the warning when the report cannot be read', () => {
    const html = render({ job, reportError: 'findings.json is not valid JSON', emails: [offSite] });
    expect(html).toContain('This report could not be read');
    expect(html).toContain('findings.json is not valid JSON');
    expect(html).toContain('owner@example.org');
    // No download is offered until the files route has confirmed the file exists.
    expect(hrefs(html).filter((href) => href.startsWith('/api/'))).toEqual([]);
  });

  it('says when the email check itself failed', () => {
    expect(render({ job, reportError: 'x', emails: null })).toContain('The email check did not run');
    expect(render({ job, reportError: 'x', emails: [] })).not.toContain('email');
  });
});
