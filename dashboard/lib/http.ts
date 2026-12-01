import { isValidSession, sessionOf } from './auth';

export const fail = (status: number, error: string, extra: Record<string, string> = {}) =>
  Response.json({ error, ...extra }, { status });

const LOCAL_HOST = /^(127\.0\.0\.1|localhost)(:\d+)?$/;

/**
 * Binding to 127.0.0.1 does not stop a web page in the same browser from calling the app.
 * The Host check defeats DNS rebinding; the Origin check rejects other sites.
 */
export function rejectForeign(request: Request): Response | null {
  const host = request.headers.get('host') ?? '';
  const origin = request.headers.get('origin');
  if (!LOCAL_HOST.test(host) || (origin !== null && origin !== `http://${host}`)) {
    return fail(403, 'This request did not come from the dashboard.');
  }
  return null;
}

/** For every route that reads or starts audits. proxy.ts checks too; neither relies on the other. */
export function guard(request: Request): Response | null {
  return (
    rejectForeign(request) ??
    (isValidSession(sessionOf(request)) ? null : fail(401, 'Your session has ended. Sign in again.'))
  );
}
