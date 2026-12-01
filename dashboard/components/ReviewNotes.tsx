import type { ReviewSummary } from '@/lib/insights';
import { StatePanel } from './StatePanel';

const VERDICTS = [
  ['confirmed', 'Confirmed'],
  ['downgraded', 'Downgraded'],
  ['reworded', 'Reworded'],
  ['rejected', 'Rejected'],
] as const;

function Counts({ review }: { review: ReviewSummary }) {
  const { counts, countsFrom, status } = review;
  const source =
    countsFrom === 'table'
      ? 'Counted from the verdicts in the review file, which states no totals.'
      : countsFrom === 'summary'
        ? 'Totals as the review file states them.'
        : '';
  const state =
    status === 'partial'
      ? 'The review is marked as partial.'
      : status === 'complete'
        ? 'The review is marked as complete.'
        : 'The review states no status.';
  return (
    <>
      {counts ? (
        <dl className="verdicts">
          {VERDICTS.map(([key, label]) => (
            <div key={key} className="card">
              <dt className="label">{label}</dt>
              {counts[key] === null ? <dd className="verdicts__none">Not stated</dd> : <dd>{counts[key]}</dd>}
            </div>
          ))}
        </dl>
      ) : (
        <StatePanel title="No review counts">
          <p>No totals or verdicts could be counted from the review file.</p>
        </StatePanel>
      )}
      <p className="note">
        {state} {source}
      </p>
    </>
  );
}

function Rejected({ review }: { review: ReviewSummary }) {
  const { rejected, counts } = review;
  const stated = counts?.rejected ?? null;
  const absent =
    stated === 0
      ? 'No claims were rejected.'
      : stated === null
        ? 'No rejected claims could be read from the review file.'
        : `The totals give ${stated} rejected, but none could be read one by one.`;
  return (
    <div className="card">
      <h3>Rejected claims</h3>
      {rejected.length === 0 ? (
        <p className="note">{absent}</p>
      ) : (
        <>
          {stated !== null && stated !== rejected.length && (
            <p className="note">
              The totals give {stated} rejected; {rejected.length} could be read one by one.
            </p>
          )}
          <ul className="rejected">
            {rejected.map((claim) => (
              <li key={claim.id}>
                <p>
                  <span className="f-id">{claim.id}</span>
                  {claim.title && <strong> {claim.title}</strong>}
                </p>
                <p className="note">{claim.reason ?? 'No reason was recorded.'}</p>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/** What the review of the findings decided. For the team: none of this goes into the client PDF. */
export function ReviewNotes({ review }: { review: ReviewSummary | null }) {
  return (
    <>
      <h2>Internal review notes</h2>
      <p className="internal" role="note">
        For the team only. Not included in the client PDF. Rejected claims are not findings: do not send them to a
        client.
      </p>
      {review ? (
        <>
          <Counts review={review} />
          <Rejected review={review} />
          {review.gapNotes.length > 0 && (
            <div className="card soft">
              <h3>What the audit says about rejected claims</h3>
              <ul className="plain">
                {review.gapNotes.map((gap, index) => (
                  <li key={index}>{gap}</li>
                ))}
              </ul>
            </div>
          )}
        </>
      ) : (
        <StatePanel title="No review summary">
          <p>
            findings/skeptic.md is missing or nothing could be read from it. This does not show whether the findings
            were reviewed.
          </p>
        </StatePanel>
      )}
    </>
  );
}
