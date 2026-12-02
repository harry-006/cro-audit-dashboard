import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { esc, sendEmail } from '../lib/email';
import { createJob, getJob, recoverStale, updateJob } from '../lib/jobs';
import { enqueue, queuePosition, runningCount } from '../lib/queue';
import { runJob } from '../lib/start';

vi.mock('../lib/start', () => ({ runJob: vi.fn(), startAudit: vi.fn() }));
vi.mock('../lib/pdf', () => ({ makePdf: vi.fn(async () => Buffer.from('%PDF')) }));
vi.mock('../lib/pdf/content', () => ({ pdfFilename: () => 'report.pdf' }));

const LEAD = { name: 'Asha <b>Rao</b>', email: 'asha@agency.example' };
let dir: string;
const fetchMock = vi.fn();
const sent = () => fetchMock.mock.calls.map((c) => JSON.parse(c[1].body));

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'cro-queue-'));
  process.env.CRO_DATA_DIR = dir;
  process.env.AUDIT_MODE = 'live';
  process.env.RESEND_API_KEY = 're_test';
  process.env.APP_URL = 'https://app.example.com/';
  delete process.env.AUDIT_CONCURRENCY;
  delete process.env.EMAIL_IN_SAMPLE;
  fetchMock.mockReset();
  fetchMock.mockResolvedValue({ ok: true, status: 200 });
  vi.stubGlobal('fetch', fetchMock);
  vi.mocked(runJob).mockReset();
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  for (const k of ['CRO_DATA_DIR', 'AUDIT_MODE', 'RESEND_API_KEY', 'APP_URL', 'AUDIT_CONCURRENCY']) delete process.env[k];
  await rm(dir, { recursive: true, force: true });
});

const settle = () => new Promise((r) => setTimeout(r, 30));

describe('queue', () => {
  it('runs one at a time, oldest first', async () => {
    const order: string[] = [];
    const gates: Array<() => void> = [];
    vi.mocked(runJob).mockImplementation(async (id) => {
      order.push(id);
      await new Promise<void>((r) => gates.push(r));
      await updateJob(id, { step: 'done' });
    });
    const a = await createJob('https://a.example.com/');
    await new Promise((r) => setTimeout(r, 5));
    const b = await createJob('https://b.example.com/');
    await new Promise((r) => setTimeout(r, 5));
    const c = await createJob('https://c.example.com/');
    await enqueue();
    expect(order).toEqual([a.id]);
    expect(runningCount()).toBe(1);
    expect(await queuePosition(b.id)).toBe(1);
    expect(await queuePosition(c.id)).toBe(2);
    gates.shift()!();
    await settle();
    expect(order).toEqual([a.id, b.id]);
    gates.shift()!();
    await settle();
    gates.shift()!();
    await settle();
    expect(order).toEqual([a.id, b.id, c.id]);
    expect(runningCount()).toBe(0);
  });

  it('honours AUDIT_CONCURRENCY', async () => {
    process.env.AUDIT_CONCURRENCY = '2';
    const gates: Array<() => void> = [];
    vi.mocked(runJob).mockImplementation(async (id) => {
      await new Promise<void>((r) => gates.push(r));
      await updateJob(id, { step: 'done' });
    });
    for (const h of ['a', 'b', 'c']) await createJob(`https://${h}.example.com/`);
    await enqueue();
    expect(runJob).toHaveBeenCalledTimes(2);
    while (gates.length || runningCount()) {
      gates.shift()?.();
      await settle();
    }
    expect(runJob).toHaveBeenCalledTimes(3);
  });

  it('recovery requeues waiting jobs and fails mid-run ones', async () => {
    const waiting = await createJob('https://a.example.com/');
    const mid = await createJob('https://b.example.com/');
    await updateJob(mid.id, { step: 'capture' });
    expect(await recoverStale()).toEqual([mid.id]);
    expect((await getJob(waiting.id))?.step).toBe('queued');
    expect((await getJob(mid.id))?.step).toBe('failed');
    vi.mocked(runJob).mockResolvedValue();
    await enqueue();
    expect(runJob).toHaveBeenCalledExactlyOnceWith(waiting.id);
  });

  it('emails done once and a crashing runner does not stop the queue', async () => {
    vi.mocked(runJob)
      .mockImplementationOnce(async () => {
        throw new Error('boom');
      })
      .mockImplementationOnce(async (id) => {
        await updateJob(id, { step: 'done' });
      });
    await createJob('https://a.example.com/', { lead: LEAD });
    await new Promise((r) => setTimeout(r, 5));
    const b = await createJob('https://b.example.com/', { lead: LEAD });
    await enqueue();
    await settle();
    expect(runJob).toHaveBeenCalledTimes(2);
    expect(sent().filter((m) => m.subject.includes('ready'))).toHaveLength(1);
    expect((await getJob(b.id))?.emailed).toEqual({ done: true });
  });
});

describe('email', () => {
  it('sends each kind at most once', async () => {
    const job = await createJob('https://a.example.com/', { lead: LEAD });
    await Promise.all([sendEmail(job.id, 'received'), sendEmail(job.id, 'received')]);
    await sendEmail(job.id, 'received');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.resend.com/emails');
    expect(init.headers.authorization).toBe('Bearer re_test');
    expect(sent()[0].to).toEqual([LEAD.email]);
    expect(sent()[0].text).toContain('10 minutes');
  });

  it('skips quietly without a key', async () => {
    delete process.env.RESEND_API_KEY;
    const job = await createJob('https://a.example.com/', { lead: LEAD });
    await expect(sendEmail(job.id, 'received')).resolves.toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(console.log).toHaveBeenCalledWith(expect.stringContaining('email skipped'));
    expect((await getJob(job.id))?.emailed).toBeUndefined();
  });

  it('never throws when the provider fails', async () => {
    fetchMock.mockRejectedValue(new Error('network down'));
    const job = await createJob('https://a.example.com/', { lead: LEAD });
    await expect(sendEmail(job.id, 'done')).resolves.toBeUndefined();
    fetchMock.mockResolvedValue({ ok: false, status: 500 });
    await expect(sendEmail(job.id, 'failed')).resolves.toBeUndefined();
  });

  it('done email links to the report and attaches the PDF; link only if the PDF fails', async () => {
    const job = await createJob('https://a.example.com/', { lead: LEAD });
    await sendEmail(job.id, 'done');
    expect(sent()[0].html).toContain('https://app.example.com/audits/' + job.id);
    expect(sent()[0].attachments[0]).toMatchObject({ filename: 'report.pdf', content: Buffer.from('%PDF').toString('base64') });
    const { makePdf } = await import('../lib/pdf');
    vi.mocked(makePdf).mockRejectedValueOnce(new Error('no chromium'));
    const other = await createJob('https://b.example.com/', { lead: LEAD });
    await sendEmail(other.id, 'done');
    expect(sent()[1].attachments).toBeUndefined();
    expect(sent()[1].html).toContain(other.id);
  });

  it('failure email carries no internal error text', async () => {
    const job = await createJob('https://a.example.com/', { lead: LEAD });
    await updateJob(job.id, { step: 'failed', error: 'secret stack /srv/app' });
    await sendEmail(job.id, 'failed');
    expect(JSON.stringify(sent()[0])).not.toContain('secret');
    expect(sent()[0].subject).toContain('could not finish');
  });

  it('escapes user text in HTML', async () => {
    expect(esc(`<script>"&'`)).toBe('&lt;script&gt;&quot;&amp;&#39;');
    const job = await createJob('https://a.example.com/', { lead: LEAD });
    await sendEmail(job.id, 'received');
    expect(sent()[0].html).toContain('Asha &lt;b&gt;Rao&lt;/b&gt;');
    expect(sent()[0].html).not.toContain('<b>Rao');
  });

  it('does not email sample audits unless EMAIL_IN_SAMPLE=1', async () => {
    delete process.env.AUDIT_MODE;
    const job = await createJob('https://a.example.com/', { lead: LEAD });
    await sendEmail(job.id, 'received');
    expect(fetchMock).not.toHaveBeenCalled();
    process.env.EMAIL_IN_SAMPLE = '1';
    await sendEmail(job.id, 'received');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
