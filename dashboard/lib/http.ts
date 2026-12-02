import { isValidSession, sessionOf } from './auth';
import { blocked, isAllowedIp } from './ip';

export const fail = (status: number, error: string, extra: Record<string, string> = {}) =>
  Response.json({ error, ...extra }, { status });

const LOCAL_HOST = /^(127\.0\.0\.1|localhost)(:\d+)?$/;

/**
 * The public names this deployment answers to. Railway sets RAILWAY_PUBLIC_DOMAIN itself; APP_DOMAIN
 * adds custom domains, separated by commas.
 */
function publicHosts(): string[] {
  return [process.env.RAILWAY_PUBLIC_DOMAIN, ...(process.env.APP_DOMAIN ?? '').split(',')]
    .map((name) => name?.trim().toLowerCase() ?? '')
    .filter(Boolean);
}

/**
 * Binding to 127.0.0.1 does not stop a web page in the same browser from calling the app.
 * The Host check defeats DNS rebinding; the Origin check rejects other sites. A public name is
 * accepted only with an HTTPS origin.
 */
export function rejectForeign(request: Request): Response | null {
  if (!isAllowedIp(request)) return blocked();
  const host = request.headers.get('host') ?? '';
  const origin = request.headers.get('origin');
  const scheme = LOCAL_HOST.test(host) ? 'http' : publicHosts().includes(host.toLowerCase()) ? 'https' : null;
  if (!scheme || (origin !== null && origin.toLowerCase() !== `${scheme}://${host}`.toLowerCase())) {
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
