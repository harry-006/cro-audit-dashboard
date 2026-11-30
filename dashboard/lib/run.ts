import { rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { analyze, AnalysisError, VALIDATING, type AnalyzeOptions } from './claude';
import { getJob, jobDir, updateJob } from './jobs';
import { collect, CollectError, type CollectOptions } from './scripts';
import type { Job } from './types';

export type RunAuditOptions = { collect?: CollectOptions; analyze?: AnalyzeOptions };

const UNEXPECTED = 'The audit stopped because of an unexpected error. Details are in the server terminal.';

/**
 * Writes the job from memory. The analysis can write inside the audit folder, so job.json is not
 * read back once it has started: updateJob would trust whatever is there, even another job's id.
 */
async function save(job: Job): Promise<void> {
  const file = path.join(jobDir(job.id), 'job.json');
  // The session may have made a folder of this name, which would block every later save.
  await rm(/*turbopackIgnore: true*/ `${file}.tmp`, { recursive: true, force: true });
  await writeFile(`${file}.tmp`, JSON.stringify(job, null, 2));
  await rename(`${file}.tmp`, file);
}

async function audit(id: string, options: RunAuditOptions): Promise<void> {
  const job = await getJob(id);
  if (job?.step !== 'queued') return;

  // Saves run one after another, so a slow earlier step cannot overwrite the outcome.
  let saved: Promise<void> = Promise.resolve();
  const record = (patch: Partial<Job>) =>
    (saved = saved.then(() => save({ ...job, ...patch })).catch(console.error));

  try {
    const dir = jobDir(id);
    await collect(job, dir, options.collect);
    await updateJob(id, { step: 'analysis' });
    const progress = (message: string) => {
      if (message === VALIDATING) record({ step: 'validate' });
    };
    await analyze(dir, progress, options.analyze);
    await record({ step: 'done' });
  } catch (cause) {
    console.error(cause);
    const safe = cause instanceof CollectError || cause instanceof AnalysisError;
    await record({ step: 'failed', error: safe ? cause.message : UNEXPECTED });
  }
}

const active = new Set<string>();

/**
 * Runs a queued audit from capture to checked report. The outcome is recorded on the job, so this
 * never rejects.
 */
export async function runAudit(id: string, options: RunAuditOptions = {}): Promise<void> {
  if (active.has(id)) return;
  active.add(id);
  try {
    await audit(id, options);
  } catch (error) {
    console.error(error);
  } finally {
    active.delete(id);
  }
}
