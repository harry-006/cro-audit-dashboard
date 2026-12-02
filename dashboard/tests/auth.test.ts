import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { POST as login } from '../app/api/login/route';
import { POST as logout } from '../app/api/logout/route';
import { GET as list, POST as start } from '../app/api/audits/route';
import { checkPassword, createSession, isValidSession, MAX_FAILURES, resetLimits, SESSION_SECONDS } from '../lib/auth';
import { readLead } from '../lib/lead';
import { config, proxy } from '../proxy';
import { PASSWORD, signIn, signOut } from './fixtures/auth-env';

const HOST = '127.0.0.1:3000';
let cookie: string;

let data: string;

beforeEach(() => {
  data = mkdtempSync(path.join(tmpdir(), 'cro-auth-'));
  process.env.CRO_DATA_DIR = path.join(data, 'audits');
  cookie = signIn();
  resetLimits();
});
afterEach(() => {
  signOut();
  delete process.env.CRO_DATA_DIR;
  rmSync(data, { recursive: true, force: true });
});

const send = (body: unknown, headers: Record<string, string> = {}) =>
  new Request(`http://${HOST}/api/login`, {
    method: 'POST',
    headers: { host: HOST, origin: `http://${HOST}`, 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });

describe('sessions', () => {
  const token = () => cookie.split('=')[1];

  it('accepts its own token until it expires', () => {
    expect(isValidSession(token())).toBe(true);
    expect(isValidSession(token(), Date.now() + (SESSION_SECONDS + 1) * 1000)).toBe(false);
  });

  it('rejects a changed expiry, id or signature, and junk', () => {
    const [expires, id, signature] = token().split('.');
    const changed = (text: string) => `${text.slice(0, -1)}${text.endsWith('A') ? 'B' : 'A'}`;
    expect(isValidSession(`${Number(expires) + 1}.${id}.${signature}`)).toBe(false);
    expect(isValidSession(`${expires}.${changed(id)}.${signature}`)).toBe(false);
    expect(isValidSession(`${expires}.${id}.${changed(signature)}`)).toBe(false);
    for (const junk of [undefined, '', 'x', '1.2', `${expires}.`]) expect(isValidSession(junk)).toBe(false);
  });

  it('ends every session when the password changes', () => {
    const old = token();
    const secret = process.env.SESSION_SECRET;
    signIn();
    process.env.SESSION_SECRET = secret;
    expect(isValidSession(old)).toBe(false);
  });

  it('lets nobody in when no password is set', async () => {
    const old = token();
    signOut();
    expect(isValidSession(old)).toBe(false);
    expect(await checkPassword(PASSWORD)).toBe(false);
    expect(() => createSession()).toThrow();
    expect((await login(send({ password: PASSWORD }))).status).toBe(503);
  });
});

describe('POST /api/login', () => {
  it('sets a protected cookie for the right password', async () => {
    const res = await login(send({ password: PASSWORD }));
    expect(res.status).toBe(200);
    const set = res.headers.get('set-cookie')!;
    expect(set).toMatch(/^god_session=\d+\.[\w-]{22}\.[\w-]{43}; Path=\/; HttpOnly; SameSite=Strict; Max-Age=43200$/);
    expect(isValidSession(set.split(';')[0].split('=')[1])).toBe(true);
  });

  it('marks the cookie Secure behind HTTPS', async () => {
    const res = await login(send({ password: PASSWORD }, { 'x-forwarded-proto': 'https' }));
    expect(res.headers.get('set-cookie')).toContain('; Secure');
  });

  it.each([{ password: 'wrong' }, { password: `${PASSWORD} ` }])('refuses %o without a cookie', async (body) => {
    const res = await login(send(body));
    expect(res.status).toBe(401);
    expect(res.headers.get('set-cookie')).toBeNull();
  });

  it.each([{}, { password: 5 }, { password: '' }, { password: 'x'.repeat(201) }])('rejects %o', async (body) => {
    expect((await login(send(body))).status).toBe(400);
  });

  it('refuses another site', async () => {
    expect((await login(send({ password: PASSWORD }, { origin: 'https://evil.example.com' }))).status).toBe(403);
  });

  it('locks after repeated failures, even for parallel guesses and the right password', async () => {
    const guesses = await Promise.all(Array.from({ length: MAX_FAILURES + 3 }, () => login(send({ password: 'no' }))));
    expect(guesses.filter((r) => r.status === 401)).toHaveLength(MAX_FAILURES);
    const res = await login(send({ password: PASSWORD }));
    expect(res.status).toBe(429);
    expect(Number(res.headers.get('retry-after'))).toBeGreaterThan(0);
  });

  it('clears the cookie on logout', async () => {
    const res = await logout(send({}));
    expect(res.headers.get('set-cookie')).toContain('god_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0');
  });
});

describe('protection', () => {
  const visit = (url: string, signed = false) =>
    proxy(new NextRequest(`http://${HOST}${url}`, { headers: { host: HOST, ...(signed && { cookie }) } }));

  it.each(['/', '/audits/20260101000000-0123abcd', '/anything'])('sends a visitor from %s to sign in', (url) => {
    const res = visit(url);
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toBe(`http://${HOST}/login`);
  });

  it.each(['/api/audits', '/api/audits/x/files/FULL-AUDIT.md', '/api/login/x'])('answers 401 for %s', (url) => {
    expect(visit(url).status).toBe(401);
  });

  it('lets a signed-in visitor through and skips the sign-in page', () => {
    expect(visit('/', true).headers.get('x-middleware-next')).toBe('1');
    expect(visit('/login', true).headers.get('location')).toBe(`http://${HOST}/`);
    expect(visit('/login').headers.get('x-middleware-next')).toBe('1');
  });

  it('covers every path except framework assets and the logo', () => {
    const matches = (url: string) => new RegExp(`^${config.matcher[0]}$`).test(url);
    for (const url of ['/', '/login', '/api/audits', '/icon.png.html', '/brand/other']) expect(matches(url)).toBe(true);
    for (const url of ['/_next/static/a.js', '/icon.png', '/brand/god-badge.png']) expect(matches(url)).toBe(false);
  });

  it('is also checked by the routes themselves', async () => {
    const bare = new Request(`http://${HOST}/api/audits`, { headers: { host: HOST } });
    expect((await list(bare)).status).toBe(401);
    expect((await start(send({}))).status).toBe(401);
  });
});

describe('lead details', () => {
  it('trims and accepts a name and email', () => {
    expect(readLead(' Asha Rao ', ' asha@agency.co.in ')).toEqual({ name: 'Asha Rao', email: 'asha@agency.co.in' });
  });

  it.each([
    ['', 'a@b.com', 'name'], ['x'.repeat(101), 'a@b.com', 'name'], ['a\nb', 'a@b.com', 'name'], [5, 'a@b.com', 'name'],
    ['A', '', 'email'], ['A', 'a@b', 'email'], ['A', 'a b@c.com', 'email'], ['A', 'a@@c.com', 'email'],
    ['A', `${'a'.repeat(65)}@c.com`, 'email'], ['A', undefined, 'email'],
  ])('rejects %s / %s', (name, email, field) => {
    expect(readLead(name, email)).toMatchObject({ field });
  });
});

describe('set-password', () => {
  it('stores only a hash, keeps other settings and protects the files', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'cro-env-'));
    try {
      writeFileSync(path.join(dir, '.env'), 'PAGESPEED_API_KEY=keep-me\nSESSION_SECRET=old\n', { mode: 0o644 });
      const out = execFileSync(process.execPath, ['scripts/set-password.mjs', '--generate'], {
        env: { ...process.env, CRO_ENV_DIR: dir },
      }).toString();
      const password = readFileSync(path.join(dir, '.env.password'), 'utf8').trim();
      const env = readFileSync(path.join(dir, '.env'), 'utf8');
      expect(password.length).toBeGreaterThanOrEqual(20);
      expect(out).not.toContain(password);
      expect(env).not.toContain(password);
      expect(env).toContain('PAGESPEED_API_KEY=keep-me');
      expect(env).not.toContain('SESSION_SECRET=old');
      for (const name of ['.env', '.env.password']) expect(statSync(path.join(dir, name)).mode & 0o777).toBe(0o600);
      for (const line of env.split('\n').filter(Boolean)) {
        const at = line.indexOf('=');
        process.env[line.slice(0, at)] = line.slice(at + 1);
      }
      expect(await checkPassword(password)).toBe(true);
      delete process.env.PAGESPEED_API_KEY;
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('a public deployment', () => {
  afterEach(() => {
    delete process.env.RAILWAY_PUBLIC_DOMAIN;
    delete process.env.APP_DOMAIN;
    delete process.env.ALLOWED_IPS;
  });
  beforeEach(() => {
    process.env.ALLOWED_IPS = '203.0.113.5';
  });
  const from = (host: string, origin: string) =>
    login(send({ password: PASSWORD }, { host, origin, 'x-forwarded-proto': 'https', 'x-real-ip': '203.0.113.5' }));

  it.each(['RAILWAY_PUBLIC_DOMAIN', 'APP_DOMAIN'])('accepts the name in %s, with a Secure cookie', async (variable) => {
    process.env[variable] = 'audit.up.railway.app';
    const res = await from('audit.up.railway.app', 'https://audit.up.railway.app');
    expect(res.status).toBe(200);
    expect(res.headers.get('set-cookie')).toContain('; Secure');
  });

  it.each([
    ['another host', 'evil.example.com', 'https://evil.example.com'],
    ['another origin', 'audit.up.railway.app', 'https://evil.example.com'],
    ['plain HTTP', 'audit.up.railway.app', 'http://audit.up.railway.app'],
    ['a look-alike', 'audit.up.railway.app.evil.com', 'https://audit.up.railway.app.evil.com'],
  ])('refuses %s', async (_name, host, origin) => {
    process.env.RAILWAY_PUBLIC_DOMAIN = 'audit.up.railway.app';
    expect((await from(host, origin)).status).toBe(403);
  });

  it('refuses a public name that was not configured', async () => {
    expect((await from('audit.up.railway.app', 'https://audit.up.railway.app')).status).toBe(403);
  });

  it('redirects to HTTPS addresses and leaves the health check open', () => {
    const headers = { host: 'audit.up.railway.app', 'x-forwarded-proto': 'https' };
    const res = proxy(new NextRequest('http://0.0.0.0:8080/', { headers }));
    expect(res.headers.get('location')).toBe('https://audit.up.railway.app/login');
    const health = proxy(new NextRequest('http://0.0.0.0:8080/api/health', { headers: { host: 'healthcheck.railway.app' } }));
    expect(health.headers.get('x-middleware-next')).toBe('1');
  });
});
