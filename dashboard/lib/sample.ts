import { cp } from 'node:fs/promises';
import path from 'node:path';
import { getJob, jobDir, listJobs, updateJob } from './jobs';
import type { Step } from './types';

/** What the report reader and the files route use. The job record itself is never copied. */
const PARTS = [
  'FULL-AUDIT.md', 'ACTION-PLAN.md', 'findings.json', 'tracking.json', 'TRACKING.md', 'readiness.txt', 'pages',
  'experiments.json', 'findings/skeptic.md',
];
const STEPS: Step[] = ['crawl', 'capture', 'tracking', 'analysis', 'validate'];
const NO_SAMPLE = 'There is no sample data: sample mode needs one finished audit in data/audits.';

const stepMs = () => Number(process.env.SAMPLE_STEP_MS ?? 1200);
const pause = () => new Promise((resolve) => setTimeout(resolve, stepMs()));

/**
 * Stands in for an audit: walks through the progress steps, then copies the newest real report.
 * No page is captured and Claude is not called. The outcome is recorded on the job.
 */
export async function runSample(id: string): Promise<void> {
  try {
    if ((await getJob(id))?.step !== 'queued') return;
    const source = (await listJobs()).find((job) => job.step === 'done' && !job.sample);
    if (!source) {
      await updateJob(id, { step: 'failed', error: NO_SAMPLE });
      return;
    }
    for (const step of STEPS) {
      await updateJob(id, { step });
      await pause();
    }
    for (const part of PARTS) {
      const from = path.join(/*turbopackIgnore: true*/ jobDir(source.id), part);
      const to = path.join(/*turbopackIgnore: true*/ jobDir(id), part);
      await cp(/*turbopackIgnore: true*/ from, /*turbopackIgnore: true*/ to, { recursive: true }).catch(
        (error: NodeJS.ErrnoException) => {
          if (error.code !== 'ENOENT') throw error;
        },
      );
    }
    await updateJob(id, { step: 'done', sample: { source: source.url } });
  } catch (error) {
    console.error(error);
    await updateJob(id, { step: 'failed', error: 'The sample report could not be prepared.' }).catch(console.error);
  }
}
