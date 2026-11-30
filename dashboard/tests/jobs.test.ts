import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createJob, getJob, InvalidIdError, JobBusyError, listJobs, recoverStale, updateJob } from '../lib/jobs';

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'cro-jobs-'));
  process.env.CRO_DATA_DIR = dir;
});

afterEach(async () => {
  delete process.env.CRO_DATA_DIR;
  await rm(dir, { recursive: true, force: true });
});

describe('job store', () => {
  it('creates a queued job and reads it back', async () => {
    const job = await createJob('https://example.com/', { conversions: 40, cvr: 2.1 });
    expect(job).toMatchObject({ url: 'https://example.com/', step: 'queued', conversions: 40, cvr: 2.1 });
    expect(await getJob(job.id)).toEqual(job);
  });

  it('returns null for an unknown id', async () => {
    expect(await getJob('20260101000000-0123abcd')).toBeNull();
  });

  it.each(['..', '../x', 'a/b', '20260101000000-0123abcd/..', ''])('rejects id with path characters %j', async (id) => {
    await expect(getJob(id)).rejects.toThrow(InvalidIdError);
    await expect(updateJob(id, { step: 'done' })).rejects.toThrow(InvalidIdError);
  });

  it('updates fields but never id or createdAt', async () => {
    const job = await createJob('https://example.com/');
    const next = await updateJob(job.id, { step: 'capture', id: 'x', createdAt: 'y' } as never);
    expect(next).toEqual({ ...job, step: 'capture' });
  });

  it('keeps both of two simultaneous updates', async () => {
    const job = await createJob('https://example.com/');
    await Promise.all([updateJob(job.id, { step: 'failed' }), updateJob(job.id, { error: 'boom' })]);
    expect(await getJob(job.id)).toMatchObject({ step: 'failed', error: 'boom' });
  });

  it('refuses second running job', async () => {
    await createJob('https://example.com/');
    await expect(createJob('https://example.org/')).rejects.toThrow(JobBusyError);
  });

  it('refuses one of two simultaneous creates', async () => {
    const results = await Promise.allSettled([createJob('https://a.example.com/'), createJob('https://b.example.com/')]);
    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
  });

  it.each(['done', 'failed'] as const)('allows a new job once the last is %s', async (step) => {
    const first = await createJob('https://example.com/');
    await updateJob(first.id, { step });
    await expect(createJob('https://example.org/')).resolves.toMatchObject({ step: 'queued' });
  });

  it('lists newest first and skips broken folders', async () => {
    const a = await createJob('https://a.example.com/');
    await updateJob(a.id, { step: 'done' });
    await new Promise((r) => setTimeout(r, 5));
    const b = await createJob('https://b.example.com/');
    await mkdir(path.join(dir, '20260101000000-deadbeef'));
    await writeFile(path.join(dir, '20260101000000-deadbeef', 'job.json'), '{broken');
    await mkdir(path.join(dir, 'stray'));
    expect((await listJobs()).map((j) => j.id)).toEqual([b.id, a.id]);
  });

  it('lists nothing before the data folder exists', async () => {
    process.env.CRO_DATA_DIR = path.join(dir, 'missing');
    expect(await listJobs()).toEqual([]);
  });

  it('leaves no temporary files behind', async () => {
    const job = await createJob('https://example.com/');
    await updateJob(job.id, { step: 'crawl' });
    expect(await readdir(path.join(dir, job.id))).toEqual(['job.json']);
  });

  it('marks running job failed after restart', async () => {
    const done = await createJob('https://a.example.com/');
    await updateJob(done.id, { step: 'done' });
    const running = await createJob('https://b.example.com/');
    await updateJob(running.id, { step: 'analysis' });
    await recoverStale();
    expect(await getJob(running.id)).toMatchObject({ step: 'failed', error: expect.stringContaining('stopped') });
    expect(await getJob(done.id)).toMatchObject({ step: 'done' });
  });
});
