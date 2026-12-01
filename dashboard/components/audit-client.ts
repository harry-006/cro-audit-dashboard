import type { Job, Lead, Step } from '@/lib/types';

/** Browser-side logic for the form, history and progress screens. */

export const isRunning = (step: Step) => step !== 'done' && step !== 'failed';

const STEPS: { step: Step; name: string; detail: string }[] = [
  { step: 'queued', name: 'Queued', detail: 'Waiting to start' },
  { step: 'crawl', name: 'Crawl the site', detail: 'Finds the homepage and the pages it links to' },
  { step: 'capture', name: 'Capture the homepage', detail: 'Desktop and phone screenshots, rendered page' },
  { step: 'tracking', name: 'Check tracking', detail: 'Analytics tags on the page' },
  { step: 'analysis', name: 'Analysis', detail: 'Claude reviews the capture, then a sceptic checks each finding' },
  { step: 'validate', name: 'Check the report', detail: 'Validates the report, with one repair if needed' },
];

export function stepStates(current: Step) {
  const at = STEPS.findIndex((entry) => entry.step === current);
  return STEPS.map((entry, index) => ({
    ...entry,
    state: index < at ? ('done' as const) : index === at ? ('current' as const) : ('waiting' as const),
  }));
}

export function elapsed(since: string, now: number): string {
  const seconds = Math.max(0, Math.floor((now - Date.parse(since)) / 1000)) || 0;
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

export function failureTitle(error: string | undefined): string {
  if (error?.startsWith('The site blocked the capture')) return 'The site blocked the capture';
  if (error?.startsWith('The app stopped')) return 'The app restarted during this audit';
  return 'This audit did not finish';
}

export type Traffic = { conversions?: number; cvr?: number };

export function readTraffic(conversions: string, cvr: string): Traffic | { error: string } {
  if (!conversions.trim() && !cvr.trim()) return {};
  const a = Number(conversions.trim());
  const b = Number(cvr.trim());
  if (!(a > 0 && Number.isFinite(a) && b > 0 && b < 100)) {
    return { error: 'Give both numbers: conversions above 0 and a rate between 0 and 100. Or leave both empty.' };
  }
  return { conversions: a, cvr: b };
}

/** An error to show under the form; `field` names the input it is about, if any. */
export class FormError extends Error {
  constructor(
    message: string,
    readonly field?: string,
  ) {
    super(message);
  }
}

export function signInAgain() {
  if (typeof window !== 'undefined') window.location.assign('/login');
}

/** Starts an audit and returns its id. Throws an Error whose message can be shown. */
export async function requestAudit(body: Pick<Job, 'url' | 'conversions' | 'cvr'> & Partial<Lead>): Promise<string> {
  let response: Response;
  try {
    response = await fetch('/api/audits', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error('The app is not responding. Check that it is still running.');
  }
  if (response.status === 401) signInAgain();
  const answer = (await response.json().catch(() => null)) as { id?: string; error?: string; field?: string } | null;
  if (response.status === 201 && answer?.id) return answer.id;
  throw new FormError(answer?.error || 'The audit could not be started. Check the server terminal.', answer?.field);
}
