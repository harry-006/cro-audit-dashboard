import { readdir, readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { plain, readInsights } from './insights';
import type { EmailFlag, Finding, Report, Speed, Tracking } from './types';

// Everything in an audit folder is derived from a third-party website. Treat it as untrusted data:
// check every shape, copy only known fields and never follow a path out of the folder.

/** A message that is safe to show in place of the report. */
export class ReportError extends Error {
  override name = 'ReportError';
}

const MAX_BYTES = 10 * 1024 * 1024;

/** The one definition is skills/cro/references/scoring.md. */
const WEIGHTS = [
  ['UX', 25], ['Copy', 20], ['Trust', 15], ['Visual', 15],
  ['Forms', 10], ['Performance', 10], ['Tracking', 5],
] as const;
const RATINGS = [[90, 'Exceptional'], [70, 'Strong'], [50, 'Moderate'], [30, 'Weak'], [0, 'Critical']] as const;
const PRIORITIES = ['Critical', 'High', 'Medium', 'Low'];
const VERDICTS = ['READY', 'LIMITED', 'NOT_TESTABLE'];
const BASELINES = ['CONFIRMED', 'ASSUMED'];

type Obj = Record<string, unknown>;
const isObject = (value: unknown): value is Obj =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === 'string';
const isTexts = (value: unknown): value is string[] => Array.isArray(value) && value.every(isText);
const isScore = (value: unknown): value is number => typeof value === 'number' && value >= 0 && value <= 100;

async function auditRoot(dir: string): Promise<string> {
  try {
    return await realpath(dir);
  } catch {
    throw new ReportError('The audit folder was not found.');
  }
}

/** The real path of a file inside the audit folder, or null. Links that leave the folder count as missing. */
async function fileInside(root: string, name: string): Promise<string | null> {
  try {
    const real = await realpath(path.join(/*turbopackIgnore: true*/ root, name));
    return real.startsWith(root + path.sep) && (await stat(real)).isFile() ? real : null;
  } catch {
    return null;
  }
}

async function readText(root: string, name: string): Promise<string | null> {
  const file = await fileInside(root, name);
  if (!file) return null;
  if ((await stat(/*turbopackIgnore: true*/ file)).size > MAX_BYTES) throw new ReportError(`${name} is too large to read.`);
  return readFile(/*turbopackIgnore: true*/ file, 'utf8');
}

/** Parsed JSON, or undefined when the text is missing or not JSON. */
function tryJson(text: string | null): unknown {
  try {
    return text === null ? undefined : JSON.parse(text);
  } catch {
    return undefined;
  }
}

// ---- Email check ------------------------------------------------------------

/** The files the dashboard offers for download, then the others whose text the report displays. */
const OUTPUTS = [
  'findings.json', 'FULL-AUDIT.md', 'ACTION-PLAN.md', 'tracking.json',
  'pages/home/speed.json', 'pages/home/gaps.txt', 'experiments.json', 'findings/skeptic.md',
];
/** Read only by insights.ts, which leaves out what cannot be read, so that must not fail the report. */
const OPTIONAL = ['experiments.json', 'findings/skeptic.md'];
const CAPTURED = ['raw.html', 'page.html', 'elements.json'];
// Every repeat is bounded, so a long hostile string cannot stall the match.
const EMAIL = /[\p{L}\p{N}._+'-]{1,64}@(?:[\p{L}\p{N}-]{1,63}\.){1,8}(?:xn--[a-z0-9-]{2,59}|\p{L}{2,24})/giu;
// "logo@2x.png" and "library@1.0.min.js" look like addresses.
const ASSET = /\.(?:png|jpe?g|gif|webp|avif|svg|ico|css|js|mjs|map|json|html?|mp4|webm|woff)$/;

function emailsIn(text: string): Set<string> {
  const found = new Set<string>();
  for (const [match] of text.matchAll(EMAIL)) {
    const address = match.toLowerCase().replace(/^[._'-]+/, '');
    if (!address.startsWith('@') && !ASSET.test(address)) found.add(address);
  }
  return found;
}

/** For JSON, the decoded keys and strings, so that escapes can neither hide nor distort an address. */
function readableText(name: string, text: string): string {
  const data = name.endsWith('.json') ? tryJson(text) : undefined;
  if (data === undefined) return text;
  const parts: string[] = [];
  // A stack rather than recursion: the nesting depth is not under our control.
  const stack: unknown[] = [data];
  while (stack.length) {
    const value = stack.pop();
    if (isText(value)) parts.push(value);
    else if (Array.isArray(value)) for (const item of value) stack.push(item);
    else if (isObject(value)) {
      for (const [key, item] of Object.entries(value)) {
        parts.push(key);
        stack.push(item);
      }
    }
  }
  return parts.join('\n');
}

async function emailsOnSite(root: string): Promise<Set<string>> {
  const pages = await readdir(path.join(/*turbopackIgnore: true*/ root, 'pages')).catch(() => []);
  const found = new Set<string>();
  for (const page of pages) {
    for (const file of CAPTURED) {
      const name = path.join('pages', page, file);
      // A capture too large to read leaves its addresses unconfirmed, which is the cautious answer.
      const text = await readText(root, name).catch(() => null);
      if (text !== null) for (const address of emailsIn(readableText(name, text))) found.add(address);
    }
  }
  return found;
}

/**
 * Every email address in the files the report shows or offers. Works when findings.json is unreadable, so downloads can
 * still be checked. `onSite` is a hint, not clearance: show every flag before display or download.
 */
export async function findEmails(dir: string): Promise<EmailFlag[]> {
  const root = await auditRoot(dir);
  const files = new Map<string, string[]>();
  for (const name of OUTPUTS) {
    const text = await readText(root, name).catch((error) => {
      if (OPTIONAL.includes(name)) return null;
      throw error;
    });
    if (text === null) continue;
    const readable = readableText(name, text);
    // Also as insights.ts shows it: removing Markdown marks can join an address together.
    for (const address of new Set([...emailsIn(readable), ...emailsIn(plain(readable))])) {
      files.set(address, [...(files.get(address) ?? []), name]);
    }
  }
  if (files.size === 0) return [];
  const onSite = await emailsOnSite(root);
  return [...files.keys()]
    .sort()
    .map((address) => ({ address, files: files.get(address)!, onSite: onSite.has(address) }));
}

// ---- findings.json ----------------------------------------------------------

const wrong = (what: string) => new ReportError(`findings.json: ${what}`);

async function readFindingsFile(root: string): Promise<Obj> {
  const text = await readText(root, 'findings.json');
  if (text === null) throw new ReportError('findings.json was not written.');
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (error) {
    // The parser quotes the file, so an address could ride along in its message.
    const detail = (error as Error).message.replace(EMAIL, '[email]');
    throw new ReportError(`findings.json is not valid JSON: ${detail}`);
  }
  if (!isObject(data)) throw wrong('expected an object.');
  return data;
}

function readScore(value: unknown, claimed: unknown, gaps: string[]): Pick<Report, 'score' | 'rating'> {
  if (value === undefined || value === null) {
    gaps.push('No overall score was recorded.');
    return { score: null, rating: null };
  }
  if (!isScore(value)) throw wrong('"score" must be a number from 0 to 100.');
  const score = Math.round(value);
  const rating = RATINGS.find(([floor]) => score >= floor)![1];
  if (isText(claimed) && claimed.trim().toLowerCase() !== rating.toLowerCase()) {
    gaps.push('The rating in findings.json did not match the score, so the rating shown follows the score.');
  }
  return { score, rating };
}

function readCategories(value: unknown, gaps: string[]): Report['categories'] {
  if (value !== undefined && value !== null && !Array.isArray(value)) throw wrong('"categories" must be a list.');
  const scores = new Map<string, number>();
  const seen = new Set<string>();
  for (const [index, entry] of ((value ?? []) as unknown[]).entries()) {
    const invalid = () => wrong(`category ${index + 1} must have a name and a score from 0 to 100.`);
    if (!isObject(entry) || !isText(entry.name)) throw invalid();
    const given = entry.name.trim();
    const name = WEIGHTS.find(([known]) => known.toLowerCase() === given.toLowerCase())?.[0];
    if (!name) {
      gaps.push(`A category named "${given}" has no weight in the scoring rules and is not shown.`);
      continue;
    }
    if (seen.has(name)) throw wrong(`category "${name}" appears twice.`);
    seen.add(name);
    if (entry.score === null) continue;
    if (!isScore(entry.score)) throw invalid();
    scores.set(name, Math.round(entry.score));
  }

  if (scores.size === 0) {
    gaps.push('No category scores were recorded.');
    return [];
  }
  const total = WEIGHTS.reduce((sum, [name, weight]) => sum + (scores.has(name) ? weight : 0), 0);
  return WEIGHTS.flatMap(([name, weight]) => {
    const score = scores.get(name);
    if (score === undefined) {
      gaps.push(`${name} was not scored. The other weights were rescaled to total 100%.`);
      return [];
    }
    return [{ name, score, weight: (weight * 100) / total }];
  });
}

function readReadiness(value: unknown, gaps: string[]): Report['readiness'] {
  const given = isObject(value) ? value : {};
  const pick = (field: unknown, allowed: string[]) => (isText(field) && allowed.includes(field) ? field : '');
  const readiness = { verdict: pick(given.verdict, VERDICTS), baseline: pick(given.baseline, BASELINES) };
  if (!readiness.verdict || !readiness.baseline) gaps.push('Test readiness was not recorded.');
  return readiness;
}

function readFinding(value: unknown, index: number): Finding {
  const label = `finding ${index + 1}`;
  if (!isObject(value)) throw wrong(`${label} must be an object.`);
  const text = (key: string): string => {
    const field = value[key];
    if (!isText(field)) throw wrong(`${label} needs text in "${key}".`);
    return field;
  };
  const finding: Finding = {
    id: text('id'),
    title: text('title'),
    priority: text('priority'),
    page: text('page'),
    category: text('category'),
    problem: text('problem'),
    evidence: text('evidence'),
    evidence_image: text('evidence_image'),
    why_it_costs_sales: text('why_it_costs_sales'),
    fix: text('fix'),
    effort: text('effort'),
    skeptic_verdict: text('skeptic_verdict'),
    sources: [],
  };
  if (!finding.id.trim() || !finding.title.trim()) throw wrong(`${label} needs an "id" and a "title".`);
  const priority = PRIORITIES.find((known) => known.toLowerCase() === finding.priority.toLowerCase());
  if (!priority) throw wrong(`${label} needs a "priority" of ${PRIORITIES.join(', ')}.`);
  if (!isTexts(value.sources)) throw wrong(`${label} needs a list of text in "sources".`);
  return { ...finding, priority, sources: [...value.sources] };
}

// Plain relative names only: no "..", hidden files, backslashes, URL schemes or percent escapes.
const SEGMENT = /^[A-Za-z0-9_-][A-Za-z0-9 ._-]*$/;
const IMAGE = /\.(?:png|jpe?g|webp|gif)$/i;

/** The path relative to the audit folder when it names an image inside it, otherwise null. */
async function screenshot(root: string, value: string): Promise<string | null> {
  const name = value.replace(/^\.\//, '');
  if (!IMAGE.test(name) || !name.split('/').every((part) => SEGMENT.test(part))) return null;
  const real = await fileInside(root, name);
  return real && IMAGE.test(real) ? name : null;
}

async function readFindings(root: string, value: unknown, gaps: string[]): Promise<Finding[]> {
  if (!Array.isArray(value)) throw wrong('"findings" must be a list.');
  const findings = value.map(readFinding);
  const ids = new Set<string>();
  for (const [index, finding] of findings.entries()) {
    if (ids.has(finding.id)) throw wrong(`finding ${index + 1} repeats the id of an earlier finding.`);
    ids.add(finding.id);
  }
  if (findings.length === 0) gaps.push('The list of findings is empty.');

  for (const finding of findings) {
    if (!finding.evidence_image) continue;
    const image = await screenshot(root, finding.evidence_image);
    if (image === null) gaps.push(`The screenshot for finding ${finding.id} is not available.`);
    finding.evidence_image = image ?? '';
  }
  return findings;
}

// ---- Tracking, speed and gaps -----------------------------------------------

/** `toolsKey` differs: the script calls the list "inventory", findings.json calls it "tools". */
function toTracking(value: unknown, toolsKey: 'inventory' | 'tools'): Tracking | null {
  if (!isObject(value)) return null;
  const { has_analytics, issues, access_requests } = value;
  const tools = value[toolsKey];
  if (typeof has_analytics !== 'boolean' || !isTexts(access_requests)) return null;
  if (!Array.isArray(tools) || !tools.every((t) => isObject(t) && isText(t.vendor) && isTexts(t.ids))) return null;
  const isIssue = (i: unknown) => isObject(i) && [i.severity, i.page, i.issue, i.detail].every(isText);
  if (!Array.isArray(issues) || !issues.every(isIssue)) return null;
  return {
    has_analytics,
    tools: (tools as Tracking['tools']).map(({ vendor, ids }) => ({ vendor, ids: [...ids] })),
    issues: (issues as Tracking['issues']).map(({ severity, page, issue, detail }) => ({
      severity, page, issue, detail,
    })),
    access_requests: [...access_requests],
  };
}

/** The script's own inventory comes first; findings.json only holds the model's copy of it. */
async function readTracking(root: string, copy: unknown, gaps: string[]): Promise<Tracking | null> {
  const scripted = toTracking(tryJson(await readText(root, 'tracking.json')), 'inventory');
  if (scripted) return scripted;
  const copied = toTracking(copy, 'tools');
  gaps.push(copied ? 'tracking.json could not be used, so tracking comes from findings.json.' : 'Tracking was not checked.');
  return copied;
}

async function readSpeed(root: string, gaps: string[]): Promise<Speed | null> {
  const data = tryJson(await readText(root, 'pages/home/speed.json'));
  const given = isObject(data) ? data : {};
  const lab = Object.fromEntries(
    Object.entries(isObject(given.lab) ? given.lab : {}).filter((e): e is [string, string] => isText(e[1])),
  );
  const field: [string, NonNullable<Speed['field_data']>[string]][] = [];
  for (const [name, metric] of Object.entries(isObject(given.field_data) ? given.field_data : {})) {
    if (!isObject(metric) || typeof metric.p75 !== 'number' || !isText(metric.unit)) continue;
    field.push([name, { p75: metric.p75, unit: metric.unit, rating: isText(metric.rating) ? metric.rating : null }]);
  }
  if (Object.keys(lab).length === 0 && field.length === 0) {
    gaps.push('Speed was not measured.');
    return null;
  }
  return {
    source: isText(given.source) ? given.source : '',
    strategy: isText(given.strategy) ? given.strategy : '',
    performance_score: isScore(given.performance_score) ? given.performance_score : null,
    field_data: field.length ? Object.fromEntries(field) : null,
    field_data_scope: isText(given.field_data_scope) ? given.field_data_scope : null,
    lab,
  };
}

/** The items under "## Gaps in this audit", as plain text. */
function gapsSection(markdown: string): string[] {
  const lines = markdown.split(/\r?\n/);
  const start = lines.findIndex((line) => /^##\s+Gaps in this audit\b/i.test(line));
  if (start === -1) return [];
  const items: string[] = [];
  let open = false;
  for (const line of lines.slice(start + 1)) {
    if (/^(?:#{1,2}\s|---)/.test(line)) break;
    const text = line.trim();
    const bullet = /^(?:[-*+]|\d+[.)])\s+/;
    if (!text || text.startsWith('#')) open = false;
    else if (open && /^\s/.test(line) && !bullet.test(text)) items[items.length - 1] += ` ${text}`;
    else {
      items.push(text.replace(bullet, ''));
      open = true;
    }
  }
  return items;
}

/** What the capture and the analysis said they could not check. Also notes missing files. */
async function readStatedGaps(root: string, gaps: string[]): Promise<string[]> {
  const captured = (await readText(root, 'pages/home/gaps.txt')) ?? '';
  const audit = await readText(root, 'FULL-AUDIT.md');
  if (audit === null) gaps.push('FULL-AUDIT.md was not written.');
  if (!(await fileInside(root, 'ACTION-PLAN.md'))) gaps.push('ACTION-PLAN.md was not written.');
  for (const name of ['pages/home/desktop.png', 'pages/home/mobile.png']) {
    if (!(await fileInside(root, name))) gaps.push(`Screenshot ${name} was not captured.`);
  }
  const stated = captured.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  return [...stated, ...gapsSection(audit ?? '')];
}

/**
 * Reads one finished audit folder. Throws ReportError when findings.json is missing or has the wrong
 * shape; anything else that is missing is left empty and named in `gaps`.
 */
export async function readReport(dir: string): Promise<Report> {
  const root = await auditRoot(dir);
  const data = await readFindingsFile(root);
  // `noticed` holds what this reader found missing; it is listed after what the audit itself stated.
  const noticed: string[] = [];
  const score = readScore(data.score, data.rating, noticed);
  const categories = readCategories(data.categories, noticed);
  const readiness = readReadiness(data.readiness, noticed);
  const findings = await readFindings(root, data.findings, noticed);
  const tracking = await readTracking(root, data.tracking, noticed);
  const speed = await readSpeed(root, noticed);
  const stated = await readStatedGaps(root, noticed);
  const insights = await readInsights((name) => readText(root, name), {
    ...score,
    categories,
    readiness,
    findings,
    speed,
    gaps: stated,
  });
  return {
    ...score,
    categories,
    readiness,
    findings,
    tracking,
    speed,
    gaps: [...new Set([...stated, ...noticed])],
    emails: await findEmails(root),
    insights,
  };
}
