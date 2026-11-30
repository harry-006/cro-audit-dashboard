import { readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { fail, rejectForeign } from '@/lib/http';
import { jobDir } from '@/lib/jobs';

export const dynamic = 'force-dynamic';

// An allowlist: only files the email check reads, plus screenshots. Captured site HTML is never served.
const ALLOWED: [RegExp, string][] = [
  [/^(FULL-AUDIT|ACTION-PLAN)\.md$/, 'text/markdown; charset=utf-8'],
  [/^findings\.json$/, 'application/json; charset=utf-8'],
  [/^pages\/[a-z0-9_-]+\/(desktop|mobile|mobile-full)\.png$/i, 'image/png'],
];

export async function GET(request: Request, { params }: { params: Promise<{ id: string; path: string[] }> }) {
  const rejected = rejectForeign(request);
  if (rejected) return rejected;

  const { id, path: parts } = await params;
  const name = parts.join('/');
  const type = ALLOWED.find(([pattern]) => pattern.test(name))?.[1];
  if (!type) return fail(404, 'File not found.');

  let body: Buffer<ArrayBuffer>;
  try {
    const folder = await realpath(/*turbopackIgnore: true*/ jobDir(id));
    const file = await realpath(/*turbopackIgnore: true*/ path.join(/*turbopackIgnore: true*/ folder, name));
    // A symbolic link must not lead anywhere else.
    if (file !== path.join(/*turbopackIgnore: true*/ folder, name)) return fail(404, 'File not found.');
    body = await readFile(/*turbopackIgnore: true*/ file);
  } catch {
    return fail(404, 'File not found.');
  }

  const headers: Record<string, string> = {
    'content-type': type,
    'x-content-type-options': 'nosniff',
    'cache-control': 'no-store',
  };
  if (type !== 'image/png') headers['content-disposition'] = `attachment; filename="${path.basename(name)}"`;
  return new Response(body, { headers });
}
