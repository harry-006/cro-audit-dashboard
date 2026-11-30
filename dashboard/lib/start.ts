import { runAudit } from './run';

/** Starts the audit and returns at once. runAudit records the outcome on the job and never rejects. */
export function startAudit(id: string): void {
  void runAudit(id);
}
