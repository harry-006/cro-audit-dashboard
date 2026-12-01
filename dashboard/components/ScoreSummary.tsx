import type { Job, Report } from '@/lib/types';
import {
  baselineText,
  countPriority,
  findingsSummary,
  PRIORITIES,
  ratingBand,
  verdictText,
} from './report-logic';
import { QueryLink, useReportUrl } from './report-url';

/** Brings the tabbed findings into view after a link above them has changed the filter. */
export const showTabs = () => document.getElementById('report-tabs')?.scrollIntoView({ block: 'start' });

function Score({ score, rating }: Pick<Report, 'score' | 'rating'>) {
  const band = score === null ? undefined : ratingBand(score);
  return (
    <dl className="card raised glance__score">
      <div>
        <dt className="label">Overall score</dt>
        {score === null ? (
          <dd className="glance__word">
            No score
            <small>No overall score was recorded in findings.json.</small>
          </dd>
        ) : (
          <>
            <dd className="score">
              <b>{score}</b>/100
            </dd>
            <dd className="score__rating">{rating}</dd>
            {/* Decoration for the figure above, which says the same in words. */}
            <dd className="scale" aria-hidden="true">
              <i style={{ width: `${score}%` }} />
            </dd>
            {band && (
              <dd className="note">
                {band[0]} covers scores from {band[1]} to {band[2]}.
              </dd>
            )}
          </>
        )}
      </div>
    </dl>
  );
}

/** How many findings sit at each priority. A count above zero opens that filter. */
function Counts({ findings }: { findings: Report['findings'] }) {
  const { href } = useReportUrl();
  return (
    <ul className="counts" aria-label="Findings by priority">
      {PRIORITIES.map((priority) => {
        const count = countPriority(findings, priority);
        const inside = (
          <>
            <span className="label">{priority}</span>
            <span className="counts__figure">{count}</span>
            <span className="counts__word">{count === 1 ? 'finding' : 'findings'}</span>
          </>
        );
        return (
          <li key={priority}>
            {count > 0 ? (
              <QueryLink
                className="card linked counts__tile"
                href={href({ tab: 'findings', priority, finding: null })}
                onClick={showTabs}
              >
                {inside}
              </QueryLink>
            ) : (
              <div className="card counts__tile counts__tile--none">{inside}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Score, counts by priority and test readiness, each in its own box. */
export function ScoreSummary({ job, report }: { job: Job; report: Report }) {
  const { score, rating, readiness, findings } = report;
  const noNumbers = job.conversions === undefined || job.cvr === undefined;
  return (
    <section className="region" aria-labelledby="glance-title">
      <h2 id="glance-title" className="title">
        At a glance
      </h2>
      <div className="glance">
        <Score score={score} rating={rating} />
        <div className="glance__side">
          <Counts findings={findings} />
          <dl className="facts">
            <div className="card">
              <dt className="label">Findings</dt>
              <dd>{findingsSummary(findings)}</dd>
            </div>
            <div className="card">
              <dt className="label">Test readiness</dt>
              <dd>
                {verdictText(readiness.verdict)}
                {readiness.verdict === 'NOT_TESTABLE' && noNumbers && <small>No traffic numbers were given</small>}
              </dd>
            </div>
            <div className="card">
              <dt className="label">Baseline</dt>
              <dd>{baselineText(readiness.baseline)}</dd>
            </div>
          </dl>
        </div>
      </div>
    </section>
  );
}
