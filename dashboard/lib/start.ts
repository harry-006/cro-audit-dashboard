import { runAudit } from './run';
import { runSample } from './sample';

/** Real audits run only when AUDIT_MODE is exactly "live"; anything else shows sample data. */
export const isLive = () => process.env.AUDIT_MODE === 'live';

/** Runs one audit to the end. Both runners record the outcome on the job and never reject. */
export const runJob = (id: string): Promise<void> => (isLive() ? runAudit(id) : runSample(id));

/** Starts the work and returns at once. Both runners record the outcome on the job and never reject. */
export function startAudit(id: string): void {
  void runJob(id);
}
