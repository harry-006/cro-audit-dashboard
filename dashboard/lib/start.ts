import { updateJob } from './jobs';

/**
 * Placeholder until Task 4 adds runAudit. Failing the job keeps it from staying queued,
 * which would block every later audit.
 */
export function startAudit(id: string): void {
  updateJob(id, { step: 'failed', error: 'Running audits is not built yet.' }).catch(console.error);
}
