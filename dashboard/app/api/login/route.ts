import { setTimeout as sleep } from 'node:timers/promises';
import {
  checkPassword,
  checksAreFull,
  clearAttempts,
  clientOf,
  createSession,
  isConfigured,
  noteFailure,
  SESSION_SECONDS,
  sessionCookie,
  slowDownMs,
  takeAttempt,
} from '@/lib/auth';
import { fail, rejectForeign } from '@/lib/http';
import { recordIsReadable } from '@/lib/revoked';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const rejected = rejectForeign(request);
  if (rejected) return rejected;
  if (!request.headers.get('content-type')?.startsWith('application/json')) {
    return fail(415, 'Send the request as JSON.');
  }
  if (!isConfigured()) return fail(503, 'No password is set. Run npm run set-password, then restart the app.');

  const body: unknown = await request.json().catch(() => null);
  const { password } = (body ?? {}) as Record<string, unknown>;
  if (typeof password !== 'string' || !password || password.length > 200) return fail(400, 'Enter the password.');

  // Checked before the attempt is counted, so being turned away here costs the visitor nothing.
  // Nothing may be awaited between this and checkPassword, which takes the place.
  if (checksAreFull()) {
    const response = fail(503, 'Sign-in is busy. Try again in a moment.');
    response.headers.set('retry-after', '1');
    return response;
  }
  const client = clientOf(request);
  const wait = takeAttempt(client);
  if (wait) {
    const response = fail(429, `Too many attempts. Try again in ${Math.ceil(wait / 60)} minutes.`);
    response.headers.set('retry-after', String(wait));
    return response;
  }
  const right = await checkPassword(password);
  // Decided before this outcome is counted, so the delay says nothing about the password.
  const delay = slowDownMs();
  if (right) clearAttempts(client);
  else noteFailure();
  if (delay) await sleep(delay);
  if (!right) return fail(401, 'That password is not right.');
  // A session would be refused straight away, so say why instead of looping back to sign in.
  if (!recordIsReadable()) return fail(503, 'The sign-out record cannot be read. Check the server log.');

  return Response.json(
    { ok: true },
    { headers: { 'set-cookie': sessionCookie(createSession(), SESSION_SECONDS, request), 'cache-control': 'no-store' } },
  );
}
