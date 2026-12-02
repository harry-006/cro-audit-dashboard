import { claimEmail, getJob } from './jobs';
import type { Job } from './types';

export type EmailKind = 'received' | 'done' | 'failed';

const API = 'https://api.resend.com/emails';

export const esc = (text: string) =>
  text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

const oneLine = (text: string) => text.replace(/[\r\n\u2028\u2029]+/g, ' ').trim();
const host = (url: string) => {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
};
const appUrl = () => (process.env.APP_URL || 'http://localhost:3000').replace(/\/+$/, '');

/** Sample audits are not emailed unless EMAIL_IN_SAMPLE=1. */
const allowed = (_job: Job) =>
  process.env.AUDIT_MODE === 'live' || process.env.EMAIL_IN_SAMPLE === '1';

type Message = { subject: string; html: string; text: string };

function compose(kind: EmailKind, job: Job): Message {
  const name = esc(oneLine(job.lead?.name ?? '')) || 'there';
  const site = esc(host(job.url));
  const link = `${appUrl()}/audits/${job.id}`;
  const wrap = (body: string) =>
    `<div style="font-family:Arial,sans-serif;line-height:1.5;color:#111">${body}<p>Geeks of Digital</p></div>`;
  if (kind === 'received') {
    return {
      subject: `We got your audit request for ${oneLine(host(job.url))}`,
      html: wrap(`<p>Hi ${name},</p><p>We got your request to audit <strong>${site}</strong>. Your report will be ready in about 10 minutes. You can close the tab: we will email you the moment it is done.</p>`),
      text: `Hi ${oneLine(job.lead?.name ?? '') || 'there'},\n\nWe got your request to audit ${host(job.url)}. Your report will be ready in about 10 minutes. You can close the tab: we will email you the moment it is done.\n\nGeeks of Digital`,
    };
  }
  if (kind === 'done') {
    return {
      subject: `Your conversion audit for ${oneLine(host(job.url))} is ready`,
      html: wrap(`<p>Hi ${name},</p><p>Your conversion audit for <strong>${site}</strong> is ready.</p><p><a href="${esc(link)}">Open your report</a></p>`),
      text: `Hi ${oneLine(job.lead?.name ?? '') || 'there'},\n\nYour conversion audit for ${host(job.url)} is ready: ${link}\n\nGeeks of Digital`,
    };
  }
  return {
    subject: `We could not finish your audit for ${oneLine(host(job.url))}`,
    html: wrap(`<p>Hi ${name},</p><p>Sorry, we could not finish the audit for <strong>${site}</strong>. We are looking into it and will be in touch. You are welcome to reply to this email.</p>`),
    text: `Hi ${oneLine(job.lead?.name ?? '') || 'there'},\n\nSorry, we could not finish the audit for ${host(job.url)}. We are looking into it and will be in touch. You are welcome to reply to this email.\n\nGeeks of Digital`,
  };
}

async function attachPdf(job: Job): Promise<{ filename: string; content: string }[]> {
  try {
    const { makePdf } = await import('./pdf');
    const { pdfFilename } = await import('./pdf/content');
    const pdf = await makePdf(job);
    return [{ filename: pdfFilename(job), content: Buffer.from(pdf).toString('base64') }];
  } catch (error) {
    console.error('email: PDF not attached', error instanceof Error ? error.message : error);
    return [];
  }
}

/**
 * Emails the lead about an audit, at most once per kind. Never throws and never blocks the audit:
 * a missing key, a missing address or a provider error is logged and ignored.
 */
export async function sendEmail(id: string, kind: EmailKind): Promise<void> {
  try {
    const key = process.env.RESEND_API_KEY;
    if (!key) {
      console.log(`email skipped: RESEND_API_KEY is not set (${kind}, ${id})`);
      return;
    }
    const job = await getJob(id);
    if (!job?.lead?.email || !allowed(job)) return;
    if (!(await claimEmail(id, kind))) return;
    const message = compose(kind, job);
    const attachments = kind === 'done' ? await attachPdf(job) : [];
    const response = await fetch(API, {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        from: process.env.EMAIL_FROM || 'Geeks of Digital <onboarding@resend.dev>',
        to: [job.lead.email],
        ...message,
        ...(attachments.length ? { attachments } : {}),
      }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) console.error(`email: ${kind} for ${id} was refused (${response.status})`);
  } catch (error) {
    console.error(`email: ${kind} for ${id} failed`, error instanceof Error ? error.message : error);
  }
}
