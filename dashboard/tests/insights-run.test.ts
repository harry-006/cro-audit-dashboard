// How the new report files travel through an analysis and into a sample report. No real Claude.
import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { analyze } from '../lib/claude';
import { createJob, jobDir, updateJob } from '../lib/jobs';
import { readReport } from '../lib/report';
import { runSample } from '../lib/sample';
import { fakeCli, GOOD, OUTPUTS, success, validate, type FakeRun } from './fixtures/claude-harness';

const PLAN = JSON.stringify([
  {
    id: 'E1', title: 'Name the product', hypothesis: 'Because we saw a slogan, we believe a name will help.',
    findings: ['F-01'], method: 'ship + baseline', metric: 'clicks', steps: ['Ship it'], duration: '4 weeks',
    decide: 'Keep if clicks rise',
  },
]);

let root: string;
let dir: string;

beforeEach(async () => {
  root = await realpath(await mkdtemp(path.join(tmpdir(), 'cro-plan-')));
  dir = path.join(root, 'audit');
  await mkdir(path.join(dir, 'pages', 'home'), { recursive: true });
  await writeFile(path.join(dir, 'job.json'), JSON.stringify({ url: 'https://example.com/' }));
});
afterEach(() => rm(root, { recursive: true, force: true }));

async function run(runs: FakeRun[]) {
  const cli = await fakeCli(root, runs);
  await analyze(dir, () => {}, { command: cli.command, validate, env: { HOME: root, PATH: process.env.PATH } });
  return cli.calls();
}
const wrote = (files: Record<string, string>) => ({ files: { ...OUTPUTS, ...files }, events: [success()] });

describe('experiments.json in an analysis', () => {
  it('is asked for and read', async () => {
    const [call] = await run([wrote({ 'experiments.json': PLAN })]);
    expect(call.stdin).toContain('## experiments.json shape');
    expect(call.stdin).toContain('**Next step:**');
    expect((await readReport(dir)).insights?.experimentPlan?.source).toBe('experiments.json');
  });

  it.each([
    ['missing', {}],
    ['malformed', { 'experiments.json': '{' }],
  ])('does not fail or repair a good audit when %s', async (_name, files) => {
    expect(await run([wrote(files)])).toHaveLength(1);
    expect((await readReport(dir)).insights?.experimentPlan?.source).not.toBe('experiments.json');
  });

  it('does not count a file left from before the run', async () => {
    await writeFile(path.join(dir, 'experiments.json'), PLAN);
    await run([GOOD]);
    expect(existsSync(path.join(dir, 'experiments.json'))).toBe(false);
  });

  it('is fixed along with a rejected report', async () => {
    const calls = await run([wrote({ 'ACTION-PLAN.md': 'x', 'experiments.json': '{' }), GOOD]);
    expect(calls[1].stdin).toContain('Also fix these problems in experiments.json');
    expect(calls[1].stdin).toContain('experiments.json is not a JSON list of experiments.');
  });

  it('is not mentioned in a repair when it is sound', async () => {
    const calls = await run([wrote({ 'ACTION-PLAN.md': 'x', 'experiments.json': PLAN }), GOOD]);
    expect(calls[1].stdin).not.toContain('Also fix these problems');
    expect(calls[1].stdin).toContain('editing those three files');
  });
});

describe('sample reports', () => {
  beforeEach(() => {
    process.env.CRO_DATA_DIR = path.join(root, 'audits');
    process.env.SAMPLE_STEP_MS = '0';
  });
  afterEach(() => {
    delete process.env.CRO_DATA_DIR;
    delete process.env.SAMPLE_STEP_MS;
  });

  it('copy the experiment plan and the review, not other working files', async () => {
    const source = await createJob('https://shop.example.com/');
    const from = jobDir(source.id);
    await cp(new URL('./fixtures/report-full', import.meta.url).pathname, from, { recursive: true });
    await mkdir(path.join(from, 'findings'));
    await writeFile(path.join(from, 'findings', 'skeptic.md'), 'Counts: CONFIRMED 2, REJECT 0');
    await writeFile(path.join(from, 'findings', 'ux.md'), 'working notes');
    await writeFile(path.join(from, 'experiments.json'), PLAN);
    await updateJob(source.id, { step: 'done' });

    const job = await createJob('https://client.example.org/');
    await runSample(job.id);

    const copy = jobDir(job.id);
    expect((await readReport(copy)).insights).toEqual((await readReport(from)).insights);
    expect(await readFile(path.join(copy, 'experiments.json'), 'utf8')).toBe(PLAN);
    expect(existsSync(path.join(copy, 'findings', 'ux.md'))).toBe(false);
  });
});
