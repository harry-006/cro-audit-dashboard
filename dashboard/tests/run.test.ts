import { chmod, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createJob, getJob, jobDir, updateJob } from '../lib/jobs';
import { runAudit, type RunAuditOptions } from '../lib/run';
import type { Run } from '../lib/scripts';
import type { Job } from '../lib/types';
import {
  failed, fakeCli, findingsJson, GOOD, OUTPUTS, success, validate, type FakeRun,
} from './fixtures/claude-harness';

let root: string;
let job: Job;
let steps: (string | undefined)[];

beforeEach(async () => {
  root = await realpath(await mkdtemp(path.join(tmpdir(), 'cro-run-')));
  process.env.CRO_DATA_DIR = path.join(root, 'audits');
  job = await createJob('https://example.com/', { conversions: 240, cvr: 1.8 });
  steps = [];
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(async () => {
  vi.restoreAllMocks();
  delete process.env.CRO_DATA_DIR;
  await rm(root, { recursive: true, force: true });
});

const note = async () => steps.push((await getJob(job.id))?.step);

const scripts: Run = async (_file, [script, ...rest]) => {
  await note();
  if (script === 'capture.py') {
    await mkdir(rest[1], { recursive: true });
    await writeFile(path.join(rest[1], 'page.html'), '<h1>Hi</h1>');
  }
  if (script === 'tracking_audit.py') {
    await writeFile(rest[rest.indexOf('--out') + 1], '{"inventory":[]}');
    await writeFile(rest[rest.indexOf('--md') + 1], '# Tracking\n');
  }
  const stdout = script === 'crawl_site.py' ? '{}' : 'Verdict: NOT_TESTABLE\n';
  return { code: 0, stdout, stderr: '', timedOut: false };
};

async function setup(runs: FakeRun[] = [GOOD]) {
  const cli = await fakeCli(root, runs);
  const env = { HOME: root, PATH: process.env.PATH, PAGESPEED_API_KEY: 'psi-secret-123' };
  const options: RunAuditOptions = {
    collect: { run: scripts, env },
    analyze: {
      command: cli.command,
      env,
      killGraceMs: 200,
      validate: async (...args) => {
        await note();
        return validate(...args);
      },
    },
  };
  return { ...cli, options };
}

const saved = () => getJob(job.id);

describe('runAudit', () => {
  it('moves the job through every step to done', async () => {
    const { options, calls } = await setup([{ ...GOOD, look: ['job.json'] }]);
    await runAudit(job.id, options);
    const [call] = await calls();
    expect(call.cwd).toBe(jobDir(job.id));
    expect(JSON.parse(call.seen['job.json']).step).toBe('analysis');
    // readiness, crawl, capture, tracking, then the report check
    expect(steps).toEqual(['crawl', 'crawl', 'capture', 'tracking', 'validate']);
    expect(await saved()).toEqual({ ...job, step: 'done' });
  });

  it('never gives Claude the PageSpeed key', async () => {
    const { options, calls } = await setup();
    await runAudit(job.id, options);
    const [call] = await calls();
    expect(JSON.stringify(call)).not.toContain('psi-secret-123');
  });

  it('keeps the capture failure and does not start Claude', async () => {
    const { options, calls } = await setup();
    options.collect!.run = async () => ({ code: 3, stdout: '', stderr: '', timedOut: false });
    job = await updateJob(job.id, { conversions: undefined, cvr: undefined });
    await runAudit(job.id, options);
    expect(await saved()).toMatchObject({ step: 'failed', error: expect.stringContaining('failed') });
    expect(await calls()).toEqual([]);
  });

  it('fails the job with the CLI message', async () => {
    const { options } = await setup([{ events: [failed('Not logged in · Please run /login')], exit: 1 }]);
    await runAudit(job.id, options);
    expect(await saved()).toEqual({
      ...job,
      step: 'failed',
      error: 'Claude reported an error: Not logged in · Please run /login',
    });
  });

  it('does not mark a report the reader rejects as done', async () => {
    const files = { ...OUTPUTS, 'findings.json': findingsJson({ findings: [{}] }) };
    const { options } = await setup([{ files, events: [success()] }]);
    await runAudit(job.id, options);
    expect(await saved()).toMatchObject({ step: 'failed', error: expect.stringContaining('findings.json') });
  });

  it.each([
    ['overwrites', 'not json'],
    ['empties', ''],
    ['rewrites', JSON.stringify({ id: 'other', url: 'https://evil.example/', step: 'queued', error: 'x' })],
  ])('keeps its own job record when the session %s job.json', async (_name, content) => {
    const { options } = await setup([{ files: { ...OUTPUTS, 'job.json': content }, events: [success()] }]);
    await runAudit(job.id, options);
    expect(await saved()).toEqual({ ...job, step: 'done' });
  });

  it('records a failure even when the session broke job.json', async () => {
    const run = { files: { 'job.json': '{' }, events: [failed('boom')], exit: 1 };
    const { options } = await setup([run]);
    await runAudit(job.id, options);
    expect(await saved()).toMatchObject({ url: job.url, step: 'failed', error: expect.stringContaining('boom') });
  });

  it('shows a plain message for an unexpected error', async () => {
    const { options } = await setup();
    options.analyze!.repoDir = path.join(root, 'private-folder');
    await expect(runAudit(job.id, options)).resolves.toBeUndefined();
    const result = await saved();
    expect(result?.step).toBe('failed');
    expect(result?.error).toContain('unexpected error');
    expect(result?.error).not.toContain('private-folder');
    expect(console.error).toHaveBeenCalled();
  });

  it('resolves for an unknown or invalid id', async () => {
    const { options, calls } = await setup();
    await expect(runAudit('20260101000000-0123abcd', options)).resolves.toBeUndefined();
    await expect(runAudit('../x', options)).resolves.toBeUndefined();
    expect(await calls()).toEqual([]);
  });

  it('resolves when the job record cannot be read at all', async () => {
    const { options } = await setup();
    await writeFile(path.join(jobDir(job.id), 'job.json'), '{');
    await expect(runAudit(job.id, options)).resolves.toBeUndefined();
  });

  it('is not blocked by a folder the session left where job.json is saved', async () => {
    const files = { ...OUTPUTS, 'job.json.tmp/x': 'x' };
    const { options } = await setup([{ files, events: [success()] }]);
    await runAudit(job.id, options);
    expect(await saved()).toEqual({ ...job, step: 'done' });
  });

  it('resolves when the job record cannot be written', async () => {
    const { options } = await setup();
    await chmod(jobDir(job.id), 0o500);
    try {
      await expect(runAudit(job.id, options)).resolves.toBeUndefined();
    } finally {
      await chmod(jobDir(job.id), 0o700);
    }
    expect(console.error).toHaveBeenCalled();
    expect(await readFile(path.join(jobDir(job.id), 'job.json'), 'utf8')).toContain('queued');
  });

  it.each(['analysis', 'done', 'failed'] as const)('leaves a job that is already %s alone', async (step) => {
    const { options, calls } = await setup();
    await updateJob(job.id, { step });
    await runAudit(job.id, options);
    expect(await saved()).toMatchObject({ step });
    expect(steps).toEqual([]);
    expect(await calls()).toEqual([]);
  });

  it('runs a job only once when started twice', async () => {
    const { options, calls } = await setup();
    await Promise.all([runAudit(job.id, options), runAudit(job.id, options)]);
    expect(await calls()).toHaveLength(1);
    expect((await saved())?.step).toBe('done');
  });
});
