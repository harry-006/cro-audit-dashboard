import { endSession, sessionCookie, sessionOf } from '@/lib/auth';
import { rejectForeign } from '@/lib/http';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const rejected = rejectForeign(request);
  if (rejected) return rejected;
  const headers = { 'set-cookie': sessionCookie('', 0, request) };
  try {
    endSession(sessionOf(request));
  } catch (error) {
    console.error(error);
    return Response.json({ error: 'Signed out here, but the server could not save it.' }, { status: 500, headers });
  }
  return Response.json({ ok: true }, { headers });
}
