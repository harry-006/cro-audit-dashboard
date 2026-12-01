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
  if (job.step === 'done') return <span className="chip">Done</span>;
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
          <div className="region" aria-hidden="true">
            <span className="skel skel--w80" />
            <span className="skel skel--w60" />
            <span className="skel skel--w80" />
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
        <div className="card history-card">
        <table className="table history">
          <thead>
            <tr>
              <th scope="col">Site</th>
              <th scope="col">Started</th>
              <th scope="col">Status</th>
              <th scope="col">Score</th>
            </tr>
          </thead>
          <tbody>
            {jobs.map((job) => (
              <tr key={job.id}>
                <td>
                  <Link className="site" href={`/audits/${job.id}`}>
                    {siteLabel(job.url)}
                  </Link>
                </td>
                <td className="muted">{formatDate(job.createdAt)}</td>
                <td>
                  <Status job={job} />
                </td>
                <td>
                  {job.step === 'done' ? (
                    <Score id={job.id} />
                  ) : (
                    <span className="muted">{job.step === 'failed' ? 'No report' : 'Not scored yet'}</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      )}
    </section>
  );
}
