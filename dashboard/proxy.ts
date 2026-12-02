import { NextResponse, type NextRequest } from 'next/server';
import { COOKIE, isValidSession } from './lib/auth';
import { blocked, isAllowedIp } from './lib/ip';

/** Nothing but the sign-in page and its endpoints is reachable without a session. */
const OPEN = new Set(['/login', '/api/login', '/api/logout', '/api/health']);

// request.url may name "localhost" when the visitor used 127.0.0.1, and the cookie belongs to the
// address they used, so redirects are built from the Host header.
// Behind a host's HTTPS front end the app itself is reached over HTTP, so the visitor's scheme is
// taken from x-forwarded-proto.
function to(path: string, request: NextRequest) {
  const scheme = request.headers.get('x-forwarded-proto') === 'https' ? 'https:' : request.nextUrl.protocol;
  return NextResponse.redirect(new URL(path, `${scheme}//${request.headers.get('host') ?? request.nextUrl.host}`));
}

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (pathname !== '/api/health' && !isAllowedIp(request)) return blocked();
  const signedIn = isValidSession(request.cookies.get(COOKIE)?.value);
  if (pathname === '/login' && signedIn) return to('/', request);
  if (signedIn || OPEN.has(pathname)) return NextResponse.next();
  if (pathname.startsWith('/api/')) {
    return Response.json({ error: 'Your session has ended. Sign in again.' }, { status: 401 });
  }
  return to('/login', request);
}

// Framework assets and the logo files are needed on the sign-in page.
export const config = { matcher: ['/((?!_next/|icon\\.png$|brand/god-badge\\.png$).*)'] };
