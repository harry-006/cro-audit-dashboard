import { fail, guard } from '@/lib/http';
import { createJob, listJobs } from '@/lib/jobs';
import { readLead } from '@/lib/lead';
import { sendEmail } from '@/lib/email';
import { historyVisible } from '@/lib/history';
import { sendToHubspot } from '@/lib/hubspot';
import { enqueue } from '@/lib/queue';
import { parseTarget, UrlError } from '@/lib/url';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  // The list holds every lead's name and site, so it is off unless SHOW_HISTORY=true.
  if (!historyVisible()) return fail(404, 'Not found.');
  return guard(request) ?? Response.json(await listJobs());
}

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

export async function POST(request: Request) {
  const rejected = guard(request);
  if (rejected) return rejected;
  // A cross-site form cannot send this type without a preflight.
  if (!request.headers.get('content-type')?.startsWith('application/json')) {
    return fail(415, 'Send the request as JSON.');
  }

  const body: unknown = await request.json().catch(() => null);
  const { url, name, email, conversions, cvr } = (body ?? {}) as Record<string, unknown>;
  const lead = readLead(name, email);
  if ('error' in lead) return fail(400, lead.error, { field: lead.field });
  if (typeof url !== 'string') return fail(400, 'Enter a website address, such as example.com.');

  let traffic: { conversions?: number; cvr?: number } = {};
  if (conversions !== undefined || cvr !== undefined) {
    if (!isNumber(conversions) || conversions <= 0 || !isNumber(cvr) || cvr <= 0 || cvr >= 100) {
      return fail(400, 'Give both monthly conversions (above 0) and a conversion rate (above 0, below 100), or neither.');
    }
    traffic = { conversions, cvr };
  }

  try {
    const job = await createJob((await parseTarget(url)).href, { ...traffic, lead });
    // Sent before the job can start, so the runner never overwrites the record without this flag.
    await sendToHubspot(lead, job.url);
    await sendEmail(job.id, 'received');
    await enqueue();
    return Response.json({ id: job.id }, { status: 201 });
  } catch (error) {
    if (error instanceof UrlError) return fail(400, error.message, { field: 'url' });
    throw error;
  }
}
