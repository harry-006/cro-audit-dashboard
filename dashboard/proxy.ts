import { NextResponse, type NextRequest } from 'next/server';
import { COOKIE, isValidSession } from './lib/auth';

/** Nothing but the sign-in page and its endpoints is reachable without a session. */
const OPEN = new Set(['/login', '/api/login', '/api/logout']);

// request.url may name "localhost" when the visitor used 127.0.0.1, and the cookie belongs to the
// address they used, so redirects are built from the Host header.
const to = (path: string, request: NextRequest) =>
  NextResponse.redirect(new URL(path, `${request.nextUrl.protocol}//${request.headers.get('host') ?? request.nextUrl.host}`));

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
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
