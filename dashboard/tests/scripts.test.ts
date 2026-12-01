import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createJob, getJob, jobDir } from '../lib/jobs';
import { collect, CollectError, runProcess, type Run, type RunResult } from '../lib/scripts';
import type { Job } from '../lib/types';

type Call = {
  file: string;
  script: string;
  args: string[];
  env: Record<string, string>;
  timeoutMs: number;
  step: string | undefined;
};
type Reply = Partial<RunResult>;

let root: string;
let job: Job;
let dir: string;
let calls: Call[];

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'cro-scripts-'));
  process.env.CRO_DATA_DIR = root;
  job = await createJob('https://example.com/');
  dir = jobDir(job.id);
  calls = [];
});

afterEach(async () => {
  delete process.env.CRO_DATA_DIR;
  await rm(root, { recursive: true, force: true });
});

const TRACKING = { has_analytics: true, inventory: [{ vendor: 'Fathom', ids: [] }], issues: [], access_requests: [] };

/** Behaves like the real scripts: writes their files, then reports exit code and output. */
function fake(replies: Record<string, Reply> = {}, tracking: object = TRACKING): Run {
  return async (file, args, { env, timeoutMs }) => {
    const [script, ...rest] = args;
    calls.push({ file, script, args: rest, env, timeoutMs, step: (await getJob(job.id))?.step });
    const result: RunResult = { code: 0, stdout: '', stderr: '', timedOut: false, ...replies[script] };
    if (script === 'crawl_site.py' && !replies[script]) result.stdout = '{"site": "https://example.com/"}\n';
    if (script === 'test_readiness.py' && !replies[script]) result.stdout = 'Verdict: LIMITED\n';
    if (script === 'capture.py' && result.code === 0) {
      const page = rest[1];
      await mkdir(page, { recursive: true });
      await writeFile(path.join(page, 'page.html'), '<h1>Hi</h1>');
      await writeFile(path.join(page, 'gaps.txt'), '');
    }
    if (script === 'tracking_audit.py' && result.code === 0) {
      await writeFile(rest[rest.indexOf('--out') + 1], JSON.stringify(tracking));
      await writeFile(rest[rest.indexOf('--md') + 1], '# Tracking inventory\n');
    }
    return result;
  };
}

const read = (name: string) => readFile(path.join(dir, name), 'utf8');
const call = (script: string) => calls.find((c) => c.script === script)!;
const scripts = () => calls.map((c) => c.script);

async function failure(run: Run, target: Job = job): Promise<string> {
  const error = await collect(target, dir, { run, env: {} }).then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(CollectError);
  const saved = await getJob(job.id);
  expect(saved).toMatchObject({ step: 'failed', error: (error as Error).message });
  return saved!.error!;
}

describe('collect', () => {
  it('writes every capture file', async () => {
    await collect(job, dir, { run: fake(), env: {} });
    for (const name of ['crawl.json', 'pages/home/page.html', 'tracking.json', 'TRACKING.md', 'readiness.txt']) {
      expect(existsSync(path.join(dir, name)), name).toBe(true);
    }
    expect(JSON.parse(await read('crawl.json'))).toEqual({ site: 'https://example.com/' });
  });

  it('moves the job through crawl, capture and tracking, and leaves it running', async () => {
    await collect(job, dir, { run: fake(), env: {} });
    expect(calls.map((c) => [c.script, c.step])).toEqual([
      ['crawl_site.py', 'crawl'],
      ['capture.py', 'capture'],
      ['tracking_audit.py', 'tracking'],
    ]);
    const saved = await getJob(job.id);
    expect(saved?.step).toBe('tracking');
    expect(saved?.error).toBeUndefined();
  });

  it('passes URL as one argument', async () => {
    const url = 'https://example.com/a?x=1&y=$(touch${IFS}pwned);`id`|cat';
    await collect({ ...job, url }, dir, { run: fake(), env: {}, scriptsDir: '/repo/scripts' });
    const home = path.join(dir, 'pages', 'home');
    expect(call('crawl_site.py').args).toEqual([url, '--json']);
    expect(call('capture.py').args).toEqual([url, home]);
    expect(call('tracking_audit.py').args).toEqual([
      url,
      '--out',
      path.join(dir, 'tracking.json'),
      '--md',
      path.join(dir, 'TRACKING.md'),
    ]);
    expect(calls.map((c) => c.file)).toEqual(Array(3).fill('/repo/scripts/cro-py'));
  });

  it('finds the repo scripts by default', async () => {
    await collect(job, dir, { run: fake(), env: {} });
    expect(existsSync(calls[0].file)).toBe(true);
    expect(calls[0].file.endsWith(path.join('skills', 'cro', 'scripts', 'cro-py'))).toBe(true);
  });

  it.each(['file:///etc/passwd', '--help', ''])('runs nothing for a non-web address %j', async (url) => {
    expect(await failure(fake(), { ...job, url })).toContain('http');
    expect(calls).toEqual([]);
  });

  it('gives each script 300 seconds', async () => {
    await collect(job, dir, { run: fake(), env: {} });
    expect(calls.map((c) => c.timeoutMs)).toEqual([300_000, 300_000, 300_000]);
  });

  it('lists what the crawl refused to read among the gaps', async () => {
    const gaps = ['sitemap not read: too large', 'child sitemap not read: too large'];
    const stdout = JSON.stringify({ site: 'https://example.com/', gaps });
    await collect(job, dir, { run: fake({ 'crawl_site.py': { stdout } }), env: {} });
    expect(await read('pages/home/gaps.txt')).toBe(`${gaps.join('\n')}\n`);
  });

  it('exit 3 fails as blocked', async () => {
    const message = await failure(fake({ 'capture.py': { code: 3 } }));
    expect(message).toContain('site blocked the capture');
    expect(scripts()).toEqual(['crawl_site.py', 'capture.py']);
  });

  it.each([
    ['crawl_site.py', 1],
    ['capture.py', 2],
    ['tracking_audit.py', 3],
  ])('timeout fails the job in %s', async (script, ran) => {
    const message = await failure(fake({ [script]: { code: null, timedOut: true } }));
    expect(message).toMatch(/longer than 5 minutes/);
    expect(calls).toHaveLength(ran);
  });

  it.each(['crawl_site.py', 'capture.py', 'tracking_audit.py'])('fails with the script error from %s', async (script) => {
    const stderr = 'NotOpenSSLWarning: noise\nError: cannot fetch https://example.com/: {\n  "error": "boom"\n}\n';
    expect(await failure(fake({ [script]: { code: 1, stderr } }))).toContain('"error": "boom"');
  });

  it('keeps a long script error short', async () => {
    const message = await failure(fake({ 'crawl_site.py': { code: 1, stderr: `Error: ${'x'.repeat(5000)}` } }));
    expect(message.length).toBeLessThan(450);
  });

  it('fails when a script cannot be started', async () => {
    const run: Run = async () => {
      throw new Error('spawn cro-py ENOENT');
    };
    expect(await failure(run)).toContain('ENOENT');
  });

  it('fails when the crawl output is not JSON', async () => {
    expect(await failure(fake({ 'crawl_site.py': { stdout: 'oops' } }))).toContain('crawl');
    expect(scripts()).toEqual(['crawl_site.py']);
  });

  it('fails when capture succeeds without a rendered page', async () => {
    const run = fake();
    const noPage: Run = async (file, args, options) => {
      const result = await run(file, args, options);
      if (args[0] === 'capture.py') await rm(path.join(args[2], 'page.html'));
      return result;
    };
    expect(await failure(noPage)).toContain('capture the page');
    expect(scripts()).not.toContain('tracking_audit.py');
  });

  const loadWarning = 'warning: https://example.com/: Page.goto: Timeout 45000ms exceeded.\n';

  it('fails rather than report no analytics for a page that never loaded', async () => {
    const empty = { has_analytics: false, inventory: [], issues: [], access_requests: [] };
    const run = fake({ 'tracking_audit.py': { stderr: loadWarning } }, empty);
    expect(await failure(run)).toContain('tracking check');
  });

  it('records a gap when the tracking page load was incomplete', async () => {
    await collect(job, dir, { run: fake({ 'tracking_audit.py': { stderr: loadWarning } }), env: {} });
    expect(await read('pages/home/gaps.txt')).toMatch(/tracking inventory may be incomplete/);
  });

  it('accepts an empty inventory from a page that loaded', async () => {
    const empty = { has_analytics: false, inventory: [], issues: [], access_requests: [] };
    await collect(job, dir, { run: fake({}, empty), env: {} });
    expect(await read('pages/home/gaps.txt')).toBe('');
  });
});

describe('test readiness', () => {
  it('without numbers writes ASSUMED and NOT_TESTABLE', async () => {
    await collect(job, dir, { run: fake(), env: {} });
    const text = await read('readiness.txt');
    expect(text).toContain('Baseline: ASSUMED');
    expect(text).toContain('Verdict: NOT_TESTABLE');
    expect(scripts()).not.toContain('test_readiness.py');
  });

  it.each([{ conversions: 40 }, { cvr: 2.1 }])('treats a single number %j as no numbers', async (numbers) => {
    await collect({ ...job, ...numbers }, dir, { run: fake(), env: {} });
    expect(await read('readiness.txt')).toContain('Baseline: ASSUMED');
    expect(scripts()).not.toContain('test_readiness.py');
  });

  it('with both numbers saves the calculator output as CONFIRMED', async () => {
    await collect({ ...job, conversions: 240, cvr: 1.8 }, dir, { run: fake(), env: {} });
    expect(call('test_readiness.py').args).toEqual(['--conversions', '240', '--cvr', '1.8']);
    const text = await read('readiness.txt');
    expect(text).toMatch(/^Baseline: CONFIRMED/);
    expect(text).toContain('Verdict: LIMITED');
  });

  it('rejects impossible numbers before loading the site', async () => {
    const reply = { code: 2, stderr: 'Error: need conversions > 0, 0 < cvr < 100\n' };
    const message = await failure(fake({ 'test_readiness.py': reply }), { ...job, conversions: 0, cvr: 2 });
    expect(message).toContain('need conversions > 0');
    expect(scripts()).toEqual(['test_readiness.py']);
  });
});

describe('script environment', () => {
  const server = {
    HOME: '/Users/me',
    PATH: '/usr/bin',
    TMPDIR: '/tmp/x',
    PAGESPEED_API_KEY: 'psi-secret-123',
    ANTHROPIC_API_KEY: 'sk-ant-secret',
    CLAUDE_CODE_ENTRYPOINT: 'cli',
    HTTPS_PROXY: 'http://proxy.example:8080',
    AWS_SECRET_ACCESS_KEY: 'aws-secret',
  };

  it('passes only an allowlist', async () => {
    await collect({ ...job, conversions: 240, cvr: 1.8 }, dir, { run: fake(), env: server });
    expect(calls).toHaveLength(4);
    for (const { script, env } of calls) {
      const { PAGESPEED_API_KEY: _, ...rest } = env;
      expect(rest, script).toEqual({
        HOME: '/Users/me',
        PATH: '/usr/bin',
        TMPDIR: '/tmp/x',
        LANG: 'en_US.UTF-8',
        PYTHONDONTWRITEBYTECODE: '1',
      });
    }
  });

  it('passes PAGESPEED_API_KEY to scripts only', async () => {
    await collect(job, dir, { run: fake(), env: server });
    expect(call('capture.py').env.PAGESPEED_API_KEY).toBe('psi-secret-123');
    for (const c of calls.filter((c) => c.script !== 'capture.py')) {
      expect(c.env).not.toHaveProperty('PAGESPEED_API_KEY');
    }
    expect(JSON.stringify(calls.map((c) => [c.file, c.args]))).not.toContain('psi-secret-123');
    for (const entry of await readdir(dir, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile()) continue;
      expect(await readFile(path.join(entry.parentPath, entry.name), 'utf8')).not.toContain('psi-secret-123');
    }
  });

  it('keeps PAGESPEED_API_KEY out of the job error', async () => {
    const run = fake({ 'capture.py': { code: 1, stderr: 'Error: GET /run?key=psi-secret-123 failed' } });
    await expect(collect(job, dir, { run, env: server })).rejects.toThrow(CollectError);
    expect(await read('job.json')).not.toContain('psi-secret-123');
    expect(await read('job.json')).toContain('key=[hidden]');
  });

  it('reads the server environment by default', async () => {
    process.env.PAGESPEED_API_KEY = 'from-server';
    try {
      await collect(job, dir, { run: fake() });
    } finally {
      delete process.env.PAGESPEED_API_KEY;
    }
    expect(call('capture.py').env.PAGESPEED_API_KEY).toBe('from-server');
  });
});

describe('runProcess', () => {
  const env = { PATH: process.env.PATH! };
  const node = (code: string, args: string[] = [], timeoutMs = 10_000) =>
    runProcess(process.execPath, ['-e', code, ...args], { env, timeoutMs });

  it('hands over arguments without a shell', async () => {
    const hostile = ['a b', '$(id)', ';ls', "it's"];
    const result = await node('console.log(JSON.stringify(process.argv.slice(1)))', hostile);
    expect(result).toMatchObject({ code: 0, timedOut: false });
    expect(JSON.parse(result.stdout)).toEqual(hostile);
  });

  it('returns the exit code and both outputs', async () => {
    const result = await node('process.stdout.write("out"); process.stderr.write("err"); process.exitCode = 3');
    expect(result).toEqual({ code: 3, stdout: 'out', stderr: 'err', timedOut: false });
  });

  it('gives the child only the environment passed in', async () => {
    process.env.CRO_LEAK_CHECK = '1';
    try {
      const result = await node('console.log(process.env.CRO_LEAK_CHECK ?? "absent")');
      expect(result.stdout.trim()).toBe('absent');
    } finally {
      delete process.env.CRO_LEAK_CHECK;
    }
  });

  it('rejects when the program does not exist', async () => {
    await expect(runProcess('/no/such/program', [], { env, timeoutMs: 1000 })).rejects.toThrow(/ENOENT/);
  });

  it('stops the script and everything it started at the time limit', async () => {
    // The grandchild ignores SIGTERM and holds the output pipes open.
    const grandchild = 'process.on("SIGTERM", () => {}); setInterval(() => {}, 1000)';
    const parent = `
      const child = require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(grandchild)}], { stdio: 'inherit' });
      console.log(child.pid);
      setInterval(() => {}, 1000);`;
    const result = await node(parent, [], 1000);
    expect(result.timedOut).toBe(true);
    const pid = Number(result.stdout.trim());
    expect(pid).toBeGreaterThan(0);
    await expect.poll(() => alive(pid), { timeout: 3000 }).toBe(false);
  }, 15_000);
});

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}
