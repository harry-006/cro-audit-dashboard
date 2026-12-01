import { randomBytes, scryptSync } from 'node:crypto';
import { COOKIE, createSession } from '../../lib/auth';

export const PASSWORD = 'correct horse battery staple';

/** Sets a password for the test and returns the Cookie header of a signed-in visitor. */
export function signIn(): string {
  const salt = randomBytes(16);
  process.env.DASHBOARD_PASSWORD_HASH = `scrypt:${salt.toString('base64url')}:${scryptSync(PASSWORD, salt, 64).toString('base64url')}`;
  process.env.SESSION_SECRET = randomBytes(32).toString('base64url');
  return `${COOKIE}=${createSession()}`;
}

export function signOut(): void {
  delete process.env.DASHBOARD_PASSWORD_HASH;
  delete process.env.SESSION_SECRET;
}
