import { spawn } from 'node:child_process';
import { access, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

/** A message that is safe to show, with the status the route answers with. */
export class PdfError extends Error {
  override name = 'PdfError';
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export type RenderOptions = {
  /** The Python that has Playwright: by default the CRO skill's own environment. */
  python?: string;
  script?: string;
  timeoutMs?: number;
  /** The server's environment; the renderer receives only an allowlist of it. */
  env?: Readonly<Record<string, string | undefined>>;
};

const TIMEOUT_MS = 60_000;
const KILL_GRACE_MS = 2_000;
const MAX_PDF = 60 * 1024 * 1024;
// Enough to find Python's libraries and the browser. No keys, no proxy, no sign-in secrets.
const PASSED = ['HOME', 'PATH', 'PLAYWRIGHT_BROWSERS_PATH', 'SYSTEMROOT', 'LOCALAPPDATA', 'USERPROFILE'];
const NOT_SET_UP =
  'The PDF could not be made: Python and its browser are not set up. Run ../skills/cro/scripts/cro-py doctor.py in the dashboard folder.';

const venvPython = () =>
  path.resolve(
    /*turbopackIgnore: true*/ process.cwd(),
    '..',
    'skills',
    'cro',
    '.venv',
    process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python',
  );

function childEnv(source: NonNullable<RenderOptions['env']>, tmp: string): Record<string, string> {
  const env: Record<string, string> = { LANG: 'en_US.UTF-8', TMPDIR: tmp, TEMP: tmp, TMP: tmp };
  for (const name of PASSED) {
    const value = source[name];
    if (value) env[name] = value;
  }
  return env;
}

/**
 * Turns an HTML document into a PDF with scripts/render_pdf.py. The document goes in on standard
 * input and the PDF comes back on standard output. Whatever the browser writes lands in a private
 * temporary folder, which is removed before this returns.
 */
export async function renderPdf(document: string, options: RenderOptions = {}): Promise<Buffer<ArrayBuffer>> {
  const {
    python = venvPython(),
    script = path.join(/*turbopackIgnore: true*/ process.cwd(), 'scripts', 'render_pdf.py'),
    timeoutMs = TIMEOUT_MS,
    env = process.env,
  } = options;
  await access(/*turbopackIgnore: true*/ python).catch(() => {
    throw new PdfError(NOT_SET_UP, 503);
  });
  const tmp = await mkdtemp(path.join(/*turbopackIgnore: true*/ tmpdir(), 'cro-pdf-'));
  try {
    return await new Promise<Buffer<ArrayBuffer>>((resolve, reject) => {
      // -I ignores Python settings from the environment and the user; -B writes no cache files.
      const child = spawn(/*turbopackIgnore: true*/ python, ['-I', '-B', script], {
        cwd: tmp,
        env: childEnv(env, tmp) as NodeJS.ProcessEnv,
        stdio: ['pipe', 'pipe', 'pipe'],
        detached: process.platform !== 'win32',
      });
      const out: Buffer[] = [];
      let size = 0;
      let errors = '';
      let stopped: PdfError | null = null;
      let forced: NodeJS.Timeout | undefined;

      const signal = (name: NodeJS.Signals) => {
        try {
          if (process.platform === 'win32' || !child.pid) child.kill(name);
          else process.kill(-child.pid, name);
        } catch {
          // The process has already exited.
        }
      };
      const stop = (why: PdfError) => {
        if (stopped) return;
        stopped = why;
        signal('SIGTERM'); // lets Playwright close its browser
        forced = setTimeout(() => {
          signal('SIGKILL');
          child.stdout.destroy();
          child.stderr.destroy();
        }, KILL_GRACE_MS);
      };
      const timer = setTimeout(() => stop(new PdfError('The PDF took too long to make. Try again.', 504)), timeoutMs);

      child.stdout.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > MAX_PDF) stop(new PdfError('The PDF came out too large to send.', 500));
        else out.push(chunk);
      });
      child.stderr.setEncoding('utf8').on('data', (chunk: string) => (errors = (errors + chunk).slice(-4000)));
      // The renderer may exit before it has read everything; its exit code tells that story.
      child.stdin.on('error', () => {});
      child.stdin.end(document);

      child.on('error', (error) => {
        clearTimeout(timer);
        clearTimeout(forced);
        console.error(error);
        reject(new PdfError(NOT_SET_UP, 503));
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        clearTimeout(forced);
        if (stopped) {
          signal('SIGKILL');
          reject(stopped);
          return;
        }
        const pdf = Buffer.concat(out);
        if (code === 0 && pdf.subarray(0, 5).toString('latin1') === '%PDF-') {
          resolve(pdf);
          return;
        }
        console.error(`render_pdf.py exited with ${code}: ${errors}`);
        const missing = /No module named|Executable doesn't exist|playwright install/.test(errors);
        reject(missing ? new PdfError(NOT_SET_UP, 503) : new PdfError('The PDF could not be made. Check the server terminal.', 500));
      });
    });
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}
