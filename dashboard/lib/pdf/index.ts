import { jobDir } from '@/lib/jobs';
import { readReport, ReportError } from '@/lib/report';
import type { Job, Report } from '@/lib/types';
import { loadAssets } from './assets';
import { refusal } from './content';
import { buildDocument } from './document';
import { PdfError, renderPdf, type RenderOptions } from './render';

export { PdfError };

/** The client PDF for a finished audit. Throws PdfError with a message that can be shown. */
export async function makePdf(job: Job, options?: RenderOptions): Promise<Buffer<ArrayBuffer>> {
  const dir = jobDir(job.id);
  let report: Report;
  try {
    report = await readReport(dir);
  } catch (error) {
    if (error instanceof ReportError) throw new PdfError(`No PDF was made. ${error.message}`, 422);
    throw error;
  }
  const why = refusal(report);
  if (why) throw new PdfError(why, 409);
  return renderPdf(buildDocument(job, report, await loadAssets(dir, report)), options);
}
