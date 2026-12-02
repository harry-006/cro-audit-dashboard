import { getJob, listJobs, updateJob } from './jobs';
import { sendEmail } from './email';
import { runJob } from './start';

/** How many audits run at once. Each one runs Chromium and Claude, so the default is 1. */
export function concurrency(): number {
  const n = Number.parseInt(process.env.AUDIT_CONCURRENCY ?? '', 10);
  return Number.isFinite(n) && n >= 1 ? n : 1;
}

const running = new Set<string>();
let pumping: Promise<void> = Promise.resolve();

async function fill(): Promise<void> {
  while (running.size < concurrency()) {
    // The store is the queue: oldest queued job first, so a restart loses nothing.
    const next = (await listJobs())
      .filter((job) => job.step === 'queued' && !running.has(job.id))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))[0];
    if (!next) return;
    running.add(next.id);
    void work(next.id);
  }
}

async function work(id: string): Promise<void> {
  try {
    await runJob(id).catch(console.error);
    // A runner that gave up without recording an outcome must not be picked up again forever.
    if ((await getJob(id))?.step === 'queued') {
      await updateJob(id, { step: 'failed', error: 'The audit stopped because of an unexpected error.' });
    }
    const step = (await getJob(id))?.step;
    if (step === 'done') await sendEmail(id, 'done');
    else if (step === 'failed') await sendEmail(id, 'failed');
  } catch (error) {
    console.error(error);
  } finally {
    running.delete(id);
    enqueue();
  }
}

/** Starts queued audits while there is a free slot. Safe to call at any time; never rejects. */
export function enqueue(): Promise<void> {
  pumping = pumping.then(fill).catch(console.error);
  return pumping;
}

/** 1 for the next audit to start, 2 for the one after, and so on; null when not waiting. */
export async function queuePosition(id: string): Promise<number | null> {
  const waiting = (await listJobs())
    .filter((job) => job.step === 'queued' && !running.has(job.id))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  const at = waiting.findIndex((job) => job.id === id);
  return at < 0 ? null : at + 1;
}

/** For tests. */
export const runningCount = () => running.size;
