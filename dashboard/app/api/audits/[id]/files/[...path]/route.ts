import path from 'node:path';
import { readAllowedFile } from '@/lib/files';
import { fail, guard } from '@/lib/http';
import { jobDir } from '@/lib/jobs';

export const dynamic = 'force-dynamic';

export async function GET(request: Request, { params }: { params: Promise<{ id: string; path: string[] }> }) {
  const rejected = guard(request);
  if (rejected) return rejected;

  const { id, path: parts } = await params;
  const name = parts.join('/');
  let folder: string;
  try {
    folder = jobDir(id);
  } catch {
    return fail(404, 'File not found.');
  }
  const file = await readAllowedFile(folder, name);
  if (!file) return fail(404, 'File not found.');

  const headers: Record<string, string> = {
    'content-type': file.type,
    'x-content-type-options': 'nosniff',
    'cache-control': 'no-store',
  };
  if (file.type !== 'image/png') headers['content-disposition'] = `attachment; filename="${path.basename(name)}"`;
  return new Response(file.body, { headers });
}
