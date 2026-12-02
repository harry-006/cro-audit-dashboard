import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as getFile } from '../app/api/audits/[id]/files/[...path]/route';
import { GET as getOne } from '../app/api/audits/[id]/route';
import { GET as list, POST } from '../app/api/audits/route';
import { getJob, jobDir, updateJob } from '../lib/jobs';
import { findEmails, readReport } from '../lib/report';
import { runJob as startAudit } from '../lib/start';
import { signIn, signOut } from './fixtures/auth-env';

vi.mock('../lib/report', () => ({ readReport: vi.fn(), findEmails: vi.fn() }));
vi.mock('../lib/start', () => ({ startAudit: vi.fn(), runJob: vi.fn(async () => {}) }));

const HOST = '127.0.0.1:3000';
const SITE = 'http://93.184.216.34/';
const LEAD = { name: 'Asha Rao', email: 'asha@agency.example' };
let dir: string;
let cookie: string;

beforeEach(async () => {
  cookie = signIn();
  dir = await mkdtemp(path.join(tmpdir(), 'cro-api-'));
  process.env.CRO_DATA_DIR = path.join(dir, 'audits');
  vi.mocked(readReport).mockReset();
  vi.mocked(startAudit).mockReset();
  vi.mocked(startAudit).mockResolvedValue();
});

afterEach(async () => {
  signOut();
  delete process.env.CRO_DATA_DIR;
  await rm(dir, { recursive: true, force: true });
});

const get = (headers: Record<string, string> = {}) =>
  new Request(`http://${HOST}/api/audits`, { headers: { host: HOST, cookie, ...headers } });

const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request(`http://${HOST}/api/audits`, {
    method: 'POST',
    headers: { host: HOST, cookie, origin: `http://${HOST}`, 'content-type': 'application/json', ...headers },
    // Every object body carries valid contact details unless the case sets its own.
    body: typeof body === 'string' ? body : JSON.stringify(body && { ...LEAD, ...body }),
  });

const one = (id: string) => ({ params: Promise.resolve({ id }) });
const file = (id: string, name: string) => ({ params: Promise.resolve({ id, path: name.split('/') }) });

async function create(): Promise<string> {
  const res = await POST(post({ url: SITE }));
  return (await res.json()).id;
}

describe('POST /api/audits', () => {
  it('returns 201 with the id and starts the audit once', async () => {
    const res = await POST(post({ url: SITE, conversions: 40, cvr: 2.5 }));
    expect(res.status).toBe(201);
    const { id } = await res.json();
    expect(await getJob(id)).toMatchObject({ url: SITE, conversions: 40, cvr: 2.5, lead: LEAD });
    expect(startAudit).toHaveBeenCalledExactlyOnceWith(id);
  });

  it.each([
    ['not json', '{'],
    ['null', 'null'],
    ['missing url', {}],
    ['numeric url', { url: 5 }],
    ['missing name', { url: SITE, name: '' }],
    ['bad email', { url: SITE, email: 'nobody' }],
    ['private url', { url: 'http://192.168.1.1' }],
    ['only conversions', { url: SITE, conversions: 40 }],
    ['only cvr', { url: SITE, cvr: 2 }],
    ['negative conversions', { url: SITE, conversions: -1, cvr: 2 }],
    ['zero cvr', { url: SITE, conversions: 1, cvr: 0 }],
    ['zero conversions', { url: SITE, conversions: 0, cvr: 2 }],
    ['cvr of 100', { url: SITE, conversions: 1, cvr: 100 }],
    ['cvr over 100', { url: SITE, conversions: 1, cvr: 101 }],
    ['text number', { url: SITE, conversions: '4', cvr: 2 }],
  ])('returns 400 for %s', async (_name, body) => {
    const res = await POST(post(body));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toEqual(expect.any(String));
    expect(startAudit).not.toHaveBeenCalled();
  });

  it('queues a second audit instead of refusing it', async () => {
    await create();
    const res = await POST(post({ url: SITE }));
    expect(res.status).toBe(201);
  });

  it.each([
    ['foreign Origin', { origin: 'https://evil.example.com' }],
    ['null Origin', { origin: 'null' }],
    ['other local port', { origin: 'http://127.0.0.1:9999' }],
    ['rebound Host', { host: 'evil.example.com', origin: 'http://evil.example.com' }],
  ])('rejects %s', async (_name, headers) => {
    expect((await POST(post({ url: SITE }, headers))).status).toBe(403);
    expect(startAudit).not.toHaveBeenCalled();
  });

  it('requires a JSON content type', async () => {
    expect((await POST(post({ url: SITE }, { 'content-type': 'text/plain' }))).status).toBe(415);
  });

  it('allows localhost as the host name', async () => {
    const headers = { host: 'localhost:3000', origin: 'http://localhost:3000' };
    expect((await POST(post({ url: SITE }, headers))).status).toBe(201);
  });
});

describe('GET /api/audits', () => {
  it('lists jobs', async () => {
    const id = await create();
    const res = await list(get());
    expect(res.status).toBe(200);
    expect((await res.json()).map((j: { id: string }) => j.id)).toEqual([id]);
  });

  it('rejects a rebound Host', async () => {
    expect((await list(get({ host: 'evil.example.com' }))).status).toBe(403);
  });
});

describe('GET /api/audits/:id', () => {
  it.each(['20260101000000-0123abcd', '..'])('returns 404 for %s', async (id) => {
    expect((await getOne(get(), one(id))).status).toBe(404);
  });

  it('returns only the job while it runs', async () => {
    const id = await create();
    const body = await (await getOne(get(), one(id))).json();
    expect(body.job.id).toBe(id);
    expect(body.report).toBeUndefined();
    expect(readReport).not.toHaveBeenCalled();
  });

  it('adds the report once done', async () => {
    const id = await create();
    await updateJob(id, { step: 'done' });
    vi.mocked(readReport).mockResolvedValue({ score: 73 } as never);
    const body = await (await getOne(get(), one(id))).json();
    expect(body.report).toEqual({ score: 73 });
    expect(readReport).toHaveBeenCalledWith(jobDir(id));
  });

  it('reports an unreadable report without failing', async () => {
    const id = await create();
    await updateJob(id, { step: 'done' });
    vi.mocked(readReport).mockRejectedValue(new Error('findings.json is not valid JSON'));
    const emails = [{ address: 'someone@example.com', files: ['FULL-AUDIT.md'], onSite: false }];
    vi.mocked(findEmails).mockResolvedValue(emails);
    const res = await getOne(get(), one(id));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ reportError: 'findings.json is not valid JSON', emails });
  });
});

describe('GET /api/audits/:id/files', () => {
  async function seeded() {
    const id = await create();
    await mkdir(path.join(jobDir(id), 'pages/home'), { recursive: true });
    await writeFile(path.join(jobDir(id), 'FULL-AUDIT.md'), '# Audit');
    await writeFile(path.join(jobDir(id), 'pages/home/desktop.png'), 'png');
    await writeFile(path.join(jobDir(id), 'pages/home/page.html'), '<script>1</script>');
    return id;
  }

  it('serves a report as a download', async () => {
    const id = await seeded();
    const res = await getFile(get(), file(id, 'FULL-AUDIT.md'));
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('# Audit');
    expect(res.headers.get('content-type')).toBe('text/markdown; charset=utf-8');
    expect(res.headers.get('content-disposition')).toBe('attachment; filename="FULL-AUDIT.md"');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('serves a screenshot inline', async () => {
    const id = await seeded();
    const res = await getFile(get(), file(id, 'pages/home/desktop.png'));
    expect(res.headers.get('content-type')).toBe('image/png');
    expect(res.headers.get('content-disposition')).toBeNull();
  });

  it.each([
    'job.json', 'pages/home/page.html', '../job.json', 'pages/../job.json', 'pages/../../x/desktop.png',
    'pages/home/../../FULL-AUDIT.md', '/etc/passwd', 'refs/scoring.md', 'ACTION-PLAN.md', 'TRACKING.md',
  ])('blocks path traversal and unlisted or missing files: %s', async (name) => {
    const id = await seeded();
    expect((await getFile(get(), file(id, name))).status).toBe(404);
  });

  it('blocks a listed name that links outside the audit folder', async () => {
    const id = await seeded();
    await writeFile(path.join(dir, 'secret'), 'secret');
    await symlink(path.join(dir, 'secret'), path.join(jobDir(id), 'ACTION-PLAN.md'));
    expect((await getFile(get(), file(id, 'ACTION-PLAN.md'))).status).toBe(404);
  });

  it('rejects a rebound Host', async () => {
    const id = await seeded();
    expect((await getFile(get({ host: 'evil.example.com' }), file(id, 'FULL-AUDIT.md'))).status).toBe(403);
  });
});
