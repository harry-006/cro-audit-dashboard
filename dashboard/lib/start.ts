import { runAudit } from './run';
import { runSample } from './sample';

/** Real audits run only when AUDIT_MODE is exactly "live"; anything else shows sample data. */
export const isLive = () => process.env.AUDIT_MODE === 'live';

/** Starts the work and returns at once. Both runners record the outcome on the job and never reject. */
export function startAudit(id: string): void {
  void (isLive() ? runAudit(id) : runSample(id));
}
