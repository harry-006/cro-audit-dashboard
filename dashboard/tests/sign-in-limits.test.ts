import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as login } from '../app/api/login/route';
import {
  clientOf,
  LOCK_SECONDS,
  MAX_CHECKS,
  MAX_FAILURES,
  MAX_TRACKED_CLIENTS,
  MAX_WAITING,
  resetLimits,
  SLOW_AFTER,
  SLOW_MS,
  takeAttempt,
  trackedClients,
} from '../lib/auth';
import { PASSWORD, signIn, signOut } from './fixtures/auth-env';

// These tests are about the guessing limit, not the allowlist (see ip.test.ts).
vi.mock('../lib/ip', async (importOriginal) => ({ ...(await importOriginal<typeof import('../lib/ip')>()), isAllowedIp: () => true }));

// The real password check, counted and able to be held, so that the cap on parallel checks shows.
const checks = vi.hoisted(() => ({ running: 0, most: 0, hold: false, held: [] as (() => void)[] }));
vi.mock('node:crypto', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:crypto')>();
  const scrypt = (password: string, salt: Buffer, length: number, done: (error: Error | null, key: Buffer) => void) => {
    checks.most = Math.max(checks.most, (checks.running += 1));
    const run = () =>
      real.scrypt(password, salt, length, (error, key) => {
        checks.running -= 1;
        done(error, key);
      });
    if (checks.hold) checks.held.push(run);
    else run();
  };
  return { ...real, scrypt };
});

const HOST = 'audit.up.railway.app';

/** A sign-in as Railway delivers it: X-Real-IP is written by the edge. */
const attempt = (password: string, headers: Record<string, string> = {}) =>
  login(
    new Request(`http://${HOST}/api/login`, {
      method: 'POST',
      headers: { host: HOST, origin: `https://${HOST}`, 'content-type': 'application/json', ...headers },
      body: JSON.stringify({ password }),
    }),
  );
const from = (ip: string) => ({ 'x-real-ip': ip });
const statuses = async (count: number, headers: (index: number) => Record<string, string>) => {
  const results: number[] = [];
  for (let i = 0; i < count; i += 1) results.push((await attempt('wrong', headers(i))).status);
  return results;
};

beforeEach(() => {
  process.env.RAILWAY_PUBLIC_DOMAIN = HOST;
  signIn();
  resetLimits();
  Object.assign(checks, { running: 0, most: 0, hold: false, held: [] });
});
afterEach(() => {
  delete process.env.RAILWAY_PUBLIC_DOMAIN;
  delete process.env.APP_DOMAIN;
  signOut();
});

describe('the guessing limit on Railway', () => {
  it('does not let one visitor lock out another', async () => {
    const stranger = await statuses(MAX_FAILURES + 2, () => from('203.0.113.7'));
    expect(stranger).toEqual([...Array(MAX_FAILURES).fill(401), 429, 429]);
    expect((await attempt(PASSWORD, from('203.0.113.7'))).status).toBe(429);
    expect((await attempt(PASSWORD, from('198.51.100.20'))).status).toBe(200);
  });

  it('counts parallel guesses before checking them', async () => {
    const guesses = await Promise.all(Array.from({ length: MAX_FAILURES + 3 }, () => attempt('wrong', from('203.0.113.7'))));
    expect(guesses.filter((r) => r.status === 401)).toHaveLength(MAX_FAILURES);
    expect(guesses.filter((r) => r.status === 429)).toHaveLength(3);
  });

  it('clears only the count of the visitor who signs in', async () => {
    await statuses(MAX_FAILURES, () => from('203.0.113.7'));
    await statuses(MAX_FAILURES - 1, () => from('198.51.100.20'));
    expect((await attempt(PASSWORD, from('198.51.100.20'))).status).toBe(200);
    expect(await statuses(MAX_FAILURES, () => from('198.51.100.20'))).not.toContain(429);
    expect((await attempt('wrong', from('203.0.113.7'))).status).toBe(429);
  });

  it('ignores other headers a visitor can write', async () => {
    const results = await statuses(MAX_FAILURES + 1, (i) => ({
      ...from('203.0.113.7'),
      'x-forwarded-for': `10.0.0.${i}`,
      forwarded: `for=10.0.0.${i}`,
      'cf-connecting-ip': `10.0.0.${i}`,
      'true-client-ip': `10.0.0.${i}`,
    }));
    expect(results.at(-1)).toBe(429);
  });

  it.each([
    ['no header', () => ({})],
    ['text that is not an address', (i: number) => from(`visitor-${i}`)],
    ['a list of addresses', (i: number) => from(`10.0.0.${i}, 203.0.113.7`)],
  ])('shares one count with %s', async (_name, headers) => {
    expect((await statuses(MAX_FAILURES + 1, headers)).at(-1)).toBe(429);
  });

  it('counts a whole IPv6 /64 as one visitor', async () => {
    const results = await statuses(MAX_FAILURES + 1, (i) => from(`2001:db8:1:2:${i + 1}::9`));
    expect(results.at(-1)).toBe(429);
    expect((await attempt(PASSWORD, from('2001:db8:1:3::9'))).status).toBe(200);
  });

  it('reads each form of address', () => {
    const client = (ip: string) => clientOf(new Request(`http://${HOST}/`, { headers: from(ip) }));
    expect(client('2001:DB8:0001:0002:aaaa:bbbb:cccc:dddd')).toBe(client('2001:db8:1:2::'));
    expect(client('2001:db8::')).toBe(client('2001:db8::1'));
    expect(client('::ffff:203.0.113.7')).not.toBe(client('::ffff:203.0.113.8'));
    expect(client('fe80::1%eth0')).toBe(client(''));
  });
});

describe('the guessing limit elsewhere', () => {
  it.each([undefined, HOST])('shares one count, whatever the header says (APP_DOMAIN=%s)', async (appDomain) => {
    delete process.env.RAILWAY_PUBLIC_DOMAIN;
    const host = appDomain ?? '127.0.0.1:3000';
    if (appDomain) process.env.APP_DOMAIN = appDomain;
    const origin = appDomain ? `https://${host}` : `http://${host}`;
    const results = await statuses(MAX_FAILURES + 1, (i) => ({ host, origin, ...from(`203.0.113.${i}`) }));
    expect(results.at(-1)).toBe(429);
  });
});

describe('the memory of past attempts', () => {
  it('never tracks more than its limit of visitors', () => {
    for (let i = 0; i < MAX_TRACKED_CLIENTS + 100; i += 1) expect(takeAttempt(`client-${i}`)).toBe(0);
    expect(trackedClients()).toBe(MAX_TRACKED_CLIENTS);
  });

  it('forgets visitors once their attempts are old', () => {
    const start = Date.now();
    for (let i = 0; i < 50; i += 1) takeAttempt(`client-${i}`, start);
    takeAttempt('later', start + LOCK_SECONDS * 1000);
    expect(trackedClients()).toBe(1);
  });
});

describe('protection against many addresses at once', () => {
  const visitor = (i: number) => from(`10.${Math.floor(i / 250)}.0.${(i % 250) + 1}`);

  it('caps parallel checks, and turns the overflow away without counting it', async () => {
    checks.hold = true;
    const room = MAX_CHECKS + MAX_WAITING;
    const queued = Array.from({ length: room }, (_, i) => attempt('wrong', visitor(i)));
    await vi.waitFor(() => expect(checks.held).toHaveLength(MAX_CHECKS));
    await new Promise((resolve) => setTimeout(resolve, 50)); // let every request reach the queue

    for (let i = 0; i < MAX_FAILURES + 1; i += 1) {
      const busy = await attempt(PASSWORD, from('198.51.100.20'));
      expect(busy.status).toBe(503);
      expect(busy.headers.get('retry-after')).toBe('1');
    }

    checks.hold = false;
    checks.held.splice(0).forEach((run) => run());
    expect((await Promise.all(queued)).map((r) => r.status)).toEqual(Array(room).fill(401));
    expect(checks.most).toBe(MAX_CHECKS);
    // Being turned away used up none of this visitor's attempts.
    expect((await attempt(PASSWORD, from('198.51.100.20'))).status).toBe(200);
  }, 60_000);

  it('slows every answer after many failures, and refuses no unaffected visitor', async () => {
    const timed = async (password: string, ip: string) => {
      const began = performance.now();
      const { status } = await attempt(password, from(ip));
      return { status, took: performance.now() - began };
    };
    await statuses(SLOW_AFTER, visitor);
    const [right, wrong] = await Promise.all([timed(PASSWORD, '198.51.100.20'), timed('wrong', '198.51.100.21')]);
    expect(right.status).toBe(200);
    expect(wrong.status).toBe(401);
    // A timer may fire a few milliseconds early.
    expect(right.took).toBeGreaterThanOrEqual(SLOW_MS - 50);
    expect(wrong.took).toBeGreaterThanOrEqual(SLOW_MS - 50);
  }, 30_000);
});
