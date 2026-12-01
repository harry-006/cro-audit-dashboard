import { checkPassword, clearAttempts, createSession, isConfigured, SESSION_SECONDS, sessionCookie, takeAttempt } from '@/lib/auth';
import { fail, rejectForeign } from '@/lib/http';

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

  const wait = takeAttempt();
  if (wait) {
    const response = fail(429, `Too many attempts. Try again in ${Math.ceil(wait / 60)} minutes.`);
    response.headers.set('retry-after', String(wait));
    return response;
  }
  if (!(await checkPassword(password))) return fail(401, 'That password is not right.');

  clearAttempts();
  return Response.json(
    { ok: true },
    { headers: { 'set-cookie': sessionCookie(createSession(), SESSION_SECONDS, request), 'cache-control': 'no-store' } },
  );
}
