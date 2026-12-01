import { readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';

// The one allowlist of audit files that leave the audit folder, used by the files route and the
// client PDF. Only files the email check reads, plus screenshots. Captured site HTML is never served.
const ALLOWED: [RegExp, string][] = [
  [/^(FULL-AUDIT|ACTION-PLAN)\.md$/, 'text/markdown; charset=utf-8'],
  [/^findings\.json$/, 'application/json; charset=utf-8'],
  [/^pages\/[a-z0-9_-]+\/(desktop|mobile|mobile-full)\.png$/i, 'image/png'],
];

/** The content type of an allowed file, or null for a name that is not on the list. */
export const allowedType = (name: string) => ALLOWED.find(([pattern]) => pattern.test(name))?.[1] ?? null;

/**
 * An allowed file from an audit folder, or null. A symbolic link anywhere inside the folder counts
 * as missing, so it cannot lead anywhere else. `maxBytes` leaves out a file that is too large.
 */
export async function readAllowedFile(
  dir: string,
  name: string,
  maxBytes = Infinity,
): Promise<{ type: string; body: Buffer<ArrayBuffer> } | null> {
  const type = allowedType(name);
  if (!type) return null;
  try {
    const folder = await realpath(/*turbopackIgnore: true*/ dir);
    const wanted = path.join(/*turbopackIgnore: true*/ folder, name);
    const file = await realpath(/*turbopackIgnore: true*/ wanted);
    if (file !== wanted) return null;
    if ((await stat(/*turbopackIgnore: true*/ file)).size > maxBytes) return null;
    return { type, body: await readFile(/*turbopackIgnore: true*/ file) };
  } catch {
    return null;
  }
}
