import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { analyze, AnalysisError, VALIDATING, type AnalyzeOptions } from '../lib/claude';
import { readReport } from '../lib/report';
import type { Run } from '../lib/scripts';
import {
  failed, fakeCli, findingsJson, GOOD, limit, OUTPUTS, PLAN, success, validate, type FakeRun,
} from './fixtures/claude-harness';

const REPO = path.resolve(process.cwd(), '..');

let root: string;
let dir: string;
let home: string;
let progress: string[];

beforeEach(async () => {
  root = await realpath(await mkdtemp(path.join(tmpdir(), 'cro-claude-')));
  dir = path.join(root, 'audit');
  home = path.join(root, 'home');
  progress = [];
  await mkdir(path.join(dir, 'pages', 'home'), { recursive: true });
  await mkdir(home);
  const job = { id: 'x', url: 'https://example.com/a?b=$&', createdAt: new Date().toISOString(), step: 'analysis' };
  await writeFile(path.join(dir, 'job.json'), JSON.stringify(job));
  await writeFile(path.join(dir, 'crawl.json'), '{}');
  await writeFile(path.join(dir, 'readiness.txt'), 'Baseline: ASSUMED\nVerdict: NOT_TESTABLE\n');
  await writeFile(path.join(dir, 'tracking.json'), '{"has_analytics":false}');
  await writeFile(path.join(dir, 'pages', 'home', 'page.html'), '<h1>Hi</h1>');
});

afterEach(async () => {
  vi.useRealTimers();
  await rm(root, { recursive: true, force: true });
});

const serverEnv = () => ({
  HOME: home,
  USER: 'me',
  LOGNAME: 'me',
  PATH: process.env.PATH,
  LANG: 'en_GB.UTF-8',
  TMPDIR: tmpdir(),
  PAGESPEED_API_KEY: 'psi-secret-123',
  ANTHROPIC_API_KEY: 'sk-ant-secret',
  ANTHROPIC_BASE_URL: 'http://elsewhere.example',
  CLAUDE_CODE_ENTRYPOINT: 'cli',
  CLAUDECODE: '1',
  NODE_OPTIONS: '--no-warnings',
  HTTPS_PROXY: 'http://proxy.example:8080',
});

async function start(runs: FakeRun[] = [GOOD], options: AnalyzeOptions = {}) {
  const cli = await fakeCli(root, runs);
  const done = analyze(dir, (message) => progress.push(message), {
    command: cli.command,
    env: serverEnv(),
    validate,
    killGraceMs: 200,
    ...options,
  });
  done.catch(() => {});
  return { ...cli, done };
}

/** Runs an analysis that must fail and returns its message and the calls made. */
async function failure(runs: FakeRun[], options: AnalyzeOptions = {}) {
  const { done, calls } = await start(runs, options);
  const error = await done.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(AnalysisError);
  return { message: (error as Error).message, calls: await calls() };
}

const pluginDir = (args: string[]) => args[args.indexOf('--plugin-dir') + 1];

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

describe('the Claude command', () => {
  it('child env holds only allowlisted keys', async () => {
    const { done, calls } = await start();
    await done;
    const [{ env }] = await calls();
    // macOS adds this one to every new process.
    delete env.__CF_USER_TEXT_ENCODING;
    expect(env).toEqual({
      HOME: home,
      USER: 'me',
      LOGNAME: 'me',
      PATH: process.env.PATH,
      LANG: 'en_GB.UTF-8',
      TMPDIR: tmpdir(),
      CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1',
      CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: '1',
    });
  });

  it('passes the API key to Claude only when the server asks for it', async () => {
    const { done, calls } = await start([GOOD], { env: { ...serverEnv(), CLAUDE_AUTH: 'api-key' } });
    await done;
    const [{ env }] = await calls();
    expect(env.ANTHROPIC_API_KEY).toBe('sk-ant-secret');
    expect(env.ANTHROPIC_BASE_URL).toBeUndefined();
    expect(env.CLAUDE_AUTH).toBeUndefined();
  });

  it('never gives the key to the report checker', async () => {
    const seen: Record<string, string>[] = [];
    const validate: Run = async (_file, _args, { env }) => {
      seen.push(env);
      return { code: 0, stdout: 'PASS', stderr: '', timedOut: false };
    };
    const { done } = await start([GOOD], { env: { ...serverEnv(), CLAUDE_AUTH: 'api-key' }, validate });
    await done;
    expect(seen).toHaveLength(1);
    expect(seen[0].ANTHROPIC_API_KEY).toBeUndefined();
  });

  it('stops before running when the server asks for a key that is not set', async () => {
    const env = { ...serverEnv(), CLAUDE_AUTH: 'api-key', ANTHROPIC_API_KEY: '' };
    const { message, calls } = await failure([GOOD], { env });
    expect(message).toMatch(/ANTHROPIC_API_KEY is not set/);
    expect(calls).toHaveLength(0);
  });

  it('uses the proven flags, in the audit folder', async () => {
    const { done, calls } = await start();
    await done;
    const [{ args, cwd }] = await calls();
    expect(cwd).toBe(dir);
    expect(args).toEqual([
      '-p',
      '--model', 'sonnet',
      '--plugin-dir', pluginDir(args),
      '--tools', 'Read,Write,Edit,Glob,Grep,Agent',
      '--restricted',
      '--strict-mcp-config',
      '--setting-sources', '',
      '--permission-mode', 'acceptEdits',
      '--permission-prompts', 'none',
      '--no-session-persistence',
      '--output-format', 'stream-json',
      '--verbose',
    ]);
  });

  it('sends the prompt on stdin with the address and date filled in', async () => {
    const { done, calls } = await start();
    await done;
    const [{ stdin }] = await calls();
    expect(stdin).toContain('URL audited: https://example.com/a?b=$&');
    expect(stdin).toMatch(/Date: \d{4}-\d{2}-\d{2}/);
    expect(stdin).not.toMatch(/\{\{|valentinyeo/);
    expect(stdin).toContain('Steps 4 to 7 of `refs/cro-audit.md` at `quick` depth');
    expect(stdin).toContain('never ask');
    expect(stdin).toContain('Unbranded report');
    expect(stdin).toContain('## findings.json shape (exact)');
  });

  it('stages plugin and refs', async () => {
    const { done, calls } = await start();
    await done;
    const [call] = await calls();
    const plugin = pluginDir(call.args);
    const agents = await readdir(path.join(REPO, 'agents'));
    expect(call.plugin).toEqual(
      ['.claude-plugin', '.claude-plugin/plugin.json', 'agents', ...agents.map((a) => `agents/${a}`)].sort(),
    );
    expect(JSON.parse(call.pluginJson).name).toBe('cro');
    expect(call.refs).toEqual([
      'business-types.md', 'conversion-benchmarks.md', 'cro-audit.md', 'psychology-principles.md',
      'quality-gates.md', 'scoring.md', 'test-readiness.md', 'ux-heuristics.md',
    ]);
    expect(await readFile(path.join(dir, 'refs', 'cro-audit.md'), 'utf8')).toBe(
      await readFile(path.join(REPO, 'skills', 'cro-audit', 'SKILL.md'), 'utf8'),
    );
    // Neither folder may contain the other, or Claude Code refuses the writes.
    expect(path.relative(plugin, dir).startsWith('..')).toBe(true);
    expect(path.relative(dir, plugin).startsWith('..')).toBe(true);
    expect(path.relative(REPO, plugin).startsWith('..')).toBe(true);
    expect(existsSync(plugin)).toBe(false);
  });

  it('removes the staged plugin after a failure', async () => {
    const { calls } = await failure([{ events: [failed('boom')], exit: 1 }]);
    expect(existsSync(pluginDir(calls[0].args))).toBe(false);
  });

  it('finds claude on the PATH it gives the child', async () => {
    await fakeCli(root, [GOOD]);
    const bin = path.join(root, 'bin');
    await mkdir(bin);
    await symlink(path.join(root, 'fake-claude.mjs'), path.join(bin, 'claude'));
    await symlink(process.execPath, path.join(bin, 'node'));
    const python: Run = async () => ({ code: 0, stdout: 'PASS', stderr: '', timedOut: false });
    await analyze(dir, () => {}, { env: { ...serverEnv(), PATH: bin }, validate: python });
    expect(existsSync(path.join(root, 'calls.jsonl'))).toBe(true);
  });

  it('says when Claude Code is not installed', async () => {
    const { message } = await failure([GOOD], { command: path.join(root, 'no-such-claude') });
    expect(message).toMatch(/Claude Code was not found/);
  });
});

describe('the result', () => {
  it('succeeds and leaves a report the reader accepts', async () => {
    const { done, calls } = await start();
    await done;
    expect(await calls()).toHaveLength(1);
    expect(progress).toEqual([expect.any(String), VALIDATING]);
    expect((await readReport(dir)).score).toBe(62);
  });

  it('uses the last result event', async () => {
    const events = [success(), 'not json', '[1]', 'null', failed('The second answer failed.')];
    const { message } = await failure([{ files: OUTPUTS, events }]);
    expect(message).toContain('The second answer failed.');
  });

  it('accepts a run whose last result succeeded after an earlier error', async () => {
    const { done } = await start([{ files: OUTPUTS, events: [failed('first'), success()] }]);
    await expect(done).resolves.toBeUndefined();
  });

  it('reads a result that follows a very long line', async () => {
    const long = JSON.stringify({ type: 'user', text: 'x'.repeat(3_000_000) });
    const { done } = await start([{ files: OUTPUTS, events: [long, success()] }]);
    await expect(done).resolves.toBeUndefined();
  });

  it('reports plan limit from rate_limit_event', async () => {
    const events = [limit('rejected'), failed("You've hit your session limit")];
    const { message, calls } = await failure([{ events, exit: 1 }]);
    expect(message).toMatch(/plan limit was reached \(five-hour window\)/);
    expect(message).toMatch(/resets .*2026/);
    expect(message).toContain("Claude said: You've hit your session limit");
    expect(calls).toHaveLength(1);
  });

  it('reports the plan limit when the CLI stops without a result', async () => {
    const { message } = await failure([{ events: [limit('rejected', 'seven_day')], exit: 1 }]);
    expect(message).toMatch(/plan limit was reached \(weekly window\)/);
  });

  it.each(['allowed', 'allowed_warning'])('does not blame the plan limit when it was %s', async (status) => {
    const { message } = await failure([{ events: [limit(status), failed('API Error: 500')], exit: 1 }]);
    expect(message).not.toMatch(/plan limit/);
    expect(message).toContain('API Error: 500');
  });

  it('accepts a successful run even after a rejected limit event', async () => {
    const { done } = await start([{ files: OUTPUTS, events: [limit('rejected'), success()] }]);
    await expect(done).resolves.toBeUndefined();
  });

  it('surfaces CLI error text', async () => {
    const { message, calls } = await failure([{ events: [failed('Not logged in · Please run /login')], exit: 1 }]);
    expect(message).toBe('Claude reported an error: Not logged in · Please run /login');
    expect(calls).toHaveLength(1);
  });

  it('surfaces the errors list of a failed run', async () => {
    const event = { type: 'result', subtype: 'error_during_execution', is_error: true, errors: ['socket closed'] };
    expect((await failure([{ files: OUTPUTS, events: [event], exit: 1 }])).message).toContain('socket closed');
  });

  it('surfaces stderr when there is no result', async () => {
    const run = { stderr: "error: unknown option '--restricted'\n", exit: 1 };
    const { message } = await failure([run]);
    expect(message).toContain('exit code 1');
    expect(message).toContain("unknown option '--restricted'");
  });

  it('fails on a non-zero exit even after a successful result', async () => {
    const { message } = await failure([{ ...GOOD, exit: 2 }]);
    expect(message).toContain('exit code 2');
  });

  it('fails when the CLI ends without a result', async () => {
    expect((await failure([{ files: OUTPUTS }])).message).toMatch(/without a result/);
  });

  it('keeps addresses, keys and the home folder out of the message', async () => {
    const text = `\u001b[31mAccount owner@example.org\u001b[0m\nkey sk-ant-oat01-abcdef123456 in ${home}/.claude ${'y'.repeat(900)}`;
    const { message } = await failure([{ events: [failed(text)], exit: 1 }]);
    expect(message).not.toMatch(/owner@example|abcdef123456|\u001b|\n/);
    expect(message).not.toContain(home);
    expect(message).toContain('Account [email] key [hidden] in ~/.claude');
    expect(message.length).toBeLessThan(500);
  });

  it('fails when findings.json missing', async () => {
    const { 'findings.json': _, ...files } = OUTPUTS;
    const { message, calls } = await failure([{ files, events: [success('I could not finish.')] }]);
    expect(message).toContain('without writing findings.json');
    expect(message).toContain('I could not finish.');
    expect(calls).toHaveLength(1);
  });

  it('does not accept output left from an earlier run', async () => {
    for (const [name, content] of Object.entries(OUTPUTS)) await writeFile(path.join(dir, name), content);
    const { message } = await failure([{ events: [success()] }]);
    expect(message).toContain('without writing findings.json');
  });
});

describe('validation', () => {
  const noPlan = { ...OUTPUTS, 'ACTION-PLAN.md': '# Plan\n' };

  it('repairs once when validation fails', async () => {
    const repair = { files: { 'ACTION-PLAN.md': PLAN }, events: [success()] };
    const { done, calls } = await start([{ files: noPlan, events: [success()] }, repair]);
    await done;
    const [first, second] = await calls();
    expect(await calls()).toHaveLength(2);
    expect(second.args).toEqual(expect.arrayContaining(['--restricted', '--strict-mcp-config']));
    expect(second.env.CLAUDE_CODE_DISABLE_BACKGROUND_TASKS).toBe('1');
    expect(second.cwd).toBe(first.cwd);
    expect(second.stdin).toContain("ACTION-PLAN.md: no items like '### [C-1] Title'");
    expect(second.stdin).toContain('NOT_TESTABLE site needs');
    expect(second.stdin).toContain('## findings.json shape (exact)');
    expect(second.stdin).not.toContain('## Method');
    expect(second.refs).toContain('cro-audit.md');
    expect(progress).toEqual([expect.any(String), VALIDATING, expect.any(String)]);
  });

  it('gives up after one repair', async () => {
    const { message, calls } = await failure([{ files: noPlan, events: [success()] }]);
    expect(calls).toHaveLength(2);
    expect(message).toContain('still failed its checks');
    expect(message).toContain('ACTION-PLAN.md');
  });

  it.each([
    ['is not JSON', '{'],
    ['has a finding without a fix', findingsJson({ findings: [{ id: 'F-01', title: 'x' }] })],
    ['has no findings list', findingsJson({ findings: undefined })],
  ])('never accepts a findings.json that %s', async (_name, bad) => {
    const files = { ...OUTPUTS, 'findings.json': bad };
    const { message, calls } = await failure([{ files, events: [success()] }]);
    expect(calls).toHaveLength(2);
    expect(calls[1].stdin).toContain('findings.json');
    expect(message).toContain('findings.json');
  });

  it('repairs a findings.json the reader rejects', async () => {
    const bad = { ...OUTPUTS, 'findings.json': findingsJson({ findings: 'none' }) };
    const repair = { files: { 'findings.json': findingsJson() }, events: [success()] };
    const { done, calls } = await start([{ files: bad, events: [success()] }, repair]);
    await done;
    expect((await calls())[1].stdin).toContain('"findings" must be a list');
  });

  it('reports a repair session that fails', async () => {
    const runs = [{ files: noPlan, events: [success()] }, { events: [failed('Overloaded')], exit: 1 }];
    expect((await failure(runs)).message).toContain('Overloaded');
  });

  it('runs validate_report.py through cro-py without the PageSpeed key', async () => {
    const spy = vi.fn<Run>(async () => ({ code: 0, stdout: 'PASS', stderr: '', timedOut: false }));
    const { done } = await start([GOOD], { validate: spy });
    await done;
    expect(spy).toHaveBeenCalledOnce();
    const [file, args, { env }] = spy.mock.calls[0];
    expect(file).toBe(path.join(REPO, 'skills', 'cro', 'scripts', 'cro-py'));
    expect(args).toEqual(['validate_report.py', dir]);
    expect(env).toEqual({
      HOME: home, USER: 'me', LOGNAME: 'me', PATH: process.env.PATH, LANG: 'en_GB.UTF-8',
      TMPDIR: tmpdir(), PYTHONDONTWRITEBYTECODE: '1',
    });
  });

  it.each([
    ['crashes', { code: 1, stdout: '', stderr: 'Traceback\nValueError: boom', timedOut: false }],
    ['times out', { code: null, stdout: '', stderr: '', timedOut: true }],
  ])('fails without a repair when the validator %s', async (_name, result) => {
    const { message, calls } = await failure([GOOD], { validate: async () => result });
    expect(message).toContain('report check could not run');
    expect(calls).toHaveLength(1);
  });

  it('fails when the validator cannot be started', async () => {
    const broken: Run = async () => {
      throw new Error('spawn cro-py EACCES');
    };
    expect((await failure([GOOD], { validate: broken })).message).toContain('report check could not run');
  });
});

describe('captured files', () => {
  it('are put back when a session changes them', async () => {
    const files = {
      ...OUTPUTS,
      'tracking.json': '{"has_analytics":true}',
      'readiness.txt': 'Verdict: READY',
      'pages/home/page.html': 'owner@example.org',
      'pages/other/raw.html': 'owner@example.org',
      'refs/scoring.md': 'changed',
    };
    const { done } = await start([{ files, events: [success()] }]);
    await done;
    const read = (name: string) => readFile(path.join(dir, name), 'utf8');
    expect(await read('tracking.json')).toBe('{"has_analytics":false}');
    expect(await read('readiness.txt')).toContain('NOT_TESTABLE');
    expect(await read('pages/home/page.html')).toBe('<h1>Hi</h1>');
    expect(existsSync(path.join(dir, 'pages/other/raw.html'))).toBe(false);
    expect(await read('refs/scoring.md')).toContain('CRO Health Score');
    expect(await read('findings.json')).toBe(findingsJson());
  });
});

describe('the time limit', () => {
  const MINUTE = 60_000;

  it('stops after 30 minutes', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    const { done, calls } = await start([{ hang: true }]);
    let settled = false;
    done.then(
      () => (settled = true),
      () => (settled = true),
    );
    while (!existsSync(path.join(root, 'ready'))) await new Promise((r) => setImmediate(r));
    await vi.advanceTimersByTimeAsync(29 * MINUTE);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(MINUTE);
    await expect(done).rejects.toThrow('longer than 30 minutes');
    expect(await calls()).toHaveLength(1);
  });

  it('stops the whole process group', async () => {
    const { message } = await failure([{ hang: true, grandchild: true }], { timeoutMs: 1500 });
    expect(message).toMatch(/stopped/);
    const pid = Number(await readFile(path.join(root, 'grandchild.pid'), 'utf8'));
    expect(pid).toBeGreaterThan(0);
    await expect.poll(() => alive(pid), { timeout: 3000 }).toBe(false);
  }, 15_000);

  it('does not wait for a helper left running after Claude exits', async () => {
    const { done } = await start([{ ...GOOD, grandchild: true }], { timeoutMs: 60_000 });
    await done;
    const pid = Number(await readFile(path.join(root, 'grandchild.pid'), 'utf8'));
    await expect.poll(() => alive(pid), { timeout: 3000 }).toBe(false);
  }, 15_000);

  it('covers the repair session too', async () => {
    const first = { files: { ...OUTPUTS, 'ACTION-PLAN.md': 'x' }, events: [success()] };
    const { message } = await failure([first, { hang: true }], { timeoutMs: 2000 });
    expect(message).toMatch(/stopped/);
  }, 15_000);
});
