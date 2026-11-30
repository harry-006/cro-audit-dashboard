import type { EmailFlag, Finding, Report } from '@/lib/types';

// Pure logic for the report screen. Every string in a report comes from an audit of a
// third-party site: it is shown as text, and becomes a link only through safeHttpUrl.

export const TABS = [
  ['findings', 'Findings'],
  ['screens', 'Screenshots'],
  ['tracking', 'Tracking'],
  ['speed', 'Speed'],
  ['files', 'Files'],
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

// ---- Email flags ------------------------------------------------------------

/** Addresses not found on the captured page need the stronger warning. */
export const splitEmails = (emails: EmailFlag[]) => ({
  offSite: emails.filter((flag) => !flag.onSite),
  onSite: emails.filter((flag) => flag.onSite),
});

export const emailsInFile = (emails: EmailFlag[], name: string) => emails.filter((flag) => flag.files.includes(name));
