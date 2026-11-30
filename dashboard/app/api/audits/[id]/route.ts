import { fail, rejectForeign } from '@/lib/http';
import { getJob, InvalidIdError, jobDir } from '@/lib/jobs';
import { findEmails, readReport } from '@/lib/report';

export const dynamic = 'force-dynamic';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const rejected = rejectForeign(request);
  if (rejected) return rejected;

  const { id } = await params;
  const job = await getJob(id).catch((error) => {
    if (error instanceof InvalidIdError) return null;
    throw error;
  });
  if (!job) return fail(404, 'Audit not found.');
  if (job.step !== 'done') return Response.json({ job });

  try {
    return Response.json({ job, report: await readReport(jobDir(id)) });
  } catch (error) {
    const reportError = error instanceof Error ? error.message : 'The report could not be read.';
    // The Markdown files can still be downloaded, so the email warning must survive this state.
    return Response.json({ job, reportError, emails: await findEmails(jobDir(id)).catch(() => null) });
  }
}
