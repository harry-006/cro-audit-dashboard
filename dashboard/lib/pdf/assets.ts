import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { readAllowedFile } from '@/lib/files';
import type { Report } from '@/lib/types';

/** A screenshot ready to embed. */
export type Shot = { uri: string; width: number; height: number };

export type Assets = {
  /** Fonts, tokens and the print stylesheet. */
  css: string;
  logo: string;
  /** Keyed by the path a finding cites. A screenshot that may not or cannot be embedded is absent. */
  shots: Map<string, Shot>;
};

const MAX_SHOT = 12 * 1024 * 1024;
const MAX_ALL_SHOTS = 32 * 1024 * 1024;

// The app's own files, found from the dashboard folder. The ignore comment stops the bundler tracing them.
const own = (...parts: string[]) => path.join(/*turbopackIgnore: true*/ process.cwd(), ...parts);
const dataUri = (type: string, body: Buffer) => `data:${type};base64,${body.toString('base64')}`;

/** The package's @font-face rules with each font file inlined, so that the PDF needs nothing outside it. */
async function fonts(name: string): Promise<string> {
  const folder = own('node_modules', '@fontsource-variable', name);
  const css = await readFile(/*turbopackIgnore: true*/ path.join(/*turbopackIgnore: true*/ folder, 'index.css'), 'utf8');
  const files = new Map<string, string>();
  for (const [, file] of css.matchAll(/url\(\.\/files\/([\w.-]+\.woff2)\)/g)) {
    const body = await readFile(/*turbopackIgnore: true*/ path.join(/*turbopackIgnore: true*/ folder, 'files', file));
    files.set(file, dataUri('font/woff2', body));
  }
  return css.replace(/url\(\.\/files\/([\w.-]+\.woff2)\)/g, (_, file: string) => `url(${files.get(file)})`);
}

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** The screenshot as a data address with its size, or null when the bytes are not a plausible PNG. */
function toShot(body: Buffer): Shot | null {
  if (body.length < 24 || !body.subarray(0, 8).equals(PNG) || body.toString('latin1', 12, 16) !== 'IHDR') return null;
  const width = body.readUInt32BE(16);
  const height = body.readUInt32BE(20);
  if (!width || !height || width > 10_000 || height > 60_000) return null;
  return { uri: dataUri('image/png', body), width, height };
}

/** Only screenshots on the files route's allowlist, read from this audit's own folder. */
async function screenshots(dir: string, findings: Report['findings']): Promise<Map<string, Shot>> {
  const shots = new Map<string, Shot>();
  let total = 0;
  for (const name of new Set(findings.map((finding) => finding.evidence_image))) {
    const file = await readAllowedFile(dir, name, Math.min(MAX_SHOT, MAX_ALL_SHOTS - total));
    if (file?.type !== 'image/png') continue;
    const shot = toShot(file.body);
    if (!shot) continue;
    total += file.body.length;
    shots.set(name, shot);
  }
  return shots;
}

export async function loadAssets(dir: string, report: Pick<Report, 'findings'>): Promise<Assets> {
  const [sans, mono, tokens, print, logo, shots] = await Promise.all([
    fonts('plus-jakarta-sans'),
    fonts('jetbrains-mono'),
    readFile(/*turbopackIgnore: true*/ own('styles', 'tokens.css'), 'utf8'),
    readFile(/*turbopackIgnore: true*/ own('styles', 'pdf.css'), 'utf8'),
    readFile(/*turbopackIgnore: true*/ own('public', 'brand', 'god-badge.png')),
    screenshots(dir, report.findings),
  ]);
  return { css: [sans, mono, tokens, print].join('\n'), logo: dataUri('image/png', logo), shots };
}
