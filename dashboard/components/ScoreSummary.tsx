import type { Job, Report } from '@/lib/types';
import { baselineText, findingsSummary, verdictText } from './report-logic';

/** Four short facts, in the kit's StatRow form. */
export function ScoreSummary({ job, report }: { job: Job; report: Report }) {
  const { score, rating, readiness, findings } = report;
  const noNumbers = job.conversions === undefined || job.cvr === undefined;
  return (
    <>
      <h2 className="visually-hidden">Score</h2>
      <dl className="statrow">
        <div>
          <dt className="eyebrow">Overall score</dt>
          {score === null ? (
            <dd>
              No score
              <small>No overall score was recorded in findings.json.</small>
            </dd>
          ) : (
            <dd>
              <b>{score}</b>/100<small>{rating}</small>
            </dd>
          )}
        </div>
        <div>
          <dt className="eyebrow">Test readiness</dt>
          <dd>
            {verdictText(readiness.verdict)}
            {readiness.verdict === 'NOT_TESTABLE' && noNumbers && <small>No traffic numbers were given</small>}
          </dd>
        </div>
        <div>
          <dt className="eyebrow">Baseline</dt>
          <dd>{baselineText(readiness.baseline)}</dd>
        </div>
        <div>
          <dt className="eyebrow">Findings</dt>
          <dd>{findingsSummary(findings)}</dd>
        </div>
      </dl>
    </>
  );
}
