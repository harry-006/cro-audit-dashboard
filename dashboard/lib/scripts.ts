import { spawn } from 'node:child_process';
import { access, appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { updateJob } from './jobs';
import type { Job, Step } from './types';

/** Why the capture stage failed, in words that are safe to show. The job is already marked failed. */
export class CollectError extends Error {
  override name = 'CollectError';
}

export type RunResult = { code: number | null; stdout: string; stderr: string; timedOut: boolean };

export type Run = (
  file: string,
  args: string[],
  options: { env: Record<string, string>; timeoutMs: number },
) => Promise<RunResult>;

export type CollectOptions = {
  run?: Run;
  /** The server's environment; scripts receive only an allowlist of it. */
  env?: Readonly<Record<string, string | undefined>>;
  scriptsDir?: string;
};

const TIMEOUT_MS = 300_000;
const KILL_GRACE_MS = 2_000;

/** Runs a program without a shell. At the time limit its whole process group is stopped. */
export const runProcess: Run = (file, args, { env, timeoutMs }) =>
  new Promise((resolve, reject) => {
    const child = spawn(file, args, {
      env: env as NodeJS.ProcessEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: true,
    });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let forced: NodeJS.Timeout | undefined;
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => (stdout += chunk));
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => (stderr += chunk));

    const signal = (name: NodeJS.Signals) => {
      if (!child.pid) return;
      try {
        process.kill(-child.pid, name);
      } catch {
        // The group has already exited.
      }
    };
    const timer = setTimeout(() => {
      timedOut = true;
      signal('SIGTERM'); // lets Playwright close its browser, which runs in its own group
      forced = setTimeout(() => {
        signal('SIGKILL');
        child.stdout.destroy();
        child.stderr.destroy();
      }, KILL_GRACE_MS);
    }, timeoutMs);
    const stopTimers = () => {
      clearTimeout(timer);
      clearTimeout(forced);
    };

    child.on('error', (error) => {
      stopTimers();
      reject(error);
    });
    child.on('close', (code) => {
      stopTimers();
      if (timedOut) signal('SIGKILL');
      resolve({ code, stdout, stderr, timedOut });
    });
  });

// No proxy variables: behind a proxy the scripts stop pinning and checking resolved addresses.
const PASSED = ['HOME', 'USER', 'LOGNAME', 'PATH', 'LANG', 'TMPDIR', 'PLAYWRIGHT_BROWSERS_PATH'];

function scriptEnv(source: NonNullable<CollectOptions['env']>): Record<string, string> {
  const env: Record<string, string> = { LANG: 'en_US.UTF-8', PYTHONDONTWRITEBYTECODE: '1' };
  for (const name of PASSED) {
    const value = source[name];
    if (value) env[name] = value;
  }
  return env;
}

/** The last error a script printed, on one line. */
function detail(stderr: string): string {
  const at = stderr.lastIndexOf('Error:');
  const text = at >= 0 ? stderr.slice(at) : stderr.trim().split('\n').slice(-3).join(' ');
  return text.replace(/\s+/g, ' ').trim().slice(0, 300);
}

const exists = (file: string) =>
  access(file).then(
    () => true,
    () => false,
  );

/**
 * Captures everything the analysis needs into the audit folder: crawl.json, pages/home/*,
 * tracking.json, TRACKING.md and readiness.txt. Moves the job through crawl, capture and
 * tracking. On failure it marks the job failed and throws CollectError.
 */
export async function collect(job: Job, dir: string, options: CollectOptions = {}): Promise<void> {
  const {
    run = runProcess,
    env: source = process.env,
    // The ignore comment stops the bundler from tracing the whole project for this runtime path.
    scriptsDir = path.resolve(/*turbopackIgnore: true*/ process.cwd(), '..', 'skills', 'cro', 'scripts'),
  } = options;
  const env = scriptEnv(source);
  const key = source.PAGESPEED_API_KEY;
  const folder = path.resolve(/*turbopackIgnore: true*/ dir);
  const home = path.join(folder, 'pages', 'home');
  const trackingFile = path.join(folder, 'tracking.json');

  const step = (next: Step) => updateJob(job.id, { step: next });

  async function script(label: string, args: string[], extra: Record<string, string> = {}) {
    const result = await run(path.join(scriptsDir, 'cro-py'), args, {
      env: { ...env, ...extra },
      timeoutMs: TIMEOUT_MS,
    });
    if (result.timedOut) throw new CollectError(`${label} took longer than ${TIMEOUT_MS / 60_000} minutes.`);
    // capture.py reports a bot wall or an empty page with exit 3.
    if (args[0] === 'capture.py' && result.code === 3) {
      throw new CollectError('The site blocked the capture, so no report was made.');
    }
    if (result.code !== 0) {
      throw new CollectError(`${label} failed. ${detail(result.stderr) || `Exit code ${result.code}.`}`);
    }
    return result;
  }

  async function readiness(): Promise<string> {
    const { conversions, cvr } = job;
    if (conversions == null || cvr == null) {
      return [
        'Baseline: ASSUMED (no traffic numbers given)',
        'Verdict: NOT_TESTABLE',
        'test_readiness.py was not run: it needs both monthly conversions and the conversion rate.',
        'Smallest detectable lift: not computed.',
        '',
      ].join('\n');
    }
    const args = ['test_readiness.py', '--conversions', String(conversions), '--cvr', String(cvr)];
    const { stdout } = await script('The test readiness calculation', args);
    return `Baseline: CONFIRMED (numbers entered by the user)\n${stdout}`;
  }

  try {
    if (!/^https?:\/\//i.test(job.url)) throw new CollectError('Only http and https addresses can be audited.');
    await mkdir(folder, { recursive: true });
    await step('crawl');
    // First, so numbers the calculator rejects fail before the site is loaded.
    await writeFile(path.join(folder, 'readiness.txt'), await readiness());

    const crawl = await script('The site crawl', ['crawl_site.py', job.url, '--json']);
    let crawlGaps: string[];
    try {
      crawlGaps = (JSON.parse(crawl.stdout) as { gaps?: string[] }).gaps ?? [];
    } catch {
      throw new CollectError('The site crawl returned unreadable output.');
    }
    await writeFile(path.join(folder, 'crawl.json'), crawl.stdout);

    await step('capture');
    // capture.py is the only script here that calls PageSpeed.
    await script('The page capture', ['capture.py', job.url, home], key ? { PAGESPEED_API_KEY: key } : {});
    // capture.py exits 0 even when the browser and its HTTP fallback both fail to save the page.
    if (!(await exists(path.join(home, 'page.html')))) {
      throw new CollectError('Could not capture the page: no rendered copy was saved.');
    }
    // gaps.txt is what the report lists as not checked; capture.py has just written it.
    if (crawlGaps.length) await appendFile(path.join(home, 'gaps.txt'), crawlGaps.map((gap) => `${gap}\n`).join(''));

    await step('tracking');
    const tracking = await script('The tracking check', [
      'tracking_audit.py',
      job.url,
      '--out',
      trackingFile,
      '--md',
      path.join(folder, 'TRACKING.md'),
    ]);
    // A page that fails to load still exits 0, and an empty inventory then reads as "no analytics".
    if (/^warning: https?:/m.test(tracking.stderr)) {
      const { inventory } = JSON.parse(await readFile(trackingFile, 'utf8')) as { inventory?: unknown[] };
      if (!inventory?.length) {
        throw new CollectError('The page did not load for the tracking check. Try the audit again.');
      }
      await appendFile(
        path.join(home, 'gaps.txt'),
        'tracking page load was incomplete: the tracking inventory may be incomplete\n',
      );
    }
  } catch (cause) {
    const raw = cause instanceof Error ? cause.message : String(cause);
    // job.json sits in the folder Claude reads, so the key must not reach it.
    const message = key ? raw.replaceAll(key, '[hidden]') : raw;
    await updateJob(job.id, { step: 'failed', error: message });
    throw new CollectError(message);
  }
}
