import type { Job, Report } from '@/lib/types';
import { baselineText, findingsSummary, verdictText } from './report-logic';

export function ScoreSummary({ job, report }: { job: Job; report: Report }) {
  const { score, rating, readiness, findings } = report;
  const noNumbers = job.conversions === undefined || job.cvr === undefined;
  return (
    <div className="score">
      <h2 className="visually-hidden">Score</h2>
      {score === null ? (
        <>
          <p className="score__none">No score</p>
          <p className="note">No overall score was recorded in findings.json.</p>
        </>
      ) : (
        <>
          <p className="score__fig">
            <b>{score}</b>
            <span>/100</span>
          </p>
          <p className="score__rating">{rating}</p>
        </>
      )}
      <dl className="facts">
        <div>
          <dt>Test readiness</dt>
          <dd>
            {verdictText(readiness.verdict)}
            {readiness.verdict === 'NOT_TESTABLE' && noNumbers && <small>No traffic numbers were given</small>}
          </dd>
        </div>
        <div>
          <dt>Baseline</dt>
          <dd>{baselineText(readiness.baseline)}</dd>
        </div>
        <div>
          <dt>Findings</dt>
          <dd>{findingsSummary(findings)}</dd>
        </div>
      </dl>
    </div>
  );
}
