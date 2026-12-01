import { sessionCookie } from '@/lib/auth';
import { rejectForeign } from '@/lib/http';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  return (
    rejectForeign(request) ??
    Response.json({ ok: true }, { headers: { 'set-cookie': sessionCookie('', 0, request) } })
  );
}
