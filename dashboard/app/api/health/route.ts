/** For the host's health check. Says only that the server is answering. */
export const dynamic = 'force-dynamic';

export const GET = () => Response.json({ ok: true }, { headers: { 'cache-control': 'no-store' } });
