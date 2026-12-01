'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { Job } from '@/lib/types';
import { failureTitle, isRunning, requestAudit } from './audit-client';
import { JobHeader, Progress } from './Progress';
import { ReportSkeleton } from './ReportSkeleton';
import { ReportView, type DoneAudit } from './ReportView';
import { RunAgain } from './RunAgain';
import { StatePanel } from './StatePanel';
import { usePoll } from './use-poll';

type Answer = DoneAudit | { job: Job };

const delay = ({ job }: Answer) => (isRunning(job.step) ? 3000 : null);

const back = (
  <Link className="btn btn-secondary" href="/">
    View all audits
  </Link>
);

export function AuditScreen({ id }: { id: string }) {
  const router = useRouter();
  const { data, status, failed, retry } = usePoll<Answer>(`/api/audits/${encodeURIComponent(id)}`, delay);

  if (status === 404) {
    return (
      <div className="container section">
        <StatePanel level={2} title="Audit not found" actions={back}>
          <p>There is no saved audit at this address.</p>
        </StatePanel>
      </div>
    );
  }
  if (!data) {
    if (!failed) return <ReportSkeleton />;
    return (
      <div className="container section">
      <StatePanel
        level={2}
        tone="error"
        title="The audit could not be loaded"
        actions={
          <>
            <button type="button" className="btn btn-primary" onClick={retry}>
              Try again
            </button>
            {back}
          </>
        }
      >
        <p>Check that the app is still running.</p>
      </StatePanel>
      </div>
    );
  }

  const { job } = data;
  const runAgain = async () => {
    const { url, conversions, cvr, lead } = job;
    router.push(`/audits/${await requestAudit({ url, conversions, cvr, ...lead })}`);
  };

  if (job.step === 'done') return <ReportView data={data as DoneAudit} onRunAgain={runAgain} />;

  if (job.step === 'failed') {
    return (
      <>
        <JobHeader job={job} />
        <div className="container section">
        <StatePanel
          level={2}
          tone="error"
          title={failureTitle(job.error)}
          actions={
            <>
              <RunAgain onRunAgain={runAgain} />
              {back}
            </>
          }
        >
          <p>{job.error || 'No reason was recorded.'}</p>
        </StatePanel>
        </div>
      </>
    );
  }

  return (
    <>
      {failed && (
        <p className="container note" role="status">
          The app is not responding. Trying again.
        </p>
      )}
      <Progress job={job} />
    </>
  );
}
