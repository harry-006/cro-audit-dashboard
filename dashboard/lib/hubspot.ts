import type { Lead } from './types';

const API = 'https://api.hubapi.com/crm/v3/objects/contacts/batch/upsert';
const TIMEOUT_MS = 10_000;

/** Sample audits are not sent unless HUBSPOT_IN_SAMPLE=1, so test runs do not fill the CRM. */
const allowed = () => process.env.AUDIT_MODE === 'live' || process.env.HUBSPOT_IN_SAMPLE === '1';

const oneLine = (text: string) => text.replace(/[\r\n\u2028\u2029]+/g, ' ').trim();

/** "Asha Rao" -> first "Asha", last "Rao"; one word is the first name only. */
export function splitName(name: string): { firstname: string; lastname?: string } {
  const [first = '', ...rest] = oneLine(name).split(/\s+/);
  return rest.length ? { firstname: first, lastname: rest.join(' ') } : { firstname: first };
}

/**
 * Creates the contact in HubSpot, or updates it when the email is already there (a private app
 * token in HUBSPOT_ACCESS_TOKEN). Only standard properties are sent, so no setup in HubSpot is
 * needed. Never throws and never holds the audit up for more than a few seconds: a HubSpot problem
 * is logged, not shown to the visitor.
 */
export async function sendToHubspot(lead: Lead, url: string): Promise<'sent' | 'skipped' | 'failed'> {
  const token = process.env.HUBSPOT_ACCESS_TOKEN?.trim();
  if (!token) {
    console.log('hubspot skipped: HUBSPOT_ACCESS_TOKEN is not set');
    return 'skipped';
  }
  if (!allowed()) return 'skipped';
  try {
    const response = await fetch(API, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        inputs: [
          {
            idProperty: 'email',
            id: lead.email.toLowerCase(),
            properties: {
              email: lead.email.toLowerCase(),
              ...splitName(lead.name),
              website: url,
              lifecyclestage: 'lead',
            },
          },
        ],
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
      console.error(`hubspot failed: HTTP ${response.status}`, (await response.text().catch(() => '')).slice(0, 300));
      return 'failed';
    }
    return 'sent';
  } catch (error) {
    console.error('hubspot failed:', error instanceof Error ? error.message : error);
    return 'failed';
  }
}
