'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { Job } from '@/lib/types';
import { isRunning } from './audit-client';
import { siteLabel } from './report-logic';
import { usePoll } from './use-poll';

const delay = () => 5000;

/** The top bar's link to the audit in progress, hidden on that audit's own page. */
export function RunningLink() {
  const path = usePathname();
  const { data } = usePoll<Job[]>('/api/audits', delay);
  const job = data?.find((entry) => isRunning(entry.step));
  if (!job || path === `/audits/${job.id}`) return null;
  return (
    <Link className="runlink" href={`/audits/${job.id}`}>
      <span className="spinner" aria-hidden="true" />
      <span>Running: {siteLabel(job.url)}</span>
    </Link>
  );
}
