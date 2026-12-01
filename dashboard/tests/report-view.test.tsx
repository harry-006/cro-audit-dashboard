import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ReportView, type DoneAudit, type ReportViewProps } from '../components/ReportView';
import type { Experiment, Insights } from '../lib/insights';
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

describe('boxes', () => {
  const three = [
    { ...finding, id: 'F-09', title: 'Low one', priority: 'Low' },
    { ...finding, id: 'F-07', title: 'Second listed medium', priority: 'Medium' },
    { ...finding, id: 'F-02', title: 'Third listed medium', priority: 'Medium' },
    { ...finding, id: 'F-05', title: 'The high one', priority: 'High' },
  ];

  it('counts the findings by priority and links each count above zero to its filter', () => {
    const html = full({ findings: three });
    expect(html).toContain('aria-label="Findings by priority"');
    expect(hrefs(html)).toEqual(expect.arrayContaining(['?priority=high', '?priority=medium', '?priority=low']));
    // One link only for a priority with nothing in it: the filter above the list.
    expect(hrefs(html).filter((href) => href === '?priority=critical')).toHaveLength(1);
  });

  it('lists three findings to fix first, by priority and then as the audit listed them', () => {
    const html = full({ findings: three });
    const first = html.slice(html.indexOf('What to fix first'), html.indexOf('Category scores'));
    const at = ['The high one', 'Second listed medium', 'Third listed medium'].map((title) => first.indexOf(title));
    expect(at.every((position) => position > 0)).toBe(true);
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(first).not.toContain('Low one');
    expect(full({ findings: [] })).not.toContain('What to fix first');
  });

  it('offers the PDF for a readable report only', () => {
    expect(full()).toContain('Download PDF');
    expect(render({ job, reportError: 'x', emails: [] })).not.toContain('Download PDF');
  });

  it('keeps one box from sitting inside another', () => {
    for (const tab of ['', 'tab=plan', 'tab=screens', 'tab=tracking', 'tab=speed', 'tab=files', 'tab=review']) {
      url.query = tab;
      const open: boolean[] = [];
      // Walks the tags, noting for each open element whether it is a card.
      for (const [tag, closing, name, rest] of full({ findings: three, insights }).matchAll(/<(\/?)([a-z0-9]+)([^>]*)>/g)) {
        if (['img', 'br', 'input', 'path'].includes(name) || tag.endsWith('/>')) continue;
        if (closing) open.pop();
        else {
          const card = /class="(?:[^"]* )?card(?: [^"]*)?"/.test(rest);
          expect(card && open.includes(true), `${tab}: ${tag}`).toBe(false);
          open.push(card);
        }
      }
    }
  });
});

const entry: Experiment = {
  id: 'H-1', title: 'Name the product in the headline', priority: 'High', hypothesis: null, findingIds: ['F-01'],
  change: 'Say what is sold.', steps: [], metric: null, duration: null, decide: null, method: 'ship + baseline',
};

const insights: Insights = {
  bottomLine: 'The headline does not say what is sold.\n\nThe price is missing. First name the product.',
  nextStep: { text: 'First name the product.', source: 'bottom-line' },
  experimentPlan: { source: 'action-plan', experiments: [entry] },
  research: { heading: 'Research Plan', items: [{ title: 'Interviews', text: 'ask five buyers.' }] },
  scores: [
    { key: 'audit', value: 6.3, basis: 'overall score out of 100, divided by ten', toReach10: [{ findingId: 'F-01', text: 'Name the product' }] },
    { key: 'speed', value: 10, basis: 'homepage metric checks', toReach10: [] },
    { key: 'tracking', value: 4, basis: 'tracking category score out of 100, divided by ten', toReach10: [] },
  ],
  review: {
    status: 'partial',
    counts: { confirmed: 6, downgraded: null, reworded: 0, rejected: 2 },
    countsFrom: 'summary',
    rejected: [{ id: 'F-30', title: null, reason: 'Only one tag is in the page.' }],
    gapNotes: ['Rejected and not presented as findings: duplicate tag.'],
  },
};

const empty: Insights = {
  bottomLine: null, nextStep: null, experimentPlan: null, research: null, scores: [], review: null,
};

/** The text of the page, without tags or React's comment markers. */
const seen = (html: string) => html.replace(/<!-- -->/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const times = (text: string, part: string) => text.split(part).length - 1;
const withInsights = (over: Partial<Insights> = {}, more: Partial<Report> = {}) =>
  full({ ...more, insights: { ...insights, ...over } });

describe('bottom line', () => {
  it('comes before the score, with a quoted next step printed once', () => {
    const text = seen(withInsights());
    expect(text.indexOf('Bottom line')).toBeLessThan(text.indexOf('At a glance'));
    expect(text).toContain('Next step');
    expect(times(text, 'First name the product.')).toBe(1);
    expect(times(text, 'The price is missing.')).toBe(1);
  });

  it('keeps a stated next step beside the whole bottom line', () => {
    const text = seen(withInsights({ nextStep: { text: 'Publish a price.', source: 'stated' } }));
    expect(text).toContain('First name the product.');
    expect(text).toContain('Publish a price.');
  });

  it('shows a next step on its own, and nothing when neither was recorded', () => {
    const only = seen(withInsights({ bottomLine: 'First name the product.' }));
    expect(only).not.toContain('Bottom line');
    expect(times(only, 'First name the product.')).toBe(1);
    for (const html of [full(), full({ insights: empty })]) expect(seen(html)).not.toMatch(/Bottom line|Next step/);
  });
});

describe('plan and scores tab', () => {
  beforeEach(() => (url.query = 'tab=plan'));

  it('shows each score out of 10 with what is left', () => {
    const text = seen(withInsights());
    expect(text).toContain('Scores out of 10');
    expect(text).toContain('separate from the scores out of 100');
    expect(text).toContain('6.3 out of 10');
    expect(text).toContain('Critical and high priority findings only.');
    expect(times(text, 'Nothing is left to do on this measure.')).toBe(1);
    expect(text).toContain('Nothing specific was listed, although the score is below 10.');
    // The link leaves this tab for the finding.
    expect(hrefs(withInsights())).toContain('?finding=F-01');
  });

  it('names the scores that could not be given', () => {
    expect(seen(withInsights({ scores: [insights.scores[0]] }))).toContain('Not scored out of 10: speed, tracking.');
  });

  it('calls action plan entries proposed changes and renders no empty field', () => {
    const text = seen(withInsights());
    expect(text).toContain('Proposed changes');
    expect(text).toContain(
      'No hypothesis, metric, duration or decision rule was recorded, so these are proposed changes, not experiments.',
    );
    expect(text).toContain('Say what is sold.');
    expect(text).toContain('F-01: &lt;img');
    expect(text).not.toContain('Experiment plan');
    const html = withInsights();
    for (const term of ['Hypothesis', 'Metric', 'Duration', 'Decision rule', 'Steps']) {
      expect(html).not.toContain(`>${term}</dt>`);
    }
    expect(html).not.toContain('<dd></dd>');
  });

  it('shows the recorded parts of a written experiment plan', () => {
    const written = {
      ...entry, id: 'E1', change: null, hypothesis: 'A name helps.', metric: 'Clicks', duration: '4 weeks',
      decide: 'Keep if clicks rise', steps: ['Ship it'],
    };
    const text = seen(withInsights({ experimentPlan: { source: 'experiments.json', experiments: [written] } }));
    expect(text).toContain('Experiment plan');
    for (const part of ['A name helps.', 'Clicks', '4 weeks', 'Keep if clicks rise', 'Ship it']) expect(text).toContain(part);
    expect(text).not.toMatch(/not experiments|was recorded/);
  });

  it('puts a long plan behind a disclosure, all rows closed', () => {
    const experiments = Array.from({ length: 22 }, (_, i) => ({ ...entry, id: `M-${i}`, title: `Change ${i}` }));
    const html = withInsights({ experimentPlan: { source: 'action-plan', experiments } });
    expect(seen(html)).toContain('The other 16 of 22');
    expect(html.match(/<details/g)).toHaveLength(23);
    expect(html).not.toMatch(/<details[^>]*\sopen/);
    expect(html.indexOf('Change 5<')).toBeLessThan(html.indexOf('plan__more'));
    expect(html.indexOf('Change 6<')).toBeGreaterThan(html.indexOf('plan__more'));
  });

  it('gives the low traffic checks, under the audit heading for a testable site', () => {
    const text = seen(withInsights());
    expect(text).toContain('How to check results with low traffic');
    expect(text).toContain('Interviews: ask five buyers.');
    const ready = seen(withInsights({}, { readiness: { verdict: 'READY', baseline: 'CONFIRMED' } }));
    expect(ready).toContain('Research Plan');
    expect(ready).not.toContain('with low traffic');
  });

  it('says what is absent', () => {
    for (const html of [full(), full({ insights: empty })]) {
      const text = seen(html);
      expect(text).toContain('No scores out of 10');
      expect(text).toContain('No experiments or proposed changes');
      expect(text).toContain('No research steps');
      expect(text).not.toMatch(/\d out of 10|NaN|undefined/);
    }
  });

  it('shows audit text as text', () => {
    const hostile = '<script>alert(9)</script>';
    const html = withInsights({
      bottomLine: hostile,
      experimentPlan: { source: 'action-plan', experiments: [{ ...entry, title: hostile, change: hostile }] },
      research: { heading: hostile, items: [{ title: hostile, text: hostile }] },
    });
    expect(html).not.toContain('<script');
  });
});

describe('internal review notes', () => {
  beforeEach(() => (url.query = 'tab=review'));

  it('are marked as internal, with partial counts, rejected claims and notes', () => {
    const text = seen(withInsights());
    expect(text).toContain('Internal review notes');
    expect(text).toContain('For the team only. Not included in the client PDF.');
    expect(text).toContain('Not stated');
    expect(text).toContain('Reworded 0');
    expect(text).toContain('The review is marked as partial.');
    expect(text).toContain('The totals give 2 rejected; 1 could be read one by one.');
    expect(text).toContain('F-30');
    expect(text).toContain('Only one tag is in the page.');
    expect(text).toContain('duplicate tag.');
  });

  it('say when counts, claims or the whole review are absent', () => {
    const review = { ...insights.review!, status: null, counts: null, countsFrom: null, rejected: [], gapNotes: [] };
    const text = seen(withInsights({ review }));
    expect(text).toContain('No review counts');
    expect(text).toContain('No rejected claims could be read from the review file.');
    expect(seen(full({ insights: empty }))).toContain('No review summary');
    expect(seen(full())).toContain('No review summary');
  });

  it('stay on their own tab', () => {
    for (const tab of ['', 'tab=plan', 'tab=files']) {
      url.query = tab;
      expect(withInsights()).not.toContain('Only one tag is in the page.');
    }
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
