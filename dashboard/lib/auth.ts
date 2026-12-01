import { createHmac, scrypt, timingSafeEqual } from 'node:crypto';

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

const same = (a: Buffer, b: Buffer) => a.length === b.length && timingSafeEqual(a, b);

export async function checkPassword(password: string): Promise<boolean> {
  const stored = config();
  if (!stored) return false;
  const [, salt, hash] = stored.hash.split(':');
  const expected = Buffer.from(hash, 'base64url');
  const actual = await new Promise<Buffer>((resolve, reject) =>
    scrypt(password, Buffer.from(salt, 'base64url'), expected.length, (error, key) =>
      error ? reject(error) : resolve(key),
    ),
  );
  return same(actual, expected);
}

// The password hash is part of the signature, so changing the password ends every session.
const sign = (expires: string, { hash, secret }: { hash: string; secret: string }) =>
  createHmac('sha256', secret).update(`${expires}.${hash}`).digest('base64url');

export function createSession(now = Date.now()): string {
  const stored = config();
  if (!stored) throw new Error('No password is set.');
  const expires = String(Math.floor(now / 1000) + SESSION_SECONDS);
  return `${expires}.${sign(expires, stored)}`;
}

export function isValidSession(token: string | undefined, now = Date.now()): boolean {
  const stored = config();
  const parts = /^(\d{1,12})\.([\w-]{43})$/.exec(token ?? '');
  if (!stored || !parts) return false;
  const [, expires, signature] = parts;
  return same(Buffer.from(signature), Buffer.from(sign(expires, stored))) && Number(expires) * 1000 > now;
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

// Held in memory and shared by all visitors: an attacker cannot dodge it by changing address.
let attempts: number[] = [];

/**
 * Counts an attempt before the password is checked, so that parallel guesses cannot slip through.
 * Returns 0 when it may go ahead, otherwise the seconds to wait.
 */
export function takeAttempt(now = Date.now()): number {
  attempts = attempts.filter((at) => now - at < LOCK_SECONDS * 1000);
  if (attempts.length >= MAX_FAILURES) return Math.ceil((attempts[0] + LOCK_SECONDS * 1000 - now) / 1000);
  attempts.push(now);
  return 0;
}

export function clearAttempts(): void {
  attempts = [];
}
