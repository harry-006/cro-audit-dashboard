import type { ExperimentPlan, Insights, ResearchPlan, ScoreOutOfTen } from '@/lib/insights';
import type { EmailFlag, Finding, Report } from '@/lib/types';

// Pure logic for the report screen. Every string in a report comes from an audit of a
// third-party site: it is shown as text, and becomes a link only through safeHttpUrl.

export const TABS = [
  ['findings', 'Findings'],
  ['plan', 'Plan and scores'],
  ['screens', 'Screenshots'],
  ['tracking', 'Tracking'],
  ['speed', 'Speed'],
  ['files', 'Files'],
  ['review', 'Internal review'],
] as const;
export type Tab = (typeof TABS)[number][0];

export const PRIORITIES = ['Critical', 'High', 'Medium', 'Low'] as const;
export type Priority = (typeof PRIORITIES)[number];

/** What the URL says is on screen: `?tab=`, `?priority=` and `?finding=`. */
export type View = { tab: Tab; priority: Priority | null; finding: string | null };

export function readView(params: { get(name: string): string | null }): View {
  const priority = params.get('priority')?.toLowerCase();
  return {
    tab: TABS.find(([key]) => key === params.get('tab'))?.[0] ?? 'findings',
    priority: PRIORITIES.find((name) => name.toLowerCase() === priority) ?? null,
    finding: params.get('finding') || null,
  };
}

/** A query-only link to the current page with `patch` applied. Other parameters are kept. */
export function viewHref(current: string, patch: Partial<View>): string {
  const params = new URLSearchParams(current);
  for (const [name, value] of Object.entries(patch)) {
    if (value === null || (name === 'tab' && value === 'findings')) params.delete(name);
    else params.set(name, name === 'priority' ? value.toLowerCase() : value);
  }
  return `?${params}`;
}

const rank = (priority: string) => PRIORITIES.indexOf(priority as Priority);

/** Critical first, then by id, reading numbers as numbers. */
export function sortFindings(findings: Finding[]): Finding[] {
  return [...findings].sort(
    (a, b) => rank(a.priority) - rank(b.priority) || a.id.localeCompare(b.id, 'en', { numeric: true }),
  );
}

export const countPriority = (findings: Finding[], priority: Priority) =>
  findings.filter((finding) => finding.priority === priority).length;

/**
 * Most important first: by priority, and within a priority in the order the audit listed them,
 * which is the order of its action plan. The client PDF numbers its findings this way too.
 */
export const byImportance = (findings: Finding[]) => [...findings].sort((a, b) => rank(a.priority) - rank(b.priority));

/**
 * The rows the filter leaves, and the finding shown beside them. `drilled` is true when the URL
 * names a visible finding: on a narrow screen its detail then takes the place of the list.
 */
export function selectFindings(findings: Finding[], view: Pick<View, 'priority' | 'finding'>) {
  const sorted = sortFindings(findings);
  const visible = view.priority ? sorted.filter((finding) => finding.priority === view.priority) : sorted;
  const wanted = visible.find((finding) => finding.id === view.finding);
  return { visible, selected: wanted ?? visible[0] ?? null, drilled: wanted !== undefined };
}

export function findingsSummary(findings: Finding[]): string {
  if (findings.length === 0) return 'None in this report';
  return `${findings.length}, ${countPriority(findings, 'Critical') || 'none'} critical`;
}

/** The address to link to, or null when it is not a plain web address. */
export function safeHttpUrl(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

export function siteLabel(address: string): string {
  try {
    const { host, pathname } = new URL(address);
    return host ? host + pathname.replace(/\/$/, '') : address;
  } catch {
    return address;
  }
}

export function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Date not recorded';
  return new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

// ---- Files ------------------------------------------------------------------

/** The report files the files route serves. */
export const DOWNLOADS = [
  { name: 'FULL-AUDIT.md', what: 'The whole report, in reading order' },
  { name: 'ACTION-PLAN.md', what: 'Fixes grouped by priority' },
  { name: 'findings.json', what: 'The data this page is built from' },
] as const;

export const fileUrl = (id: string, name: string) =>
  `/api/audits/${encodeURIComponent(id)}/files/${name.split('/').map(encodeURIComponent).join('/')}`;

/** The reader names each missing report file in the gaps. */
export const isNotWritten = (gaps: string[], name: string) => gaps.includes(`${name} was not written.`);

export const isNotCaptured = (gaps: string[], name: string) => gaps.includes(`Screenshot ${name} was not captured.`);

/** The same allowlist as the files route: any other image path would answer 404. */
const SERVED_IMAGE = /^pages\/[a-z0-9_-]+\/(desktop|mobile|mobile-full)\.png$/i;

/** Capture sizes set by capture.py. A full-length capture has no fixed height. */
export function servedImage(name: string): { shape: 'desktop' | 'phone'; width: number; height?: number } | null {
  const kind = SERVED_IMAGE.exec(name)?.[1].toLowerCase();
  if (!kind) return null;
  if (kind === 'desktop') return { shape: 'desktop', width: 1440, height: 900 };
  return { shape: 'phone', width: 1125, height: kind === 'mobile' ? 2436 : undefined };
}

// ---- Summary ----------------------------------------------------------------

/** The categories of skills/cro/references/scoring.md, in its order. */
const CATEGORIES = ['UX', 'Copy', 'Trust', 'Visual', 'Forms', 'Performance', 'Tracking'];

/** One row per category; a category without a score keeps its row. Empty when none was scored. */
export function categoryRows(scored: Report['categories']) {
  if (scored.length === 0) return [];
  return CATEGORIES.map((name) => {
    const found = scored.find((category) => category.name === name);
    return { name, score: found?.score ?? null, weight: found?.weight ?? 0 };
  });
}

const VERDICTS: Record<string, string> = { READY: 'Ready', LIMITED: 'Limited', NOT_TESTABLE: 'Not testable' };
const BASELINES: Record<string, string> = { CONFIRMED: 'Confirmed', ASSUMED: 'Assumed' };
const SKEPTIC: Record<string, string> = { CONFIRMED: 'Confirmed', DOWNGRADE: 'Downgraded', REWORD: 'Reworded' };

export const verdictText = (value: string) => VERDICTS[value] ?? 'Not recorded';
export const baselineText = (value: string) => BASELINES[value] ?? 'Not recorded';
/** A verdict can carry a note, such as "DOWNGRADE (merged two candidates)", which is kept. */
export function skepticText(value: string): string {
  const [word] = /^[A-Z]*/.exec(value)!;
  const known = SKEPTIC[word];
  return known && !/^\w/.test(value.slice(word.length)) ? known + value.slice(word.length) : value || 'Not recorded';
}

/** The rating bands of skills/cro/references/scoring.md, as [name, lowest, highest]. */
export const RATING_BANDS = [
  ['Critical', 0, 29],
  ['Weak', 30, 49],
  ['Moderate', 50, 69],
  ['Strong', 70, 89],
  ['Exceptional', 90, 100],
] as const;

export const ratingBand = (score: number) => RATING_BANDS.find(([, , highest]) => score <= highest);

/** The first scored category with the lowest score, or null when none was scored. */
export const lowestCategory = <Row extends { score: number | null }>(rows: Row[]) =>
  rows.reduce<Row | null>(
    (low, row) => (row.score !== null && (low === null || row.score < low.score!) ? row : low),
    null,
  );

// ---- Gaps -------------------------------------------------------------------

const normal = (line: string) => line.toLowerCase().replace(/\s+/g, ' ').trim().replace(/[.;]$/, '');

/**
 * "What this audit could not check": the standing limits that apply, then everything the reader
 * listed. A standing line is left out when the report already says it; repeats are dropped.
 */
export function gapLines(report: Pick<Report, 'gaps' | 'speed' | 'readiness'>): string[] {
  const standing: [applies: boolean, said: RegExp, line: string][] = [
    [
      true,
      /only the homepage|the homepage only|homepage[- ]only|pages other than the homepage/i,
      'Pages other than the homepage were not audited.',
    ],
    [
      report.speed !== null && report.speed.field_data === null,
      /lab[- ]only|local lab|no real-user/i,
      'Speed is a lab run only, with no real-user data.',
    ],
    [
      report.readiness.baseline === 'ASSUMED',
      /baseline[^.]*\bassumed\b|\bassumed\b[^.]*baseline/i,
      'The baseline is assumed, not confirmed.',
    ],
  ];
  const added = standing
    .filter(([applies, said]) => applies && !report.gaps.some((gap) => said.test(gap)))
    .map(([, , line]) => line);
  const seen = new Map<string, string>();
  for (const line of [...added, ...report.gaps]) {
    const key = normal(line);
    if (key && !seen.has(key)) seen.set(key, line);
  }
  return [...seen.values()];
}

// ---- Speed ------------------------------------------------------------------

export const sentenceCase = (word: string) =>
  word.charAt(0).toUpperCase() + word.slice(1).toLowerCase().replaceAll('_', ' ');

/** Splits a display string such as "0.7 s (FAST)". Text in another form is returned whole. */
export function parseMeasure(text: string): { value: string; unit: string; rating: string } {
  let body = text.trim();
  let rating = '';
  const word = /\(([A-Z_]{1,24})\)$/.exec(body);
  if (word) {
    rating = sentenceCase(word[1]);
    body = body.slice(0, word.index).trim();
  }
  const parts = /^(\d[\d.,]*)\s?([A-Za-z%]{0,4})$/.exec(body);
  return parts ? { value: parts[1], unit: parts[2], rating } : { value: body, unit: '', rating };
}

// ---- Bottom line, scores out of 10 and the plan -----------------------------
// Shared by the report screen and the client PDF, so that both say the same thing.

/** The bottom line in paragraphs. A next step quoted from it is shown once, as the next step. */
export function splitBottomLine(insights: Pick<Insights, 'bottomLine' | 'nextStep'> | undefined): {
  paragraphs: string[];
  nextStep: string | null;
} {
  const next = insights?.nextStep ?? null;
  let body = insights?.bottomLine ?? '';
  const at = next?.source === 'bottom-line' ? body.lastIndexOf(next.text) : -1;
  if (at !== -1) body = body.slice(0, at) + body.slice(at + next!.text.length);
  return {
    paragraphs: body.split(/\n{2,}/).map((part) => part.trim()).filter(Boolean),
    nextStep: next?.text ?? null,
  };
}

export const SCORE_NAMES: Record<ScoreOutOfTen['key'], string> = {
  audit: 'Overall audit',
  speed: 'Speed',
  tracking: 'Tracking',
};

export const capitalised = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** What to say above or instead of the list of things between a score and 10. */
export function reachWording({ key, value, toReach10 }: ScoreOutOfTen): { heading: string; note: string } {
  const full = value >= 10;
  if (toReach10.length === 0) {
    const none = key === 'audit' ? 'No critical or high priority findings are listed' : 'Nothing specific was listed';
    return {
      heading: 'To reach 10',
      note: full ? 'Nothing is left to do on this measure.' : `${none}, although the score is below 10.`,
    };
  }
  const partial = 'Critical and high priority findings only. Fixing them may not be enough on its own.';
  return { heading: full ? 'Still listed' : 'To reach 10', note: key === 'audit' && !full ? partial : '' };
}

const PLAN_FIELDS = [
  ['hypothesis', 'hypothesis'],
  ['metric', 'metric'],
  ['duration', 'duration'],
  ['decide', 'decision rule'],
] as const;

/**
 * The plan's title and what to say about it. Entries read from the action plan are proposed changes,
 * and the note names the parts of an experiment that none of them recorded.
 */
export function planWording({ source, experiments }: ExperimentPlan): { title: string; note: string } {
  const absent: string[] = PLAN_FIELDS.filter(([key]) => experiments.every((entry) => !entry[key])).map(
    ([, label]) => label,
  );
  const named = absent.length > 1 ? `${absent.slice(0, -1).join(', ')} or ${absent.at(-1)}` : absent[0];
  const missing = named ? `No ${named} was recorded` : '';
  if (source === 'experiments.json') {
    return { title: 'Experiment plan', note: missing ? `${missing}.` : '' };
  }
  return {
    title: 'Proposed changes',
    note: missing
      ? `${missing}, so these are proposed changes, not experiments.`
      : 'These are proposed changes taken from the action plan. Anything not shown for one was not recorded.',
  };
}

/** The audit's own heading is used for a site with enough traffic to test. */
export const researchTitle = (research: ResearchPlan, verdict: string) =>
  verdict === 'READY' ? research.heading : 'How to check results with low traffic';

// ---- Email flags ------------------------------------------------------------

/** Addresses not found on the captured page need the stronger warning. */
export const splitEmails = (emails: EmailFlag[]) => ({
  offSite: emails.filter((flag) => !flag.onSite),
  onSite: emails.filter((flag) => flag.onSite),
});

export const emailsInFile = (emails: EmailFlag[], name: string) => emails.filter((flag) => flag.files.includes(name));
