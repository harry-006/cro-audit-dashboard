import { access, cp, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { analyze } from '../lib/claude';
import { createJob, getJob, jobDir, updateJob } from '../lib/jobs';
import { readReport } from '../lib/report';
import { runSample } from '../lib/sample';
import { collect } from '../lib/scripts';

vi.mock('../lib/claude', () => ({ analyze: vi.fn() }));
vi.mock('../lib/scripts', () => ({ collect: vi.fn() }));

const lead = { name: 'Asha Rao', email: 'asha@agency.example' };
let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'cro-sample-'));
  process.env.CRO_DATA_DIR = dir;
  process.env.SAMPLE_STEP_MS = '0';
});
afterEach(async () => {
  delete process.env.CRO_DATA_DIR;
  delete process.env.SAMPLE_STEP_MS;
  delete process.env.CRO_SAMPLE;
  await rm(dir, { recursive: true, force: true });
});

async function earlierAudit() {
  const job = await createJob('https://shop.example.com/');
  await cp(new URL('./fixtures/report-full', import.meta.url).pathname, jobDir(job.id), { recursive: true });
  await writeFile(path.join(jobDir(job.id), 'candidates.md'), 'working notes');
  await updateJob(job.id, { step: 'done' });
  return job;
}

describe('runSample', () => {
  it('copies the earlier report, marks it as sample and runs nothing real', async () => {
    const source = await earlierAudit();
    const job = await createJob('https://client.example.org/', { lead });
    await runSample(job.id);
    expect(await getJob(job.id)).toMatchObject({ step: 'done', url: job.url, lead, sample: { source: source.url } });
    expect((await readReport(jobDir(job.id))).findings).toEqual((await readReport(jobDir(source.id))).findings);
    await expect(access(path.join(jobDir(job.id), 'candidates.md'))).rejects.toThrow();
    expect(collect).not.toHaveBeenCalled();
    expect(analyze).not.toHaveBeenCalled();
  });

  it('uses a real audit as the source, never an earlier sample', async () => {
    const source = await earlierAudit();
    for (const url of ['https://one.example/', 'https://two.example/']) {
      const job = await createJob(url);
      await runSample(job.id);
      expect((await getJob(job.id))?.sample).toEqual({ source: source.url });
    }
  });

  it.each([
    ['there is no earlier audit', false],
    ['the server asks for the bundled sample, even with a real audit saved', true],
  ])('uses the bundled sample when %s', async (_name, forced) => {
    if (forced) {
      await earlierAudit();
      process.env.CRO_SAMPLE = 'bundled';
    }
    const job = await createJob('https://client.example.org/', { lead });
    await runSample(job.id);
    expect(await getJob(job.id)).toMatchObject({ step: 'done', sample: { source: 'https://shop.example.com/' } });
    const report = await readReport(jobDir(job.id));
    expect(report.findings.length).toBeGreaterThanOrEqual(6);
    expect(report.score).toBeGreaterThan(0);
    expect(report.emails).toEqual([]);
    expect(report.insights?.bottomLine).toBeTruthy();
    expect(report.insights?.nextStep).toBeTruthy();
    expect(report.insights?.experimentPlan?.experiments.length).toBeGreaterThan(0);
    expect(report.insights?.research?.items.length).toBeGreaterThan(0);
    for (const finding of report.findings.filter((f) => f.evidence_image)) {
      await access(path.join(jobDir(job.id), finding.evidence_image));
    }
    await access(path.join(jobDir(job.id), 'pages/home/mobile-full.png'));
  });
});
