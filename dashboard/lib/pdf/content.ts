import {
  byImportance,
  countPriority,
  gapLines,
  lowestCategory,
  planWording,
  PRIORITIES,
  researchTitle,
  siteLabel,
  splitBottomLine,
} from '@/components/report-logic';
import type { Experiment, ScoreOutOfTen } from '@/lib/insights';
import type { Job, Report } from '@/lib/types';

// What the client PDF says. It is built only from the saved report: nothing is invented, and
// material meant for the team (reviewer names, sceptic verdicts, the review summary and rejected
// claims, sources, unreviewed tracking issues, the contact's email and traffic numbers) is left out.

/** Control characters and the overrides that reorder text, which could disguise what it says. */
const HIDDEN = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f‎‏‪-‮⁦-⁩]/g;

/** Audit text as it is printed: the words unchanged, without Markdown code and bold marks. */
export const clean = (text: string) => text.replace(HIDDEN, '').replace(/`|\*\*/g, '').trim();

/** Why no PDF may be made from this report, or null. */
export function refusal(report: Pick<Report, 'emails'>): string | null {
  const found = report.emails.filter((flag) => !flag.onSite).map((flag) => flag.address);
  if (found.length === 0) return null;
  const one = found.length === 1;
  return (
    `No PDF was made. The report contains ${one ? 'an email address' : 'email addresses'} not found on the ` +
    `audited site: ${found.join(', ')}. ${one ? 'It' : 'They'} may be private. Remove ${one ? 'it' : 'them'} ` +
    'from the report files, then try again.'
  );
}

/** "Prepared for" takes the contact's name and nothing else. A sample is prepared for nobody. */
export function preparedFor(job: Pick<Job, 'lead' | 'sample'>): string | null {
  const name = clean(job.lead?.name ?? '');
  return !job.sample && name && !name.includes('@') ? name : null;
}

export function formatDay(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Date not recorded';
  return new Intl.DateTimeFormat('en-GB', { dateStyle: 'long' }).format(date);
}

/** A download name made of safe characters only. A sample says so first. */
export function pdfFilename(job: Pick<Job, 'url' | 'createdAt' | 'sample'>): string {
  const site = siteLabel(job.url)
    .toLowerCase()
    .replace(/[^a-z0-9.-]+/g, '-')
    .replace(/^[.-]+|[.-]+$/g, '')
    .slice(0, 60);
  const day = /^\d{4}-\d{2}-\d{2}/.exec(job.createdAt)?.[0];
  return [job.sample ? 'SAMPLE' : '', 'homepage-audit', site, day].filter(Boolean).join('-') + '.pdf';
}

const listed = (parts: string[]) =>
  parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;

/** The short summary: one sentence per fact the report holds. */
export function summaryLines(report: Report, site: string): string[] {
  const { score, rating, findings, categories } = report;
  const lines = [`We reviewed the homepage of ${site}.`];
  lines.push(
    score === null ? 'No overall score was recorded.' : `It scores ${score} out of 100, a rating of ${rating}.`,
  );
  if (findings.length === 0) {
    lines.push('The report lists no findings.');
  } else {
    const counts = PRIORITIES.map((priority) => [countPriority(findings, priority), priority.toLowerCase()] as const)
      .filter(([count]) => count > 0)
      .map(([count, priority]) => `${count} ${priority}`);
    const noun = findings.length === 1 ? 'finding' : 'findings';
    lines.push(`There ${findings.length === 1 ? 'is' : 'are'} ${findings.length} ${noun}: ${listed(counts)} priority.`);
  }
  const lowest = lowestCategory(categories);
  if (lowest && categories.length > 1) {
    lines.push(`The lowest category score is ${lowest.name}, at ${lowest.score} out of 100.`);
  }
  return lines;
}

/** The meanings are those of the CRO skill. They only hold when the traffic figures were given. */
const MEANINGS: Record<string, string> = {
  READY: 'Enough conversions (orders, sign-ups or booked calls) to compare two versions of a page in a regular A/B testing programme.',
  LIMITED: 'Research first. Only large changes are worth comparing, with 6 to 8 weeks per test.',
  NOT_TESTABLE: 'Not enough conversions for reliable A/B tests. Watch customers use the site, fix problems and track the baseline.',
};

export function readinessMeaning({ verdict, baseline }: Report['readiness']): string {
  if (!verdict) return 'Test readiness was not recorded.';
  if (baseline === 'CONFIRMED') return `Baseline confirmed from traffic figures. ${MEANINGS[verdict] ?? ''}`.trim();
  if (baseline === 'ASSUMED') {
    return 'The baseline is assumed, not confirmed from traffic figures, so treat this verdict as provisional.';
  }
  return 'The baseline was not recorded, so treat this verdict as provisional.';
}

// ---- What we could not check ------------------------------------------------

/** A sentence about how the report was produced, which is not a limit the client needs. */
const INTERNAL =
  /\bs[ck]eptic|\bcro-[a-z]+\b|\breviewers?\b|\b(?:sub-?agents?|lens agents?)\b|\breport is unbranded\b|\bevidence database\b|\b(?:findings|tracking)\.json\b|\b(?:FULL-AUDIT|ACTION-PLAN|TRACKING|candidates)\.md\b/i;

const sentences = (line: string) => line.split(/(?<=[.!?])\s+(?=[A-Z0-9`"'([/])/);

/** A line about claims the review turned down. It goes whole: what follows may name the claims. */
const REJECTION =
  /^\W*rejected\b|\bnot (?:presented|reported|listed|shown|included) as (?:a )?findings?\b|\b(?:rejected|ruled out|discarded)\b[^.\n]{0,80}\b(?:findings?|claims?|candidates?|review)\b|\b(?:findings?|claims?|candidates?)\b[^.\n]{0,80}\b(?:rejected|ruled out|discarded)\b/i;

/**
 * The report reader writes some gaps itself, naming files. Those are reworded or dropped here.
 * Returns null to drop a line, or undefined for a line the reader did not write.
 */
function readerLine(line: string, numberOf: Map<string, number>): string | null | undefined {
  const capture = /^Screenshot pages\/([a-z0-9_-]+)\/(desktop|mobile)\.png was not captured\.$/i.exec(line);
  if (capture) return `The ${capture[2] === 'mobile' ? 'phone' : 'desktop'} screenshot was not captured.`;
  const shot = /^The screenshot for finding (.+) is not available\.$/.exec(line);
  if (shot) {
    const number = numberOf.get(shot[1]);
    return number ? `The screenshot for finding ${number} is not available.` : null;
  }
  if (line === 'tracking.json could not be used, so tracking comes from findings.json.') {
    return 'The tracking inventory file could not be used, so the tracking summary comes from the written audit.';
  }
  return undefined;
}

/** The report's gaps for the client. `numberOf` gives each finding id its number in the PDF. */
export function clientGaps(report: Report, numberOf: Map<string, number>): string[] {
  const kept = report.gaps.flatMap((line) => {
    if (REJECTION.test(line)) return [];
    const rewritten = readerLine(line, numberOf);
    if (rewritten !== undefined) return rewritten ?? [];
    const left = sentences(line).filter((sentence) => !INTERNAL.test(sentence));
    return left.length ? [left.join(' ')] : [];
  });
  return gapLines({ ...report, gaps: kept }).map(clean).filter(Boolean);
}

// ---- The written audit: bottom line, plan, research and scores out of 10 -----

/** Further workings that can turn up in the written audit: visitor role-play, scripts and capture files. */
const WORKINGS =
  /\bpersonas?\b|\b[\w-]+\.(?:py|mjs)\b|\b(?:experiments|speed|elements|fetch|crawl|job)\.json\b|\bskeptic\.md\b|\b(?:readiness|gaps)\.txt\b|\b(?:raw|page)\.html\b|\b(?:desktop|mobile|mobile-full)\.png\b|\bpages\/[\w-]+\/[\w.-]+\.\w+|\bfindings\/[\w-]+\.md\b|\brefs\/[\w.-]+/i;
/** Verdict and baseline words as the team's files write them, in capitals. */
const LABELS = /\b(?:ASSUMED|CONFIRMED|NOT_TESTABLE|DOWNGRADED?|REWORD(?:ED)?|REJECT(?:ED)?)\b/;

const literal = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export type ClientChange = {
  /** The plan's own reference, such as "H-1", which its other entries may quote. */
  ref: string | null;
  title: string;
  priority: Experiment['priority'];
  change: string | null;
  /** The other parts that were recorded, as [name, text]. */
  facts: [string, string][];
  steps: string[];
  method: string | null;
  /** The numbers the PDF gives the findings it cites. */
  findings: number[];
};

export type ClientInsights = {
  paragraphs: string[];
  nextStep: string | null;
  scores: ScoreOutOfTen[];
  plan: { source: 'experiments.json' | 'action-plan'; title: string; note: string; entries: ClientChange[] } | null;
  research: { title: string; items: { title: string | null; text: string }[] } | null;
};

/**
 * What the PDF may print from `report.insights`. Sentences about the team's workings are dropped,
 * as in the gaps, and nothing that points at a rejected claim is kept. The review summary is never
 * read into the result. Other wording is the audit's own.
 */
export function clientInsights(report: Report, numberOf: Map<string, number>): ClientInsights {
  const { insights, readiness } = report;
  const review = insights?.review;
  const refused = (review?.rejected ?? []).flatMap(({ id, title }) => {
    const named = title && title.length >= 8 ? [new RegExp(literal(title), 'i')] : [];
    return [new RegExp(`(?<![\\w-])${literal(id)}(?![\\w-])`, 'i'), ...named];
  });
  const known = new Map([...numberOf].map(([id, number]) => [id.toLowerCase(), number]));
  // Finding ids look alike ("F-04"), so one the report does not list was removed from it.
  const prefixes = new Set([...known.keys()].flatMap((id) => /^([a-z]+-)\d+$/.exec(id)?.[1] ?? []));
  const references = prefixes.size
    ? new RegExp(`(?<![\\w-])(?:${[...prefixes].join('|')})\\d+(?![\\w-])`, 'gi')
    : null;
  const rejects = (value: string) =>
    REJECTION.test(value) ||
    refused.some((pattern) => pattern.test(value)) ||
    (references !== null && (value.match(references) ?? []).some((id) => !known.has(id.toLowerCase())));

  /** The text without its internal sentences, with finding ids as the PDF's numbers; null if none is left. */
  const say = (value: string | null): string | null => {
    const lines = (value ?? '').split('\n').flatMap((line) => {
      if (REJECTION.test(line)) return [];
      const left = sentences(line).filter(
        (sentence) => ![INTERNAL, WORKINGS, LABELS].some((pattern) => pattern.test(sentence)) && !rejects(sentence),
      );
      return left.length ? [left.join(' ')] : [];
    });
    let kept = lines.join('\n');
    if (references) kept = kept.replace(references, (id) => `finding ${known.get(id.toLowerCase())}`);
    return clean(kept) || null;
  };

  const split = splitBottomLine(insights);

  // With claims rejected, an entry that cites no reported finding could rest on one of them.
  const anyRejected = Boolean(review && (review.rejected.length > 0 || (review.counts?.rejected ?? 0) > 0));
  const plan = insights?.experimentPlan ?? null;
  const entries = (plan?.experiments ?? []).flatMap((entry): ClientChange[] => {
    const { id, hypothesis, change, steps, metric, duration, decide, method } = entry;
    const all = [id, entry.title, hypothesis, change, ...steps, metric, duration, decide, method].join('\n');
    const findings = entry.findingIds.flatMap((finding) => numberOf.get(finding) ?? []).sort((a, b) => a - b);
    const title = say(entry.title);
    if (!title || rejects(all) || (anyRejected && findings.length === 0)) return [];
    const facts: [string, string | null][] = [
      ['Hypothesis', say(hypothesis)],
      ['Metric', say(metric)],
      ['Duration', say(duration)],
      ['Decision rule', say(decide)],
    ];
    return [
      {
        ref: say(id),
        title,
        priority: entry.priority,
        change: say(change),
        facts: facts.filter((fact): fact is [string, string] => fact[1] !== null),
        steps: steps.flatMap((step) => say(step) ?? []),
        method: say(method),
        findings,
      },
    ];
  });

  const research = insights?.research ?? null;
  const items = (research?.items ?? []).flatMap(({ title, text }) => {
    const left = say(text);
    return left && !rejects(`${title}\n${text}`) ? [{ title: say(title), text: left }] : [];
  });

  return {
    paragraphs: split.paragraphs.flatMap((paragraph) => say(paragraph) ?? []),
    nextStep: say(split.nextStep),
    scores: (insights?.scores ?? []).map((score) => ({
      ...score,
      toReach10: score.toReach10.flatMap((item) => {
        // A finding's title is printed throughout the PDF, so it is printed here as it is.
        if (item.findingId) return numberOf.has(item.findingId) ? [item] : [];
        const text = say(item.text);
        return text ? [{ ...item, text }] : [];
      }),
    })),
    plan: plan && entries.length ? { source: plan.source, ...planWording(plan), entries } : null,
    research:
      research && items.length
        ? { title: say(researchTitle(research, readiness.verdict)) ?? 'Research', items }
        : null,
  };
}

/** Findings in the order the PDF prints them, with their numbers. */
export function numbered(report: Pick<Report, 'findings'>) {
  return byImportance(report.findings).map((finding, index) => ({ finding, number: index + 1 }));
}
