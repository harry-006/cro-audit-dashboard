import { createHmac } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as login } from '../app/api/login/route';
import { POST as logout } from '../app/api/logout/route';
import { GET as audit } from '../app/api/audits/[id]/route';
import { GET as file } from '../app/api/audits/[id]/files/[...path]/route';
import { GET as pdf } from '../app/api/audits/[id]/pdf/route';
import { GET as list, POST as start } from '../app/api/audits/route';
import { createSession, endSession, isValidSession, resetLimits, SESSION_SECONDS } from '../lib/auth';
import { revokedFile } from '../lib/revoked';
import { proxy } from '../proxy';
import { PASSWORD, signIn, signOut } from './fixtures/auth-env';

const HOST = '127.0.0.1:3000';
const ID = '20260101000000-0123abcd';
let data: string;
let cookie: string;

const tokenOf = (header: string) => header.split('=')[1];
const request = (url: string, sent?: string, method = 'GET') =>
  new Request(`http://${HOST}${url}`, {
    method,
    headers: { host: HOST, origin: `http://${HOST}`, ...(sent && { cookie: sent }) },
  });
const signOutWith = (sent?: string) => logout(request('/api/logout', sent, 'POST'));
const signInAgain = () =>
  login(
    new Request(`http://${HOST}/api/login`, {
      method: 'POST',
      headers: { host: HOST, origin: `http://${HOST}`, 'content-type': 'application/json' },
      body: JSON.stringify({ password: PASSWORD }),
    }),
  );
const recorded = () => JSON.parse(readFileSync(revokedFile(), 'utf8')) as Record<string, number>;

beforeEach(() => {
  data = mkdtempSync(path.join(tmpdir(), 'cro-signout-'));
  process.env.CRO_DATA_DIR = path.join(data, 'audits');
  cookie = signIn();
  resetLimits();
});
afterEach(() => {
  vi.restoreAllMocks();
  signOut();
  delete process.env.CRO_DATA_DIR;
  chmodSync(data, 0o700);
  rmSync(data, { recursive: true, force: true });
});

describe('signing out', () => {
  it('ends a copied cookie on every API route and in the proxy', async () => {
    const other = `god_session=${createSession()}`;
    expect((await list(request('/api/audits', cookie))).status).toBe(200);

    expect((await signOutWith(cookie)).status).toBe(200);

    const params = Promise.resolve({ id: ID, path: ['FULL-AUDIT.md'] });
    for (const response of [
      await list(request('/api/audits', cookie)),
      await start(request('/api/audits', cookie, 'POST')),
      await audit(request(`/api/audits/${ID}`, cookie), { params }),
      await file(request(`/api/audits/${ID}/files/FULL-AUDIT.md`, cookie), { params }),
      await pdf(request(`/api/audits/${ID}/pdf`, cookie), { params }),
    ]) {
      expect(response.status).toBe(401);
    }
    const visit = (url: string) => proxy(new NextRequest(`http://${HOST}${url}`, { headers: { host: HOST, cookie } }));
    expect(visit('/api/audits').status).toBe(401);
    expect(visit('/').headers.get('location')).toBe(`http://${HOST}/login`);
    expect(visit('/login').headers.get('x-middleware-next')).toBe('1');
    // Another sign-in is untouched.
    expect((await list(request('/api/audits', other))).status).toBe(200);
  });

  it('is saved beside the audits folder, whole, and still holds in a fresh process', async () => {
    await signOutWith(cookie);
    expect(revokedFile()).toBe(path.join(data, 'revoked-sessions.json'));
    const [expires, id] = tokenOf(cookie).split('.');
    expect(recorded()).toEqual({ [id]: Number(expires) });
    expect(readdirSync(data)).toEqual(['revoked-sessions.json']); // no temporary file is left

    vi.resetModules(); // as after a redeploy: nothing is left in memory
    const fresh = await import('../lib/auth');
    expect(fresh.isValidSession(tokenOf(cookie))).toBe(false);
  });

  it('cannot be used by a stranger to grow the record', async () => {
    const [expires, id, signature] = tokenOf(cookie).split('.');
    const expired = createSession(Date.now() - (SESSION_SECONDS + 1) * 1000);
    for (const sent of [
      undefined,
      'god_session=junk',
      `god_session=${expires}.${id.split('').reverse().join('')}.${signature}`,
      `god_session=${expired}`,
    ]) {
      expect((await signOutWith(sent)).status).toBe(200);
    }
    expect(existsSync(revokedFile())).toBe(false);

    await signOutWith(cookie);
    const once = readFileSync(revokedFile(), 'utf8');
    await signOutWith(cookie);
    expect(readFileSync(revokedFile(), 'utf8')).toBe(once);
  });

  it('drops entries once they have expired', () => {
    const now = Date.now();
    endSession(createSession(now), now);
    endSession(createSession(now), now);
    expect(Object.keys(recorded())).toHaveLength(2);
    const later = now + (SESSION_SECONDS + 1) * 1000;
    endSession(createSession(later), later);
    expect(Object.keys(recorded())).toHaveLength(1);
  });

  it('asks a cookie of the old kind to sign in again', () => {
    // Signed exactly as before sessions had ids.
    const expires = String(Math.floor(Date.now() / 1000) + 600);
    const signature = createHmac('sha256', process.env.SESSION_SECRET!)
      .update(`${expires}.${process.env.DASHBOARD_PASSWORD_HASH}`)
      .digest('base64url');
    expect(isValidSession(`${expires}.${signature}`)).toBe(false);
  });

  it.each([
    ['is not JSON', () => writeFileSync(revokedFile(), '{"half')],
    ['is empty', () => writeFileSync(revokedFile(), '')],
    ['holds something else', () => writeFileSync(revokedFile(), '["a"]')],
    ['holds a bad expiry', () => writeFileSync(revokedFile(), '{"a":"soon"}')],
    ['cannot be opened', () => mkdirSync(revokedFile())],
  ])('lets nobody in while the record %s', async (_name, damage) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    damage();
    expect(isValidSession(tokenOf(cookie))).toBe(false);
    expect((await list(request('/api/audits', cookie))).status).toBe(401);
    const answer = await signInAgain();
    expect(answer.status).toBe(503);
    expect(answer.headers.get('set-cookie')).toBeNull();
  });

  it('never overwrites a record it could not read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    writeFileSync(revokedFile(), '{"half');
    await signOutWith(cookie);
    expect(readFileSync(revokedFile(), 'utf8')).toBe('{"half');
  });

  // Needs a folder this user cannot write to, which Windows and root do not give.
  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
    'reports a sign-out the disk refused, and refuses the session anyway',
    async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      chmodSync(data, 0o500);
      const answer = await signOutWith(cookie);
      expect(answer.status).toBe(500);
      expect(answer.headers.get('set-cookie')).toContain('god_session=; Path=/');
      expect(isValidSession(tokenOf(cookie))).toBe(false);
    },
  );
});
