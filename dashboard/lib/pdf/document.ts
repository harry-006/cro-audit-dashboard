import { capitalised, categoryRows, countPriority, lowestCategory, parseMeasure, PRIORITIES, ratingBand, reachWording, SCORE_NAMES, sentenceCase, siteLabel, verdictText } from '@/components/report-logic';
import type { Finding, Job, Report } from '@/lib/types';
import type { Assets, Shot } from './assets';
import { clean, clientGaps, clientInsights, formatDay, numbered, preparedFor, readinessMeaning, summaryLines, type ClientChange, type ClientInsights } from './content';
import { slices } from './layout';

// The client PDF as one self-contained HTML document. Every string from the audit or the form is
// untrusted: it goes through `text` into HTML, or through `cssString` into the page margins.

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const text = (value: string | number) => clean(String(value)).replace(/[&<>"']/g, (c) => ENTITIES[c]);

/** A CSS string in which everything but letters, digits and spaces is written as an escape. */
export const cssString = (value: string) =>
  `"${clean(value).replace(/\s+/g, ' ').replace(/[^A-Za-z0-9 ]/gu, (c) => `\\${c.codePointAt(0)!.toString(16)} `)}"`;

/** Keeps a long address on the one line a page margin has. */
const short = (value: string, most: number) => (value.length > most ? `${value.slice(0, most - 1)}…` : value);

type Names = {
  /** The website the reader asked about. */
  site: string;
  /** The website the findings describe: the same one, unless this is a sample. */
  audited: string;
};

/** The header and footer of every page. A sample says what it is in both. */
function pageMargins(job: Job, { site, audited }: Names, logo: string): string {
  const sample = job.sample !== undefined;
  const head = sample ? `SAMPLE: not an audit of ${short(site, 40)}` : `Homepage audit of ${short(site, 44)}`;
  const foot = sample
    ? `Sample data from an audit of ${short(audited, 44)}`
    : `Geeks of Digital · ${formatDay(job.createdAt)}`;
  const strong = sample ? 'font-weight: 700; color: var(--ink);' : '';
  return `
@page {
  @top-left { content: "GEEKS OF DIGITAL"; background: url(${logo}) left center / 6mm 6mm no-repeat; }
  @top-right { content: ${cssString(head)}; ${strong} }
  @bottom-left { content: ${cssString(foot)}; ${strong} }
  @bottom-right { content: "Page " counter(page) " of " counter(pages); }
}
@page :first {
  @top-left { content: ""; background: none; border: 0; }
  @top-right { content: ${sample ? cssString(head) : '""'}; border: 0; }
}`;
}

const chip = (word: string) => {
  const known = PRIORITIES.find((name) => name.toLowerCase() === word.toLowerCase());
  return `<span class="chip${known ? ` chip--${known.toLowerCase()}` : ''}">${text(sentenceCase(word) || 'Unrated')}</span>`;
};

/** Text from the audit, or a plain statement that there is none. */
const said = (value: string) => (clean(value) ? text(value) : 'Not recorded.');

function counts(findings: Finding[]): string {
  return `<ul class="counts">${PRIORITIES.map(
    (priority) =>
      `<li class="box"><span class="label">${priority}</span><b>${countPriority(findings, priority)}</b></li>`,
  ).join('')}</ul>`;
}

function cover(job: Job, report: Report, names: Names, logo: string): string {
  const { site, audited } = names;
  const name = preparedFor(job);
  const facts: [string, string][] = job.sample
    ? [
        ['Data comes from', audited],
        ['Submitted for', site],
        ['Date submitted', formatDay(job.createdAt)],
        ['Pages reviewed', 'Homepage'],
      ]
    : [
        ['Website', site],
        ['Audit date', formatDay(job.createdAt)],
        ['Pages reviewed', 'Homepage'],
        ...(name ? [['Prepared for', name] as [string, string]] : []),
      ];
  const notice = job.sample
    ? `<div class="notice">
<h2>This is a sample report. No audit was run for ${text(site)}.</h2>
<p>The scores, findings and screenshots come from an earlier audit of ${text(audited)}. They are not results for ${text(site)}.</p>
</div>`
    : '';
  const score =
    report.score === null
      ? '<p class="cover__word">Not scored</p>'
      : `<p class="cover__figure"><b>${text(report.score)}</b> / 100</p><p class="cover__rating">${text(report.rating ?? '')}</p>`;
  return `<section class="cover">
<div class="brand"><img src="${logo}" alt=""><span class="wordmark">Geeks of Digital</span></div>
<p class="label">${job.sample ? 'Sample report' : 'Homepage conversion audit'}</p>
<h1${!job.sample && site.length > 28 ? ' class="long"' : ''}>${job.sample ? 'Sample homepage audit' : text(site)}</h1>
<p class="lead">What may stop the homepage converting, what that may cost in sales and how to fix it.</p>
${notice}
<dl class="cover__facts">${facts.map(([term, value]) => `<div><dt class="label">${term}</dt><dd>${text(value)}</dd></div>`).join('')}</dl>
<div class="cover__results">
<div class="box cover__score"><p class="label">Overall score</p>${score}</div>
<div><p class="label">Findings by priority</p>${counts(report.findings)}</div>
</div>
</section>`;
}

function categories(report: Report): string {
  const rows = categoryRows(report.categories);
  if (rows.length === 0) return '<div class="box soft"><p>No category scores were recorded.</p></div>';
  const lowest = lowestCategory(rows);
  const missing = rows.filter((row) => row.score === null).map((row) => row.name);
  return `<figure class="box bars">
<table>
<thead><tr><th>Category</th><th><span class="hidden">Bar</span></th><th>Score</th><th>Weight</th></tr></thead>
<tbody>${rows
    .map(
      (row) => `<tr${row === lowest ? ' class="lowest"' : ''}>
<td>${row.name}</td>
<td><span class="track${row.score === null ? ' track--none' : ''}">${row.score === null ? '' : `<i style="width:${Number(row.score)}%"></i>`}</span></td>
<td>${row.score === null ? 'Not scored' : Number(row.score)}</td>
<td>${row.score === null ? '' : `${Math.round(row.weight)}%`}</td>
</tr>`,
    )
    .join('')}</tbody>
</table>
<figcaption>Scores out of 100, bars from zero. Weights are rounded.${
    missing.length ? ` Not scored: ${missing.join(', ')}; the other weights were rescaled.` : ''
  }${lowest ? ` Highlighted: ${lowest.name}, the lowest score.` : ''}</figcaption>
</figure>`;
}

/** The audit's conclusion and first step. */
function bottomLine({ paragraphs, nextStep }: ClientInsights): string {
  const line = paragraphs.length
    ? `<div class="box bottom"><p class="label">Bottom line</p>${paragraphs.map((part) => `<p>${text(part)}</p>`).join('')}</div>`
    : '';
  const next = nextStep
    ? `<div class="box soft next"><p class="label">Next step</p><p>${text(nextStep)}</p></div>`
    : '';
  return line + next;
}

function summary(report: Report, { audited }: Names, insights: ClientInsights): string {
  const band = report.score === null ? undefined : ratingBand(report.score);
  return `<section class="part">
<h2>Where the homepage stands.</h2>
<p class="lead">${summaryLines(report, audited).map(text).join(' ')}</p>
${bottomLine(insights)}
<div class="pair">
<div class="box"><p class="label">Rating</p>
<p class="stat">${report.rating ? text(report.rating) : 'Not rated'}</p>
<p>${band ? `${band[0]} covers scores from ${band[1]} to ${band[2]}.` : 'No overall score was recorded.'}</p></div>
<div class="box"><p class="label">Test readiness</p>
<p class="stat">${verdictText(report.readiness.verdict)}</p>
<p>${text(readinessMeaning(report.readiness))}</p></div>
</div>
</section>`;
}

const NO_FINDINGS =
  '<div class="box soft"><p>The report lists no findings. That can mean the analysis stopped early, so do not read it as a clean result.</p></div>';

function priorities(items: ReturnType<typeof numbered>): string {
  if (items.length === 0) return `<section class="part"><h2>What to fix first.</h2>${NO_FINDINGS}</section>`;
  const top = items
    .slice(0, 3)
    .map(
      ({ finding, number }) => `<li class="box top">
<span class="rank">${number}</span>
<div><div class="tags">${chip(finding.priority)}<span class="tech">${said(finding.category)} · Effort: ${said(finding.effort)}</span></div>
<h3><a href="#finding-${number}">${text(finding.title)}</a></h3>
<p>${said(finding.fix)}</p></div>
</li>`,
    )
    .join('');
  const all = items
    .map(
      ({ finding, number }) => `<tr><td>${number}</td><td><a href="#finding-${number}">${text(finding.title)}</a></td>
<td>${chip(finding.priority)}</td><td>${said(finding.category)}</td><td>${said(finding.effort)}</td></tr>`,
    )
    .join('');
  return `<section class="part">
<h2>What to fix first.</h2>
<p class="lead">Highest priority first, in the order the audit listed them.</p>
<ol class="tops">${top}</ol>
<div class="all">
<h3>All findings in priority order</h3>
<table class="list">
<thead><tr><th>No.</th><th>Finding</th><th>Priority</th><th>Category</th><th>Effort</th></tr></thead>
<tbody>${all}</tbody>
</table>
</div>
</section>`;
}

/** `numberOf` gives a finding id its number, so each item can point at its finding. */
function outOfTen({ scores }: ClientInsights, numberOf: Map<string, number>): string {
  if (scores.length === 0) return '';
  const boxes = scores.map((score) => {
    const { heading, note } = reachWording(score);
    const items = score.toReach10
      .map((item) => {
        const number = item.findingId ? numberOf.get(item.findingId) : undefined;
        return `<li>${text(item.text)}${number ? ` (<a href="#finding-${number}">finding ${number}</a>)` : ''}</li>`;
      })
      .join('');
    return `<li class="box">
<div><h3>${SCORE_NAMES[score.key]}</h3><p class="outof__figure"><b>${text(score.value)}</b> out of 10</p><p class="note">${text(capitalised(score.basis))}.</p></div>
<div><p class="label">${heading}</p>${items ? `<ul class="plain">${items}</ul>` : ''}${note ? `<p class="${items ? 'note' : 'none'}">${note}</p>` : ''}</div>
</li>`;
  });
  return `<h3>Scores out of 10</h3>
<p class="note">A second view of the audit, speed and tracking, with what stands between each and 10. These are separate from the scores out of 100.</p>
<ul class="outof">${boxes.join('')}</ul>`;
}

function scoresPart(report: Report, insights: ClientInsights, numberOf: Map<string, number>): string {
  return `<section class="part">
<h2>How the homepage scores.</h2>
<h3>Category scores, out of 100</h3>
${categories(report)}
${outOfTen(insights, numberOf)}
</section>`;
}

function changeRow(entry: ClientChange, sharedMethod: boolean): string {
  const facts: [string, string][] = [...entry.facts, ...(entry.method && !sharedMethod ? [['Method', entry.method] as [string, string]] : [])];
  const steps = entry.steps.length
    ? `<p><span class="label">Steps</span></p><ol class="steps">${entry.steps.map((step) => `<li>${text(step)}</li>`).join('')}</ol>`
    : '';
  const cited = entry.findings.map((number) => `<a href="#finding-${number}">${number}</a>`).join(', ');
  return `<tr><td class="ref">${entry.ref ? text(entry.ref) : ''}</td>
<td><p class="change__title">${text(entry.title)}</p>${entry.change ? `<p>${text(entry.change)}</p>` : ''}${facts
    .map(([name, value]) => `<p><span class="label">${name}</span> ${text(value)}</p>`)
    .join('')}${steps}</td>
<td>${entry.priority ? chip(entry.priority) : ''}</td><td>${cited}</td></tr>`;
}

/** The experiment plan or proposed changes, then how to check them without an A/B test. */
function nextChanges({ plan, research }: ClientInsights): string {
  if (!plan && !research) return '';
  let changes = '';
  if (plan) {
    const [first] = plan.entries;
    // One method for every entry is said once, not on every row.
    const shared = plan.entries.length > 1 && plan.entries.every((entry) => entry.method === first.method) ? first.method : null;
    const notes = [plan.note, shared ? `The method recorded for each is: ${shared}.` : ''].filter(Boolean).join(' ');
    const column = plan.source === 'action-plan' ? 'Proposed change' : 'Experiment';
    changes = `<h2>${plan.title}.</h2>
${notes ? `<p class="lead">${text(notes)}</p>` : ''}
<table class="list changes">
<thead><tr><th>Ref</th><th>${column}</th><th>Priority</th><th>Finding</th></tr></thead>
<tbody>${plan.entries.map((entry) => changeRow(entry, shared !== null)).join('')}</tbody>
</table>`;
  }
  const checks = research
    ? `<div class="keep research"><h2>${text(research.title.replace(/\.$/, ''))}.</h2>
<ul class="gaps">${research.items
        .map((item) => `<li class="box soft">${item.title ? `<strong>${text(item.title)}:</strong> ` : ''}${text(item.text)}</li>`)
        .join('')}</ul></div>`
    : '';
  return `<section class="part">
${changes}
${checks}
</section>`;
}

type Cited = { shot: Shot; letter: string; index: number; title: string; numbers: number[] };

function shotTitle(name: string): string {
  const [, page, kind] = name.split('/').length === 3 ? name.split('/') : ['', '', name];
  const where = page === 'home' ? 'Homepage' : `Page "${page}"`;
  const what = /^desktop/i.test(kind)
    ? 'on desktop, first screen'
    : /^mobile-full/i.test(kind)
      ? 'on a phone, whole page'
      : 'on a phone, first screen';
  return `${where} ${what}`;
}

/** The screenshots the findings cite, each once, lettered in the order they are first cited. */
function citedShots(items: ReturnType<typeof numbered>, shots: Assets['shots']): Map<string, Cited> {
  const cited = new Map<string, Cited>();
  for (const { finding, number } of items) {
    const name = finding.evidence_image;
    const shot = shots.get(name);
    if (!shot) continue;
    const known = cited.get(name);
    if (known) known.numbers.push(number);
    else {
      const index = cited.size;
      const letter = index < 26 ? String.fromCharCode(65 + index) : String(index + 1);
      cited.set(name, { shot, letter, index, title: shotTitle(name), numbers: [number] });
    }
  }
  return cited;
}

/** The picture itself, drawn as a background so that the file holds each screenshot once. */
function picture({ index, shot, title }: Cited, maxWidth: number, maxHeight: number, gap: number): string {
  const { width, height, columns } = slices(shot, maxWidth, maxHeight, gap);
  const mm = (value: number) => `${value.toFixed(2)}mm`;
  const label = text(`Screenshot: ${title}`);
  return `<div class="picture" style="column-gap:${mm(gap)}" role="img" aria-label="${label}">${Array.from(
    { length: columns },
    (_, column) =>
      `<div class="slice shot-${index}" style="width:${mm(width)};height:${mm(height)};background-size:${mm(width)} ${mm(height * columns)};background-position:0 ${mm(-height * column)}"></div>`,
  ).join('')}</div>`;
}

function findingBlocks(items: ReturnType<typeof numbered>, cited: Map<string, Cited>): string {
  if (items.length === 0) return '';
  const blocks = items.map(({ finding, number }) => {
    const shot = cited.get(finding.evidence_image);
    const evidence = shot
      ? `<figure>${picture(shot, 46, 51, 1.2)}<figcaption><a href="#shot-${shot.letter}">Screenshot ${shot.letter}</a>: ${text(shot.title)}</figcaption></figure>`
      : '';
    return `<article class="box finding" id="finding-${number}">
<div class="tags"><span class="rank">${number}</span>${chip(finding.priority)}<span class="tech">${said(finding.category)} · Effort: ${said(finding.effort)}</span></div>
<h3>${text(finding.title)}</h3>
<div class="finding__body${shot ? ' finding__body--shot' : ''}">
<div>
<p class="label">Problem</p><p>${said(finding.problem)}</p>
<p class="label">Why it costs sales</p><p>${said(finding.why_it_costs_sales)}</p>
<p class="label">Fix</p><p>${said(finding.fix)}</p>
${shot ? '' : '<p class="none">No screenshot is attached to this finding.</p>'}
</div>
${evidence}
</div>
</article>`;
  });
  // The heading is held together with the first finding, so it is never left at the foot of a page.
  return `<section class="part">
<div class="keep"><h2>Findings in detail.</h2>${blocks[0]}</div>
${blocks.slice(1).join('')}
</section>`;
}

function evidencePages(cited: Map<string, Cited>): string {
  if (cited.size === 0) return '';
  const blocks = [...cited.values()].map((entry) => {
    const phone = entry.shot.height > entry.shot.width;
    const tall = entry.shot.height / entry.shot.width > 2.6;
    return `<figure class="evidence" id="shot-${entry.letter}">
<h3>Screenshot ${entry.letter}: ${text(entry.title)}</h3>
<p>Cited by ${entry.numbers.length === 1 ? 'finding' : 'findings'} ${entry.numbers.map((n) => `<a href="#finding-${n}">${n}</a>`).join(', ')}.${
      tall ? ' The page is shown in columns: read each from top to bottom, left to right.' : ''
    }</p>
${picture(entry, 178, phone && !tall ? 104 : 200, 4)}
</figure>`;
  });
  return `<section class="part">
<div class="keep"><h2>Screenshot evidence.</h2>${blocks[0]}</div>
${blocks.slice(1).join('')}
</section>`;
}

const LAB: [key: string, label: string][] = [
  ['LCP', 'Largest contentful paint'],
  ['CLS', 'Layout shift'],
  ['TBT', 'Total blocking time'],
  ['FCP', 'First contentful paint'],
  ['TTFB', 'Time to first byte'],
  ['Requests', 'Requests'],
  ['Transfer', 'Transferred'],
];

function speed({ speed }: Report): string {
  if (!speed) {
    return '<div class="box soft"><p>Speed was not measured, so there are no figures to show.</p></div>';
  }
  const measured = LAB.flatMap(([key, label]) => {
    const raw = speed.lab[key];
    if (!raw) return [];
    const { value, unit, rating } = parseMeasure(raw);
    return [
      `<li class="box"><span class="label">${label}</span><b>${text(value)}${unit ? ` <small>${text(unit)}</small>` : ''}</b>${rating ? `<span>${text(rating)}</span>` : ''}</li>`,
    ];
  });
  const field = speed.field_data
    ? `<ul class="plain">${Object.entries(speed.field_data)
        .map(
          ([name, metric]) =>
            `<li>${text(name)}: ${text(metric.p75.toLocaleString('en-GB'))}${metric.unit ? ` ${text(metric.unit)}` : ''}${metric.rating ? `, ${text(sentenceCase(metric.rating).toLowerCase())}` : ''}</li>`,
        )
        .join('')}</ul><p>75th percentile of real visits${speed.field_data_scope === 'origin' ? ', whole site' : speed.field_data_scope === 'url' ? ', this page' : ''}.</p>`
    : '<p>Not available. These figures do not show what real visitors experience.</p>';
  const load = speed.strategy === 'mobile' || speed.strategy === 'desktop' ? `${speed.strategy} ` : '';
  return `${measured.length ? `<ul class="metrics">${measured.join('')}</ul><p class="note">Lab figures come from one ${load}load. They vary between runs and are not what visitors measure.</p>` : ''}
<div class="box"><p class="label">Real-user data</p>${field}</div>`;
}

/** Which tags load and what would let us see more. The raw issue list is not reviewed, so it is not printed. */
function tracking({ tracking }: Report): string {
  if (!tracking) {
    return '<div class="box soft"><p>Tracking was not checked. This does not mean the homepage has no analytics.</p></div>';
  }
  const { has_analytics, tools, access_requests } = tracking;
  const rows = tools
    .map(
      (tool) =>
        `<tr><td>${text(tool.vendor)}</td><td>${tool.ids.length ? `<code>${text(tool.ids.join(', '))}</code>` : 'No ID seen'}</td></tr>`,
    )
    .join('');
  return `<div class="box">
<p class="label">Tools seen on the homepage</p>
<p>${has_analytics ? 'Analytics was seen loading.' : 'No analytics tool was seen loading, so visits and conversions may not be recorded.'}</p>
${rows ? `<table class="list"><thead><tr><th>Tool</th><th>ID</th></tr></thead><tbody>${rows}</tbody></table>` : '<p>No tools are listed.</p>'}
<p class="note">The audit sees which tags load, not the numbers behind them.</p>
</div>
${access_requests.length ? `<div class="box soft"><p class="label">Access that would let us check more</p><ul class="plain">${access_requests.map((request) => `<li>${text(request)}</li>`).join('')}</ul></div>` : ''}`;
}

function gaps(job: Job, lines: string[]): string {
  const list = lines.length
    ? `<ul class="gaps">${lines.map((line) => `<li class="box soft">${text(line)}</li>`).join('')}</ul>`
    : '<div class="box soft"><p>No limits were recorded for this audit.</p></div>';
  return `<section class="part">
<h2>What we could not check.</h2>
<p class="lead">The limits of this audit. Read the findings with these in mind.</p>
${list}
<div class="box closing">
<p class="wordmark">Geeks of Digital</p>
<p>Hyper-specialised in measurement. Nothing else.</p>
${job.sample ? '<p><strong>This is a sample report, not an audit of your website.</strong></p>' : ''}
</div>
</section>`;
}

/** The longest address printed in full: a longer one would push the cover onto a second page. */
const MOST_ADDRESS = 80;

export function buildDocument(job: Job, report: Report, assets: Assets): string {
  const site = short(siteLabel(job.url), MOST_ADDRESS);
  const names = { site, audited: job.sample ? short(siteLabel(job.sample.source), MOST_ADDRESS) : site };
  const items = numbered(report);
  const cited = citedShots(items, assets.shots);
  const numberOf = new Map(items.map(({ finding, number }) => [finding.id, number]));
  const insights = clientInsights(report, numberOf);
  // A screenshot the report counts as present may still be one this file is not allowed to embed.
  const omitted = items
    .filter(({ finding }) => finding.evidence_image && !assets.shots.has(finding.evidence_image))
    .map(({ number }) => `The screenshot for finding ${number} could not be included in this PDF.`);
  const title = `${job.sample ? 'SAMPLE: ' : ''}Homepage audit of ${site} · Geeks of Digital`;
  const shotRules = [...cited.values()].map(({ index, shot }) => `.shot-${index} { background-image: url(${shot.uri}); }`);

  return `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'">
<title>${text(title)}</title>
<style>
${assets.css}
${pageMargins(job, names, assets.logo)}
${shotRules.join('\n')}
</style>
</head>
<body>
${job.sample ? '<div class="watermark" aria-hidden="true">SAMPLE</div>' : ''}
${cover(job, report, names, assets.logo)}
${summary(report, names, insights)}
${scoresPart(report, insights, numberOf)}
${priorities(items)}
${findingBlocks(items, cited)}
${evidencePages(cited)}
${nextChanges(insights)}
<section class="part">
<div class="keep"><h2>Speed.</h2>${speed(report)}</div>
<div class="keep tracking"><h2>Tracking.</h2>${tracking(report)}</div>
</section>
${gaps(job, [...clientGaps(report, numberOf), ...omitted])}
</body>
</html>`;
}
