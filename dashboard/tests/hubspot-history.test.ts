import { afterEach, describe, expect, it, vi } from 'vitest';
import { historyVisible } from '../lib/history';
import { sendToHubspot, splitName } from '../lib/hubspot';

const LEAD = { name: 'Asha Rao', email: 'Asha@Agency.example' };
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('history', () => {
  it('is hidden unless SHOW_HISTORY=true', () => {
    vi.stubEnv('SHOW_HISTORY', '');
    expect(historyVisible()).toBe(false);
    vi.stubEnv('SHOW_HISTORY', 'true');
    expect(historyVisible()).toBe(true);
  });
});

describe('hubspot', () => {
  it('splits names', () => {
    expect(splitName('Asha Rao')).toEqual({ firstname: 'Asha', lastname: 'Rao' });
    expect(splitName('Asha')).toEqual({ firstname: 'Asha' });
    expect(splitName(' Mary  Ann\nVan Dyke ')).toEqual({ firstname: 'Mary', lastname: 'Ann Van Dyke' });
  });
  it('does nothing without a token', async () => {
    vi.stubEnv('HUBSPOT_ACCESS_TOKEN', '');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect(await sendToHubspot(LEAD, 'https://a.example/')).toBe('skipped');
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('upserts the contact by email with the token', async () => {
    vi.stubEnv('HUBSPOT_ACCESS_TOKEN', 'pat-test');
    vi.stubEnv('AUDIT_MODE', 'live');
    const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    expect(await sendToHubspot(LEAD, 'https://a.example/')).toBe('sent');
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('/crm/v3/objects/contacts/batch/upsert');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer pat-test');
    const input = JSON.parse(init.body as string).inputs[0];
    expect(input).toMatchObject({ idProperty: 'email', id: 'asha@agency.example' });
    expect(input.properties).toMatchObject({ firstname: 'Asha', lastname: 'Rao', website: 'https://a.example/' });
  });
  it('never throws when HubSpot errors or is unreachable', async () => {
    vi.stubEnv('HUBSPOT_ACCESS_TOKEN', 'pat-test');
    vi.stubEnv('AUDIT_MODE', 'live');
    vi.stubGlobal('fetch', vi.fn(async () => new Response('bad', { status: 401 })));
    expect(await sendToHubspot(LEAD, 'https://a.example/')).toBe('failed');
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('down'); }));
    expect(await sendToHubspot(LEAD, 'https://a.example/')).toBe('failed');
  });
});
