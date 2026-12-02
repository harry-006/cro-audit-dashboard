import { randomBytes } from 'node:crypto';
import { mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Job } from './types';

export class InvalidIdError extends Error {
  override name = 'InvalidIdError';
}

const ID = /^\d{14}-[0-9a-f]{8}$/;

// The ignore comment stops the bundler from tracing the whole project for this runtime path.
export const auditsRoot = () =>
  process.env.CRO_DATA_DIR || path.join(/*turbopackIgnore: true*/ process.cwd(), 'data', 'audits');

/** The folder holding one audit. Rejects anything that is not a generated id. */
export function jobDir(id: string): string {
  if (!ID.test(id)) throw new InvalidIdError('Unknown audit id.');
  return path.join(auditsRoot(), id);
}

const isRunning = (job: Job) => job.step !== 'done' && job.step !== 'failed';

// One server process owns the store, so a promise chain is enough to serialise writes.
let queue: Promise<unknown> = Promise.resolve();
function locked<T>(work: () => Promise<T>): Promise<T> {
  const result = queue.then(work);
  queue = result.catch(() => {});
  return result;
}

async function save(job: Job): Promise<void> {
  const file = path.join(jobDir(job.id), 'job.json');
  await writeFile(`${file}.tmp`, JSON.stringify(job, null, 2));
  await rename(`${file}.tmp`, file);
}

export async function getJob(id: string): Promise<Job | null> {
  const file = path.join(jobDir(id), 'job.json');
  try {
    return JSON.parse(await readFile(file, 'utf8')) as Job;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

/** Newest first. Folders without a readable job are left out. */
export async function listJobs(): Promise<Job[]> {
  const names = await readdir(auditsRoot()).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  const jobs = await Promise.all(names.filter((n) => ID.test(n)).map((n) => getJob(n).catch(() => null)));
  return jobs.filter((job) => job !== null).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function createJob(url: string, opts: Pick<Job, 'conversions' | 'cvr' | 'lead'> = {}): Promise<Job> {
  return locked(async () => {
    const createdAt = new Date().toISOString();
    const id = `${createdAt.replace(/\D/g, '').slice(0, 14)}-${randomBytes(4).toString('hex')}`;
    const job: Job = { id, url, createdAt, step: 'queued', ...opts };
    await mkdir(jobDir(id), { recursive: true });
    await save(job);
    return job;
  });
}

export async function updateJob(id: string, patch: Partial<Omit<Job, 'id' | 'createdAt'>>): Promise<Job> {
  jobDir(id);
  return locked(async () => {
    const job = await getJob(id);
    if (!job) throw new InvalidIdError('Unknown audit id.');
    const next: Job = { ...job, ...patch, id: job.id, createdAt: job.createdAt };
    await save(next);
    return next;
  });
}

/**
 * Atomically marks an email as sent. True only for the first caller, so each email goes out at
 * most once per job even if two code paths race.
 */
export function claimEmail(id: string, kind: keyof NonNullable<Job['emailed']>): Promise<boolean> {
  jobDir(id);
  return locked(async () => {
    const job = await getJob(id);
    if (!job || job.emailed?.[kind]) return false;
    await save({ ...job, emailed: { ...job.emailed, [kind]: true } });
    return true;
  });
}

/**
 * Call once at server start. Jobs still waiting stay queued (the queue picks them up again); jobs
 * that were mid-run cannot have survived the restart and are marked failed. Returns the failed ids.
 */
export async function recoverStale(): Promise<string[]> {
  const failed: string[] = [];
  for (const job of (await listJobs()).filter((j) => isRunning(j) && j.step !== 'queued')) {
    await updateJob(job.id, { step: 'failed', error: 'The app stopped while this audit was running.' });
    failed.push(job.id);
  }
  return failed;
}
