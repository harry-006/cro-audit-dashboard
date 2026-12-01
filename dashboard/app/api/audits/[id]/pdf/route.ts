import { fail, guard } from '@/lib/http';
import { getJob, InvalidIdError } from '@/lib/jobs';
import { makePdf, PdfError } from '@/lib/pdf';
import { pdfFilename } from '@/lib/pdf/content';

export const dynamic = 'force-dynamic';

// Each PDF starts a browser, so one at a time.
let busy = false;

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const rejected = guard(request);
  if (rejected) return rejected;

  const { id } = await params;
  const job = await getJob(id).catch((error) => {
    if (error instanceof InvalidIdError) return null;
    throw error;
  });
  if (!job) return fail(404, 'Audit not found.');
  if (job.step !== 'done') return fail(409, 'There is no finished report for this audit yet.');
  if (busy) return fail(429, 'Another PDF is being made. Try again in a moment.');

  busy = true;
  try {
    const pdf = await makePdf(job);
    return new Response(pdf, {
      headers: {
        'content-type': 'application/pdf',
        'content-disposition': `attachment; filename="${pdfFilename(job)}"`,
        'content-length': String(pdf.length),
        'x-content-type-options': 'nosniff',
        'cache-control': 'no-store',
      },
    });
  } catch (error) {
    if (error instanceof PdfError) return fail(error.status, error.message);
    console.error(error);
    return fail(500, 'The PDF could not be made. Check the server terminal.');
  } finally {
    busy = false;
  }
}
