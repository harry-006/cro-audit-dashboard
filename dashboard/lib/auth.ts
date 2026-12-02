import { createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import { isRevoked, revoke } from './revoked';

/**
 * One shared password. `.env` holds its scrypt hash and a signing secret, never the password
 * itself; `npm run set-password` writes both. With either missing, nobody can sign in.
 */
export const COOKIE = 'god_session';
export const SESSION_SECONDS = 12 * 60 * 60;

function config() {
  const hash = process.env.DASHBOARD_PASSWORD_HASH ?? '';
  const secret = process.env.SESSION_SECRET ?? '';
  return /^scrypt:[\w-]{16,}:[\w-]{40,}$/.test(hash) && secret.length >= 32 ? { hash, secret } : null;
}

export const isConfigured = () => config() !== null;

/**
 * The shared password is switched off unless REQUIRE_PASSWORD=true. Access is then limited by the
 * ALLOWED_IPS check alone, which refuses everyone when it is not set.
 */
export const passwordRequired = () => process.env.REQUIRE_PASSWORD === 'true';

const same = (a: Buffer, b: Buffer) => a.length === b.length && timingSafeEqual(a, b);

export async function checkPassword(password: string): Promise<boolean> {
  const stored = config();
  if (!stored) return false;
  const [, salt, hash] = stored.hash.split(':');
  const expected = Buffer.from(hash, 'base64url');
  const actual = await inTurn(
    () =>
      new Promise<Buffer>((resolve, reject) =>
        scrypt(password, Buffer.from(salt, 'base64url'), expected.length, (error, key) =>
          error ? reject(error) : resolve(key),
        ),
      ),
  );
  return same(actual, expected);
}

// Each check costs processor time, memory and a worker thread that file access also needs.
export const MAX_CHECKS = 2;
export const MAX_WAITING = 50;
let checking = 0;
const waiting: (() => void)[] = [];

/** True when a new password check should be turned away for the moment. */
export const checksAreFull = () => checking >= MAX_CHECKS && waiting.length >= MAX_WAITING;

/** Runs at most MAX_CHECKS at once; the rest wait in the order they came. */
async function inTurn<T>(work: () => Promise<T>): Promise<T> {
  if (checking < MAX_CHECKS) checking += 1;
  else await new Promise<void>((resolve) => waiting.push(resolve)); // the finished check hands over its place
  try {
    return await work();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else checking -= 1;
  }
}

// The password hash is part of the signature, so changing the password ends every session.
const sign = (payload: string, { hash, secret }: { hash: string; secret: string }) =>
  createHmac('sha256', secret).update(`${payload}.${hash}`).digest('base64url');

export function createSession(now = Date.now()): string {
  const stored = config();
  if (!stored) throw new Error('No password is set.');
  // The random id tells sessions apart, so that signing out can end one of them.
  const payload = `${Math.floor(now / 1000) + SESSION_SECONDS}.${randomBytes(16).toString('base64url')}`;
  return `${payload}.${sign(payload, stored)}`;
}

/** The parts of a token that we signed and that has not expired, signed out or not. */
function readToken(token: string | undefined, now: number): { id: string; expires: number } | null {
  const stored = config();
  const parts = /^((\d{1,12})\.([\w-]{22}))\.([\w-]{43})$/.exec(token ?? '');
  if (!stored || !parts) return null;
  const [, payload, expires, id, signature] = parts;
  const genuine = same(Buffer.from(signature), Buffer.from(sign(payload, stored)));
  return genuine && Number(expires) * 1000 > now ? { id, expires: Number(expires) } : null;
}

export function isValidSession(token: string | undefined, now = Date.now()): boolean {
  if (!passwordRequired()) return true;
  const session = readToken(token, now);
  return session !== null && !isRevoked(session.id);
}

/**
 * Ends a session for every copy of its cookie. Anything but a live session is ignored, so a stranger
 * cannot add to the record. Throws when the sign-out could not be saved.
 */
export function endSession(token: string | undefined, now = Date.now()): void {
  const session = readToken(token, now);
  if (session && !isRevoked(session.id)) revoke(session.id, session.expires, now);
}

export function sessionOf(request: Request): string | undefined {
  const cookies = request.headers.get('cookie')?.split(';') ?? [];
  return cookies.map((c) => c.trim()).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
}

export function sessionCookie(value: string, maxAge: number, request: Request): string {
  const https = request.url.startsWith('https:') || request.headers.get('x-forwarded-proto') === 'https';
  return `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${https ? '; Secure' : ''}`;
}

// ---- Guessing limit ---------------------------------------------------------

export const MAX_FAILURES = 5;
export const LOCK_SECONDS = 15 * 60;
export const MAX_TRACKED_CLIENTS = 10_000;
/** After this many failures from everyone together, every answer to a password is slowed. */
export const SLOW_AFTER = 20;
export const SLOW_MS = 2_000;

const SHARED = 'shared';

/**
 * Whose guesses are counted together. Railway's edge sets X-Real-IP, replacing anything the visitor
 * sent. Anywhere else the header is the visitor's own text, so everyone shares one count.
 */
export function clientOf(request: Request): string {
  if (!process.env.RAILWAY_PUBLIC_DOMAIN) return SHARED;
  const address = request.headers.get('x-real-ip')?.trim() ?? '';
  const family = isIP(address);
  if (family === 4) return address;
  if (family !== 6 || address.includes('%')) return SHARED;
  // One visitor usually holds a whole /64, so those addresses count together.
  const full = new URL(`http://[${address}]`).hostname.slice(1, -1);
  const [head, tail] = full.split('::').map((part) => (part ? part.split(':') : []));
  const groups = tail ? [...head, ...Array<string>(8 - head.length - tail.length).fill('0'), ...tail] : head;
  // An IPv4 address written as IPv6 is one visitor, not part of a shared /64.
  if (groups.slice(0, 6).join(':') === '0:0:0:0:0:ffff') return full;
  return `${groups.slice(0, 4).join(':')}::/64`;
}

// Held in memory. Ordered by each client's latest counted attempt, oldest first.
const attempts = new Map<string, number[]>();
let failures: number[] = []; // the latest SLOW_AFTER failures from everyone

const recently = (at: number, now: number) => now - at < LOCK_SECONDS * 1000;

/**
 * Counts an attempt before the password is checked, so that parallel guesses cannot slip through.
 * Returns 0 when it may go ahead, otherwise the seconds to wait.
 */
export function takeAttempt(client: string, now = Date.now()): number {
  for (const [other, times] of attempts) {
    if (recently(times[times.length - 1], now)) break;
    attempts.delete(other);
  }
  const mine = (attempts.get(client) ?? []).filter((at) => recently(at, now));
  if (mine.length >= MAX_FAILURES) return Math.ceil((mine[0] + LOCK_SECONDS * 1000 - now) / 1000);
  mine.push(now);
  attempts.delete(client);
  // At the limit the longest idle client is forgotten; turning new ones away would lock them out.
  if (attempts.size >= MAX_TRACKED_CLIENTS) attempts.delete(attempts.keys().next().value!);
  attempts.set(client, mine);
  return 0;
}

export function clearAttempts(client: string): void {
  attempts.delete(client);
}

export function noteFailure(now = Date.now()): void {
  failures = [...failures, now].slice(-SLOW_AFTER);
}

/** How long to hold an answer back. It slows guessing from many addresses and never refuses anyone. */
export const slowDownMs = (now = Date.now()) =>
  failures.length === SLOW_AFTER && recently(failures[0], now) ? SLOW_MS : 0;

export const trackedClients = () => attempts.size;

/** Forgets every count. For tests. */
export function resetLimits(): void {
  attempts.clear();
  failures = [];
}
