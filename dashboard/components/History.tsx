'use client';

import Link from 'next/link';
import type { Job, Report } from '@/lib/types';
import { isRunning } from './audit-client';
import { formatDate, siteLabel } from './report-logic';
import { StatePanel } from './StatePanel';
import { usePoll } from './use-poll';

const listDelay = (jobs: Job[]) => (jobs.some((job) => isRunning(job.step)) ? 3000 : null);
const never = () => null;

function Score({ id }: { id: string }) {
  const { data, failed } = usePoll<{ report?: Report }>(`/api/audits/${id}`, never);
  if (!data) return <span className="muted">{failed ? 'Not available' : 'Loading'}</span>;
  const { score, rating } = data.report ?? {};
  if (score === undefined || score === null) return <span className="muted">No score</span>;
  return (
    <>
      {score} <span className="muted">{rating?.toLowerCase()}</span>
    </>
  );
}

function Status({ job }: { job: Job }) {
  if (job.step === 'done') return <span className="chip">{job.sample ? 'Sample' : 'Done'}</span>;
  if (job.step === 'failed') return <span className="chip chip--failed">Failed</span>;
  return <span className="chip white">Running</span>;
}

export function History() {
  const { data: jobs, failed, retry } = usePoll<Job[]>('/api/audits', listDelay);

  return (
    <section className="region" aria-labelledby="past" aria-busy={!jobs && !failed}>
      <div className="region__head">
        <h2 id="past">Past audits.</h2>
        <p className="note">Saved in dashboard/data/audits on this computer</p>
      </div>
      {!jobs && !failed && (
        <div role="status">
          <span className="visually-hidden">Loading past audits</span>
          <div className="history" aria-hidden="true">
            {[1, 2, 3].map((index) => (
              <div key={index} className="card">
                <span className="skel skel--w60" />
                <span className="skel skel--figure skel--w40" />
                <span className="skel skel--w80" />
              </div>
            ))}
          </div>
        </div>
      )}
      {failed && (
        <StatePanel
          tone="error"
          title="Past audits could not be read"
          actions={
            <button type="button" className="btn btn-secondary" onClick={retry}>
              Try again
            </button>
          }
        >
          <p>Check that the app is still running. The server terminal shows the reason.</p>
        </StatePanel>
      )}
      {jobs?.length === 0 && (
        <StatePanel title="No audits yet">
          <p>Each audit you run is listed here, so you can reopen its report later.</p>
        </StatePanel>
      )}
      {jobs && jobs.length > 0 && (
        <ul className="history">
          {jobs.map((job) => (
            <li key={job.id} className="card linked history__card">
              <div className="history__top">
                <h3>
                  <Link className="site stretched" href={`/audits/${job.id}`}>
                    {siteLabel(job.url)}
                  </Link>
                </h3>
                <Status job={job} />
              </div>
              <dl className="history__facts">
                <div>
                  <dt className="label">Score</dt>
                  <dd className="history__score">
                    {job.sample ? (
                      <span className="muted">Sample data</span>
                    ) : job.step === 'done' ? (
                      <Score id={job.id} />
                    ) : (
                      <span className="muted">{job.step === 'failed' ? 'No report' : 'Not scored yet'}</span>
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="label">Started</dt>
                  <dd>{formatDate(job.createdAt)}</dd>
                </div>
                <div className="history__contact">
                  <dt className="label">Contact</dt>
                  <dd>
                    {job.lead ? (
                      <>
                        {job.lead.name}
                        <br />
                        {job.lead.email}
                      </>
                    ) : (
                      'Not recorded'
                    )}
                  </dd>
                </div>
              </dl>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
