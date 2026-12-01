import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { auditsRoot } from './jobs';

/**
 * Signed-out sessions, kept until they would have expired anyway. Held in a file, not only in memory,
 * so that it outlives a redeploy, and read on every check, so that the proxy and the routes agree even
 * when they run as separate module instances. A record that cannot be read ends every session.
 */
type Revoked = Record<string, number>; // session id -> expiry, in seconds

/** Beside the audits folder: on the data volume, and never inside a folder whose files are served. */
export const revokedFile = () =>
  path.join(path.dirname(path.resolve(/*turbopackIgnore: true*/ auditsRoot())), 'revoked-sessions.json');

// Sign-outs the disk refused. They hold until a restart.
const shared = globalThis as typeof globalThis & { unsavedSignOuts?: Set<string> };
const unsaved = (shared.unsavedSignOuts ??= new Set<string>());

/** A missing file is an empty record. Anything else that is not a record throws. */
function read(): Revoked {
  let text: string;
  try {
    text = readFileSync(/*turbopackIgnore: true*/ revokedFile(), 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw error;
  }
  const data: unknown = JSON.parse(text);
  if (!data || typeof data !== 'object' || Array.isArray(data) || !Object.values(data).every(Number.isFinite)) {
    throw new Error('The file is not a record of signed-out sessions.');
  }
  return data as Revoked;
}

function readOrReport(): Revoked | null {
  try {
    return read();
  } catch (error) {
    console.error(`Nobody can be signed in: ${revokedFile()} cannot be read.`, error);
    return null;
  }
}

export const recordIsReadable = () => readOrReport() !== null;

export function isRevoked(id: string): boolean {
  if (unsaved.has(id)) return true;
  const record = readOrReport();
  return record === null || Object.hasOwn(record, id);
}

/**
 * Records a sign-out. Synchronous, so that two cannot overwrite each other in the one server process.
 * Throws when it could not be saved; the session is then refused only until a restart.
 */
export function revoke(id: string, expires: number, now = Date.now()): void {
  const file = revokedFile();
  const temporary = `${file}.${randomBytes(6).toString('hex')}.tmp`;
  try {
    const live = Object.entries({ ...read(), [id]: expires }).filter(([, until]) => until * 1000 > now);
    mkdirSync(/*turbopackIgnore: true*/ path.dirname(file), { recursive: true });
    writeFileSync(/*turbopackIgnore: true*/ temporary, JSON.stringify(Object.fromEntries(live)), {
      mode: 0o600,
      flush: true,
    });
    renameSync(/*turbopackIgnore: true*/ temporary, file);
  } catch (error) {
    unsaved.add(id);
    rmSync(/*turbopackIgnore: true*/ temporary, { force: true });
    throw error;
  }
}
