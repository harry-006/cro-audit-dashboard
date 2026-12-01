import type { Finding, Report } from './types';

// The report sections that come from the written audit rather than findings.json. Every file read
// here is untrusted and its wording varies between runs: nothing here throws, text is returned as
// plain strings (never HTML), and anything the files do not say stays null or empty.
//
// A file whose text can come out of this module must also be in the email check (OUTPUTS in
// report.ts) and, for sample reports, in PARTS in sample.ts.

export type Experiment = {
  /** "E1" from experiments.json, or the action plan's "H-1". Null when the file gives none. */
  id: string | null;
  title: string;
  priority: 'Critical' | 'High' | 'Medium' | 'Low' | null;
  hypothesis: string | null;
  /** Ids that exist in `report.findings`. */
  findingIds: string[];
  /** The change as written in ACTION-PLAN.md. Always null for experiments.json entries. */
  change: string | null;
  steps: string[];
  metric: string | null;
  duration: string | null;
  /** When to call it. */
  decide: string | null;
  /** For example "ship + baseline" or "usability test". */
  method: string | null;
};

export type ExperimentPlan = {
  /**
   * "experiments.json" is a written plan. "action-plan" is read from ACTION-PLAN.md: its test
   * backlog if it has one, otherwise its action items, which usually give only a title, findings,
   * change and method, with no hypothesis, metric, duration or decision rule.
   */
  source: 'experiments.json' | 'action-plan';
  experiments: Experiment[];
};

export type ResearchPlan = {
  /** The heading used in ACTION-PLAN.md, such as "Research Plan". */
  heading: string;
  items: { title: string | null; text: string }[];
};

export type ScoreOutOfTen = {
  key: 'audit' | 'speed' | 'tracking';
  /** 0 to 10, at most one decimal. */
  value: number;
  basis: string;
  /** What stands between the site and 10. Empty means nothing was listed, not that nothing is wrong. */
  toReach10: { findingId: string | null; text: string }[];
};

export type ReviewSummary = {
  /** From the "Status:" line of the review file. */
  status: 'complete' | 'partial' | null;
  /** Null when no counts could be read; a single null means that verdict was not stated. */
  counts: Record<'confirmed' | 'downgraded' | 'reworded' | 'rejected', number | null> | null;
  /** "summary" is the review's own totals line; "table" means its verdict rows were counted. */
  countsFrom: 'summary' | 'table' | null;
  rejected: { id: string; title: string | null; reason: string | null }[];
  /** Sentences under "Gaps in this audit" that mention rejected items, as the audit wrote them. */
  gapNotes: string[];
};

export type Insights = {
  /** Paragraphs separated by a blank line. */
  bottomLine: string | null;
  /**
   * "stated": labelled as the next step. "bottom-line": the closing "First ..." sentence of the
   * bottom line, so it repeats text already in `bottomLine`.
   */
  nextStep: { text: string; source: 'stated' | 'bottom-line' } | null;
  experimentPlan: ExperimentPlan | null;
  /** How to check changes when there is too little traffic to A/B test. */
  research: ResearchPlan | null;
  /** In the order audit, speed, tracking. A score the files cannot give is left out. */
  scores: ScoreOutOfTen[];
  review: ReviewSummary | null;
};

/** Reads a file in the audit folder by relative name; null when there is none. May throw. */
export type ReadText = (name: string) => Promise<string | null>;

export type InsightInput = Pick<Report, 'score' | 'categories' | 'readiness' | 'findings' | 'speed' | 'gaps'>;

/** A real audit file is some tens of kilobytes. Anything far larger is treated as absent. */
const MAX_CHARS = 1_000_000;

const PRIORITIES = ['Critical', 'High', 'Medium', 'Low'] as const;
/** Control characters and the overrides that reorder text. Tabs and line breaks stay. */
const HIDDEN = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;

/** Markdown as plain text: code and bold marks removed, links written as "label (address)". */
export function plain(text: string): string {
  return text
    .replace(HIDDEN, '')
    .replace(/\[([^[\]\n]{1,500})\]\(([^()\s]{1,2000})\)/g, '$1 ($2)')
    .replace(/\*\*|`/g, '');
}

/** One trimmed line of plain text, or null when nothing is left. */
const line = (text: string): string | null => plain(text).replace(/\s+/g, ' ').trim() || null;

// ---- Markdown ---------------------------------------------------------------

const HEADING = /^(#{1,6})[ \t]+([\s\S]*)$/;
const RULE = /^(?:-{3,}|\*{3,}|_{3,})[ \t]*$/;
const BULLET = /^(?:[-*+]|\d{1,3}[.)])[ \t]+/;
const TABLE_ROW = /^[ \t]*\|/;

type Section = { heading: string; lines: string[] };

const linesOf = (text: string) => text.split(/\r?\n/);

/** Each section whose heading is accepted, up to the next heading of the same or a higher level. */
function sections(lines: string[], accept: (heading: string, level: number) => boolean): Section[] {
  const found: Section[] = [];
  let open: { level: number; section: Section } | null = null;
  for (const text of lines) {
    const match = HEADING.exec(text);
    const level = match?.[1].length ?? 0;
    if (open && ((match && level <= open.level) || RULE.test(text))) open = null;
    if (open) open.section.lines.push(text);
    else if (match && accept(match[2].trim(), level)) {
      open = { level, section: { heading: match[2].trim(), lines: [] } };
      found.push(open.section);
    }
  }
  return found;
}

/**
 * List items and paragraphs, or list items only. Indented and wrapped lines stay with the item they
 * follow, joined by `join`.
 */
function entries(lines: string[], { listOnly = false, join = ' ' } = {}): string[] {
  const found: string[] = [];
  let open = false;
  for (const raw of lines) {
    const text = raw.trim();
    if (!text || HEADING.test(raw) || TABLE_ROW.test(raw)) {
      open = false;
    } else if (BULLET.test(raw)) {
      found.push(text.replace(BULLET, ''));
      open = true;
    } else if (open) {
      found[found.length - 1] += join + text.replace(BULLET, '');
    } else if (!listOnly) {
      found.push(text.replace(BULLET, ''));
      open = true;
    }
  }
  return found;
}

/** The cells of one table row. A pipe that is escaped or inside code does not split. */
function cells(row: string): string[] {
  const found: string[] = [];
  let cell = '';
  let code = false;
  const text = row.trim();
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === '\\' && text[i + 1] === '|') {
      cell += '|';
      i++;
    } else if (char === '|' && !code) {
      found.push(cell.trim());
      cell = '';
    } else {
      if (char === '`') code = !code;
      cell += char;
    }
  }
  found.push(cell.trim());
  // The outer pipes leave an empty cell at each end.
  if (text.startsWith('|')) found.shift();
  if (found.at(-1) === '') found.pop();
  return found;
}

type Table = { header: string[]; rows: string[][] };

function tables(lines: string[]): Table[] {
  const found: Table[] = [];
  for (let i = 0; i + 1 < lines.length; i++) {
    if (!TABLE_ROW.test(lines[i]) || !/^[ \t]*\|[-:| \t]+$/.test(lines[i + 1])) continue;
    const table: Table = { header: cells(lines[i]).map((c) => plain(c).trim()), rows: [] };
    for (i += 2; i < lines.length && TABLE_ROW.test(lines[i]); i++) table.rows.push(cells(lines[i]));
    found.push(table);
    i--;
  }
  return found;
}

/** "**Title:** text" or "**Title** - text" split in two. */
function lead(text: string): { title: string | null; rest: string } {
  const match = /^\*\*([^*\n]{1,200})\*\*/.exec(text);
  if (!match) return { title: null, rest: text };
  const title = line(match[1].replace(/[:.]\s*$/, ''));
  const rest = text.slice(match[0].length).replace(/^\s*(?:[:\u2013\u2014-]\s*)?/, '');
  return { title, rest };
}

// ---- Bottom line and next step ----------------------------------------------

const BOTTOM = /^(?:the )?bottom line\b/i;
const NEXT_HEADING = /^(?:(?:the|your|recommended) )?next steps?\b/i;
const NEXT_LABEL = /^(?:\*\*)?(?:(?:recommended|your|the) )?next steps?(?:\*\*)?[ \t]*:(?:\*\*)?/i;
/** The report template closes the bottom line with what to do first. */
const DO_FIRST = /^(?:first|start|begin|next)\b|\b(?:do|fix|ship|tackle|start with) (?:this |that |it )?first\b/i;

function paragraphs(lines: string[]): string[] {
  const found: string[] = [];
  let open = false;
  for (const raw of lines) {
    const text = raw.trim();
    if (!text || HEADING.test(raw)) {
      open = false;
    } else if (!open || BULLET.test(text) || NEXT_LABEL.test(text.replace(BULLET, ''))) {
      found.push(text.replace(BULLET, ''));
      open = true;
    } else {
      found[found.length - 1] += ` ${text}`;
    }
  }
  return found;
}

function readBottomLine(audit: string, plan: string): Pick<Insights, 'bottomLine' | 'nextStep'> {
  const auditLines = linesOf(audit);
  const section = sections(auditLines, (heading) => BOTTOM.test(heading))[0];
  let parts = section ? paragraphs(section.lines) : [];
  if (!section) {
    // Some reports label a single paragraph instead of giving it a heading.
    const label = /^\*\*(?:the )?bottom line(?::\*\*|\*\*:)/i;
    const labelled = paragraphs(auditLines).find((text) => label.test(text));
    if (labelled) parts = [labelled.replace(label, '')];
  }

  let stated: string | null = null;
  const body: string[] = [];
  for (const part of parts) {
    if (NEXT_LABEL.test(part)) stated ??= line(part.replace(NEXT_LABEL, ''));
    else {
      const text = line(part);
      if (text) body.push(text);
    }
  }
  for (const lines of [auditLines, linesOf(plan)]) {
    if (stated) break;
    const own = sections(lines, (heading) => NEXT_HEADING.test(heading))[0];
    if (own) stated = entries(own.lines).map(line).filter(Boolean).join('\n') || null;
  }

  const bottomLine = body.join('\n\n') || null;
  if (stated) return { bottomLine, nextStep: { text: stated, source: 'stated' } };
  const last = body.at(-1)?.split(/(?<=[.!?])\s+(?=["'(\[]?[A-Z])/).at(-1);
  return { bottomLine, nextStep: last && DO_FIRST.test(last) ? { text: last, source: 'bottom-line' } : null };
}

// ---- Research plan ----------------------------------------------------------

const RESEARCH = /\bresearch\b|\bhow (?:we|to) (?:verify|check)\b/i;

function researchItems(lines: string[]): ResearchPlan['items'] {
  const item = (raw: string): ResearchPlan['items'] => {
    const { title, rest } = lead(raw);
    const text = line(rest);
    if (text) return [{ title, text }];
    return title ? [{ title: null, text: title }] : [];
  };
  const first = lines.findIndex((text) => HEADING.test(text));
  const before = first === -1 ? lines : lines.slice(0, first);
  const found = entries(before).flatMap(item);
  for (const table of tables(before)) {
    for (const row of table.rows) found.push(...item(row.filter(Boolean).join(' · ')));
  }
  if (first === -1) return found;
  // Sub-headings: one item each.
  let title: string | null = null;
  let body: string[] = [];
  const flush = () => {
    const text = entries(body).map(line).filter(Boolean).join('\n');
    if (text) found.push({ title, text });
    else if (title) found.push({ title: null, text: title });
    body = [];
  };
  for (const text of lines.slice(first)) {
    const match = HEADING.exec(text);
    if (match) {
      flush();
      title = line(match[2]);
    } else body.push(text);
  }
  flush();
  return found;
}

function readResearch(plan: string): ResearchPlan | null {
  const found = sections(
    linesOf(plan),
    (heading, level) => level >= 2 && level <= 3 && !heading.startsWith('[') && RESEARCH.test(heading),
  );
  for (const section of found) {
    const items = researchItems(section.lines);
    if (items.length) return { heading: line(section.heading) ?? 'Research', items };
  }
  return null;
}

// ---- Experiments ------------------------------------------------------------

type Obj = Record<string, unknown>;
const isObject = (value: unknown): value is Obj =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function tryJson(text: string | null): unknown {
  try {
    return text === null ? undefined : JSON.parse(text);
  } catch {
    return undefined;
  }
}

const priorityOf = (value: string): Experiment['priority'] =>
  PRIORITIES.find((known) => known.toLowerCase() === value.trim().toLowerCase()) ?? null;

/** The known finding ids named in a text, in order of appearance. */
function idsIn(text: string, known: Map<string, string>): string[] {
  const words = text.match(/[A-Za-z0-9]+(?:[-_.][A-Za-z0-9]+)*/g) ?? [];
  return [...new Set(words.flatMap((word) => known.get(word.toLowerCase()) ?? []))];
}

const knownIds = (findings: Pick<Finding, 'id'>[]) => new Map(findings.map((f) => [f.id.toLowerCase(), f.id]));

/** The experiment method must follow the readiness verdict: no A/B test on a site that cannot run one. */
const barred = (method: string | null, verdict: string) =>
  verdict === 'NOT_TESTABLE' &&
  /\bA\/B\b|\bsplit[- ]test/i.test(method ?? '') &&
  !/synthetic|\b(?:no|not an?|without(?: an?)?) (?:A\/B|split)/i.test(method ?? '');

const asText = (value: unknown) =>
  typeof value === 'string' ? line(value) : typeof value === 'number' ? String(value) : null;
const asList = (value: unknown) =>
  (Array.isArray(value) ? value : [value]).map(asText).filter((v): v is string => v !== null);

const planEntries = (data: unknown): unknown[] | null =>
  Array.isArray(data) ? data : isObject(data) && Array.isArray(data.experiments) ? data.experiments : null;

/**
 * The usable entries of experiments.json (shape of skills/cro/scripts/results_hub.py, plus
 * "findings"). An entry needs a title and a hypothesis.
 */
function fromJson(data: unknown, findings: Pick<Finding, 'id'>[], verdict: string): Experiment[] {
  const known = knownIds(findings);
  return (planEntries(data) ?? []).flatMap((entry) => {
    if (!isObject(entry)) return [];
    const title = asText(entry.title);
    const hypothesis = asText(entry.hypothesis);
    const method = asText(entry.method);
    if (!title || !hypothesis || barred(method, verdict)) return [];
    // "evidence" holds result keys such as "audit", but a finding id there counts too.
    const references = [...asList(entry.findings ?? []), ...asList(entry.evidence ?? [])];
    return {
      id: asText(entry.id),
      title,
      priority: priorityOf(asText(entry.priority) ?? ''),
      hypothesis,
      findingIds: idsIn(references.join(' '), known),
      change: null,
      steps: asList(entry.steps ?? []),
      metric: asText(entry.metric),
      duration: asText(entry.duration),
      decide: asText(entry.decide),
      method,
    };
  });
}

/**
 * What is wrong with experiments.json, for the repair session. These never fail an audit and never
 * quote the file.
 */
export function experimentProblems(text: string | null, findingsText: string | null): string[] {
  if (text === null) return ['experiments.json was not written.'];
  const list = planEntries(tryJson(text));
  if (!list) return ['experiments.json is not a JSON list of experiments.'];
  if (list.length === 0) return ['experiments.json holds no experiments.'];
  const report = tryJson(findingsText);
  const given = isObject(report) ? report : {};
  const readiness = isObject(given.readiness) ? given.readiness : {};
  const known = knownIds(
    (Array.isArray(given.findings) ? given.findings : []).flatMap((f) =>
      isObject(f) && typeof f.id === 'string' ? [{ id: f.id }] : [],
    ),
  );
  return list.flatMap((entry, index) => {
    const label = `experiments.json: experiment ${index + 1}`;
    if (!isObject(entry)) return [`${label} must be an object.`];
    const missing = ['id', 'title', 'hypothesis', 'method', 'metric', 'duration', 'decide'].filter(
      (key) => !asText(entry[key]),
    );
    if (asList(entry.steps ?? []).length === 0) missing.push('steps');
    const problems = missing.length ? [`${label} needs ${missing.join(', ')}.`] : [];
    if (known.size && idsIn(asList(entry.findings ?? []).join(' '), known).length === 0) {
      problems.push(`${label} needs a "findings" list with ids from findings.json.`);
    }
    if (barred(asText(entry.method), String(readiness.verdict))) {
      problems.push(`${label} uses an A/B test, but the site is NOT_TESTABLE.`);
    }
    return problems;
  });
}

const FIELDS = [
  ['hypothesis', /^hypothesis$/i],
  ['change', /^(?:fix|change|what to change|proposed change|variant)$/i],
  ['method', /^(?:how to validate|validation|validate|method)$/i],
  ['metric', /^(?:(?:primary |success )?metric|kpi|measure|what we measure)$/i],
  ['duration', /^(?:duration|run ?time|how long|length)$/i],
  ['decide', /^(?:decide|decision(?: rule)?|when to (?:call|decide|stop)(?: it)?|when we call it|stop(?:ping)? rule)$/i],
  ['steps', /^(?:steps|how to run(?: it)?)$/i],
  ['findings', /^(?:findings?(?: ids?)?|supporting findings?)$/i],
  ['priority', /^priority$/i],
  ['title', /^(?:title|test|experiment|idea)$/i],
] as const;
type Field = (typeof FIELDS)[number][0];
const fieldFor = (label: string) => FIELDS.find(([, pattern]) => pattern.test(label.trim()))?.[0];

/** Any bold label ends the field before it. Without bold, only the usual labels count. */
const LABEL = new RegExp(
  String.raw`\*\*([^*\n:]{1,60}):\*\*|\*\*([^*\n:]{1,60})\*\*[ \t]*:|` +
    String.raw`(?:^[ \t]*(?:(?:[-*+]|\d{1,3}[.)])[ \t]+)?|[·|][ \t]*)` +
    '(hypothesis|fix|change|evidence|effort|how to validate|validation|method|primary metric|success metric|metric|' +
    'duration|how long|decision rule|decision|decide|when to call it|steps|how to run it|findings?|priority)[ \\t]*:',
  'gim',
);

/** A line holding only the list mark or separator that came before the next label. */
const LEFTOVER = /^(?:[-*+·|]|\d{1,3}[.)])?$/;

function trimValue(value: string): string {
  const lines = value.split('\n');
  while (lines.length && LEFTOVER.test(lines[lines.length - 1].trim())) lines.pop();
  const text = lines.join('\n').trimEnd();
  return /[·|]$/.test(text) ? text.slice(0, -1).trimEnd() : text;
}

/** The labelled fields of one block, and the text before the first label. */
function fields(block: string): { found: Partial<Record<Field, string>>; before: string } {
  const marks = [...block.matchAll(LABEL)];
  const found: Partial<Record<Field, string>> = {};
  marks.forEach((mark, i) => {
    const name = fieldFor(mark[1] ?? mark[2] ?? mark[3]);
    const value = trimValue(block.slice(mark.index + mark[0].length, marks[i + 1]?.index));
    if (name && value.trim() && !(name in found)) found[name] = value;
  });
  return { found, before: block.slice(0, marks[0]?.index) };
}

type Draft = {
  id: string | null;
  title: string;
  priority: Experiment['priority'];
  body: string;
  /** From a test backlog, where a title and plain prose are enough. */
  backlog: boolean;
};

/** Null for an action item that says nothing about what to change or how to check it. */
function toExperiment({ id, title, priority, body, backlog }: Draft, known: Map<string, string>): Experiment | null {
  const { found, before } = fields(body);
  let heading = title.trim();
  const trailing = /\(([^()]{1,200})\)$/.exec(heading);
  const inTitle = idsIn(heading, known);
  // "(F-04, F-05)" at the end of a title is a reference, not part of the name.
  if (trailing && idsIn(trailing[1], known).length && /^(?:[A-Za-z]{1,3}-?\d{1,4}|and|[\s,&/+])+$/.test(trailing[1])) {
    heading = heading.slice(0, trailing.index).trim();
  }
  const name = line(heading);
  if (!name) return null;
  const value = (key: Field) => line(found[key] ?? '');
  const stated = /\bBecause\b[^\n]{0,600}?\bwe believe\b[^\n]{0,600}/.exec(before)?.[0];
  const labelled = idsIn(found.findings ?? '', known);
  const own = idsIn(id ?? '', known);
  const findingIds = [inTitle, labelled, own, idsIn(body, known)].find((ids) => ids.length) ?? [];
  // A backlog entry with no labelled fields describes its change in plain words.
  const unlabelled = backlog && !stated && Object.keys(found).length === 0 ? line(before) : null;
  const prose = unlabelled === name ? null : unlabelled;
  const experiment: Experiment = {
    id,
    title: name,
    priority: priority ?? priorityOf(value('priority') ?? ''),
    hypothesis: value('hypothesis') ?? line(stated ?? ''),
    findingIds,
    change: value('change') ?? prose,
    steps: entries(linesOf(found.steps ?? '')).map(line).filter((s): s is string => s !== null),
    metric: value('metric'),
    duration: value('duration'),
    decide: value('decide'),
    method: value('method'),
  };
  const { hypothesis, change, method, metric, steps } = experiment;
  return backlog || hypothesis || change || method || metric || steps.length ? experiment : null;
}

const BACKLOG = /\bA\/B tests?\b|\btest backlog\b|\bbig[- ]swing\b|\bexperiments?\b/i;
/** "[H-1] Title" or "E1: Title". */
const ITEM_ID = /^(?:\[([A-Za-z]{1,3}-?\d{1,4})\]|([A-Z]{1,2}-?\d{1,3})[ \t]*[:.\u2013\u2014])[ \t]*/;

function split(heading: string): { id: string | null; title: string } {
  const match = ITEM_ID.exec(heading);
  return match
    ? { id: match[1] ?? match[2], title: heading.slice(match[0].length) }
    : { id: null, title: heading };
}

/** A backlog written without sub-headings: one experiment per table row or list item. */
function looseDrafts(lines: string[]): Draft[] {
  const rows = tables(lines).flatMap(({ header, rows }) =>
    rows.map((row): Draft => {
      const labels = header.map((h) => h.replace(/\([^()]*\)/g, '').trim());
      const named = (field: Field) => row[labels.findIndex((l) => fieldFor(l) === field)] ?? '';
      const id = row[header.findIndex((h) => /^(?:id|#)$/i.test(h))] ?? '';
      return {
        id: line(id),
        title: named('title') || named('change') || named('hypothesis'),
        priority: priorityOf(named('priority')),
        body: row.map((cell, i) => (labels[i] ? `**${labels[i]}:** ${cell}` : '')).join('\n'),
        backlog: true,
      };
    }),
  );
  // Paragraphs here introduce the list; they are not tests.
  const listed = entries(lines, { listOnly: true, join: '\n' }).map((text): Draft => {
    const { title, rest } = lead(text);
    const head = split(title ?? rest.split('\n')[0].split(/(?<=[.!?])\s/)[0]);
    return { ...head, priority: null, body: rest, backlog: true };
  });
  return [...rows, ...listed];
}

function fromActionPlan(plan: string, findings: Pick<Finding, 'id'>[]): Experiment[] {
  const known = knownIds(findings);
  const drafts: Draft[] = [];
  let priority: Experiment['priority'] = null;
  let backlog = false;
  let loose: string[] = [];
  let headed = false;
  let open: { draft: Draft; lines: string[] } | null = null;
  const close = () => {
    if (open) drafts.push({ ...open.draft, body: open.lines.join('\n') });
    open = null;
  };
  const endSection = () => {
    close();
    if (backlog && !headed) drafts.push(...looseDrafts(loose));
    loose = [];
    headed = false;
  };
  for (const text of linesOf(plan)) {
    const match = HEADING.exec(text);
    if (!match) {
      if (open) open.lines.push(text);
      else loose.push(text);
      continue;
    }
    const heading = match[2].trim();
    if (match[1].length <= 2) {
      endSection();
      priority = priorityOf(heading.split(/[\s(:]/)[0]);
      backlog = BACKLOG.test(heading) && !RESEARCH.test(heading);
      continue;
    }
    close();
    const head = split(heading);
    if (priority || backlog || heading.startsWith('[')) {
      headed = true;
      open = { draft: { ...head, priority, body: '', backlog }, lines: [] };
    }
  }
  endSection();
  const experiments = (backlog: boolean) =>
    drafts.filter((d) => d.backlog === backlog).flatMap((draft) => toExperiment(draft, known) ?? []);
  // A test backlog is the experiment plan. Without one, the action items are all there is.
  const planned = experiments(true);
  return planned.length ? planned : experiments(false);
}

function readExperimentPlan(json: string, plan: string, report: InsightInput): ExperimentPlan | null {
  const written = fromJson(tryJson(json), report.findings, report.readiness.verdict);
  if (written.length) return { source: 'experiments.json', experiments: written };
  const derived = fromActionPlan(plan, report.findings);
  return derived.length ? { source: 'action-plan', experiments: derived } : null;
}

// ---- Scores out of 10 -------------------------------------------------------

/** Good and poor limits, as in results_hub.py. TBT stands in for INP. */
const LIMITS = [
  ['LCP', 2.5, 4, ' s'],
  ['CLS', 0.1, 0.25, ''],
  ['TBT', 200, 600, ' ms'],
] as const;

/**
 * The rule of score_for() in skills/cro/scripts/results_hub.py. The dashboard captures one page,
 * so the speed score covers the home page only.
 */
export function scoresOutOfTen(report: Pick<Report, 'score' | 'categories' | 'findings' | 'speed'>): ScoreOutOfTen[] {
  const fixes = (keep: (finding: Finding) => boolean) =>
    report.findings.filter(keep).map((f) => ({ findingId: f.id, text: line(f.title) ?? f.id }));
  const scores: ScoreOutOfTen[] = [];

  if (report.score !== null) {
    scores.push({
      key: 'audit',
      value: report.score / 10,
      basis: 'overall score out of 100, divided by ten',
      toReach10: fixes((f) => f.priority === 'Critical' || f.priority === 'High'),
    });
  }

  const points: number[] = [];
  const measured: string[] = [];
  const misses: ScoreOutOfTen['toReach10'] = [];
  for (const [name, good, poor, unit] of LIMITS) {
    const shown = report.speed?.lab[name] ?? '';
    const value = Number(/^\s*([\d.]+)/.exec(shown)?.[1] ?? NaN);
    if (Number.isNaN(value)) continue;
    measured.push(name);
    points.push(value <= good ? 1 : value <= poor ? 0.5 : 0);
    if (value > good) {
      // The script writes its rating in capitals, such as "(AVERAGE)".
      const reading = line(shown)!.replace(/\(([A-Z_]+)\)$/, (word) => word.toLowerCase().replaceAll('_', ' '));
      misses.push({ findingId: null, text: `Homepage ${name} is ${reading}; good is ${good}${unit} or less` });
    }
  }
  if (points.length) {
    const sum = points.reduce((total, point) => total + point, 0);
    scores.push({
      key: 'speed',
      value: Math.round((100 * sum) / points.length) / 10,
      basis:
        `homepage metric checks against Google's limits: ${measured.join(', ')}, from one ` +
        `${report.speed?.strategy === 'desktop' ? 'desktop' : 'phone'} lab load, with half marks between good and poor`,
      toReach10: misses,
    });
  }

  const tracking = report.categories.find((c) => c.name.toLowerCase() === 'tracking');
  if (tracking) {
    scores.push({
      key: 'tracking',
      value: tracking.score / 10,
      basis: 'tracking category score out of 100, divided by ten',
      toReach10: fixes((f) => f.category.toLowerCase() === 'tracking'),
    });
  }
  return scores;
}

// ---- Review summary ---------------------------------------------------------

type Verdict = keyof NonNullable<ReviewSummary['counts']>;

function verdictOf(word: string): Verdict | null {
  const start = plain(word).trim().toUpperCase();
  if (/^(?:CONFIRM|KEEP|KEPT)/.test(start)) return 'confirmed';
  if (start.startsWith('DOWNGRADE')) return 'downgraded';
  if (start.startsWith('REWORD')) return 'reworded';
  if (start.startsWith('REJECT')) return 'rejected';
  return null;
}

const WORD = '(CONFIRMED|KEEP|KEPT|DOWNGRADED?|REWORD(?:ED)?|REJECT(?:ED)?)';
const AFTER = String.raw`(?:\*\*)?(?:[ \t]*\([^()\n]{0,60}\))?[ \t]*(?:[:=][ \t]*)?(?:\*\*)?(\d{1,4})(?![\w-])`;

/** The totals the review states, from a "Counts:" line or a list of "- REJECT: 5" lines. */
function statedCounts(text: string): ReviewSummary['counts'] {
  const counts: NonNullable<ReviewSummary['counts']> = {
    confirmed: null, downgraded: null, reworded: null, rejected: null,
  };
  const take = (word: string, number: string) => {
    const verdict = verdictOf(word);
    if (verdict) counts[verdict] = Number(number);
  };
  let summary = linesOf(text).filter((l) => /^[ \t>#*-]*counts?\b[^:\n]{0,40}:/i.test(l)).at(-1);
  // Older summaries counted findings that were reworded and downgraded inside REWORD only.
  const overlap = /also DOWNGRADE:[ \t]*(\d{1,4})/i.exec(text);
  summary = summary?.replace(/also DOWNGRADE:[ \t]*\d{1,4}/i, '');
  for (const [, word, number] of summary?.matchAll(new RegExp(WORD + AFTER, 'gi')) ?? []) take(word, number);
  if (Object.values(counts).every((n) => n === null)) {
    for (const [, number, word] of summary?.matchAll(new RegExp(String.raw`(\d{1,4})[ \t]+${WORD}\b`, 'gi')) ?? []) {
      take(word, number);
    }
  }
  if (Object.values(counts).every((n) => n === null)) {
    const bullet = new RegExp(String.raw`^[ \t]*[-*][ \t]+(?:\*\*)?${WORD}${AFTER}(?:\*\*)?[ \t]*(?:$|[,;(.])`, 'gim');
    for (const [, word, number] of text.matchAll(bullet)) take(word, number);
  }
  if (Object.values(counts).every((n) => n === null)) return null;
  if (overlap) counts.downgraded = (counts.downgraded ?? 0) + Number(overlap[1]);
  return counts;
}

type Row = { id: string; verdict: Verdict; title: string | null; reason: string | null };

/** The verdict per finding: from the review's table, or from lines such as "- F-03: REJECT - why". */
function verdictRows(text: string): Row[] {
  const rows = new Map<string, Row>();
  const add = (row: Row) => rows.has(row.id) || rows.set(row.id, row);
  const lines = linesOf(text);
  for (const { header, rows: body } of tables(lines)) {
    const verdictAt = header.findIndex((h) => /verdict|decision/i.test(h));
    if (verdictAt === -1) continue;
    const idAt = Math.max(0, header.findIndex((h) => /^(?:#|(?:finding )?id)$/i.test(h)));
    const reasonAt = header.findIndex((h) => /reason|why/i.test(h));
    const titleAt = header.findIndex((h, i) => i !== idAt && /claim|title|issue|^finding$/i.test(h));
    for (const row of body) {
      const id = line(row[idAt] ?? '');
      const verdict = verdictOf(row[verdictAt] ?? '');
      if (!id || !verdict) continue;
      const optional = (at: number) => {
        const value = line(row[at] ?? '');
        return value === '-' ? null : value;
      };
      add({ id, verdict, title: optional(titleAt), reason: optional(reasonAt) });
    }
  }
  if (rows.size) return [...rows.values()];
  const entry = new RegExp(
    String.raw`^(?:\*\*)?\[?([A-Z]{1,3}-?\d{1,4})\]?(?:\*\*)?[ \t]*(?:[:|\u2013\u2014-][ \t]*)?(?:\*\*)?${WORD}\b(?:\*\*)?`,
    'i',
  );
  for (const raw of lines) {
    const bare = raw.replace(/^[ \t]*(?:#{1,6}[ \t]+|[-*+][ \t]+)?/, '');
    const match = entry.exec(bare);
    if (!match) continue;
    const reason = line(bare.slice(match[0].length).replace(/^[ \t]*[:.,\u2013\u2014-]+/, ''));
    add({ id: match[1], verdict: verdictOf(match[2])!, title: null, reason });
  }
  return [...rows.values()];
}

function readReview(text: string, gaps: string[]): ReviewSummary | null {
  const gapNotes = gaps.filter((gap) => /\breject(?:ed|s)?\b/i.test(gap)).flatMap((gap) => line(gap) ?? []);
  const rows = verdictRows(text);
  let counts = statedCounts(text);
  let countsFrom: ReviewSummary['countsFrom'] = counts ? 'summary' : null;
  if (!counts && rows.length) {
    const total = (verdict: Verdict) => rows.filter((row) => row.verdict === verdict).length;
    counts = {
      confirmed: total('confirmed'),
      downgraded: total('downgraded'),
      reworded: total('reworded'),
      rejected: total('rejected'),
    };
    countsFrom = 'table';
  }
  const status = /^[ \t]*(?:\*\*)?status(?:\*\*)?[ \t]*:(?:\*\*)?[ \t]*(complete|partial)\b/im.exec(text)?.[1];
  const rejected = rows
    .filter((row) => row.verdict === 'rejected')
    .map(({ id, title, reason }) => ({ id, title, reason }));
  if (!counts && !rejected.length && !gapNotes.length) return null;
  return {
    status: (status?.toLowerCase() as ReviewSummary['status']) ?? null,
    counts,
    countsFrom,
    rejected,
    gapNotes,
  };
}

// ---- Everything -------------------------------------------------------------

/** `report.gaps` should hold what the audit stated. Never throws: an unreadable part is left empty. */
export async function readInsights(read: ReadText, report: InsightInput): Promise<Insights> {
  const text = async (name: string) => {
    try {
      const body = (await read(name)) ?? '';
      return body.length > MAX_CHARS ? '' : body.replace(/^\ufeff/, '');
    } catch {
      return '';
    }
  };
  const attempt = <T>(work: () => T, otherwise: T): T => {
    try {
      return work();
    } catch (error) {
      console.error(error);
      return otherwise;
    }
  };
  const [audit, plan, experiments, skeptic] = await Promise.all(
    ['FULL-AUDIT.md', 'ACTION-PLAN.md', 'experiments.json', 'findings/skeptic.md'].map(text),
  );
  return {
    ...attempt(() => readBottomLine(audit, plan), { bottomLine: null, nextStep: null }),
    experimentPlan: attempt(() => readExperimentPlan(experiments, plan, report), null),
    research: attempt(() => readResearch(plan), null),
    scores: attempt(() => scoresOutOfTen(report), []),
    review: attempt(() => readReview(skeptic, report.gaps), null),
  };
}
