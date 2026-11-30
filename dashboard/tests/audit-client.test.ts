import { afterEach, describe, expect, it, vi } from 'vitest';
import { elapsed, failureTitle, isRunning, readTraffic, requestAudit, stepStates } from '../components/audit-client';

afterEach(() => vi.unstubAllGlobals());

describe('readTraffic', () => {
  it('accepts neither or both numbers', () => {
    expect(readTraffic('', ' ')).toEqual({});
    expect(readTraffic('120', '2.5')).toEqual({ conversions: 120, cvr: 2.5 });
  });

  it.each([['120', ''], ['', '2'], ['abc', '2'], ['0', '2'], ['5', '100'], ['5', '0']])('rejects %j and %j', (a, b) => {
    expect(readTraffic(a, b)).toEqual({ error: expect.any(String) });
  });
});

describe('progress', () => {
  it('formats elapsed time', () => {
    const start = '2026-01-01T00:00:00.000Z';
    expect(elapsed(start, Date.parse(start) + 65_000)).toBe('1:05');
    expect(elapsed(start, Date.parse(start) - 5_000)).toBe('0:00');
    expect(elapsed('nonsense', 0)).toBe('0:00');
  });

  it('marks steps before and after the current one', () => {
    expect(stepStates('tracking').map((s) => s.state)).toEqual(['done', 'done', 'done', 'current', 'waiting', 'waiting']);
  });

  it.each([['done', false], ['failed', false], ['queued', true], ['validate', true]] as const)('%s running: %s', (step, running) => {
    expect(isRunning(step)).toBe(running);
  });

  it('names known failures', () => {
    expect(failureTitle('The site blocked the capture, so no report was made.')).toBe('The site blocked the capture');
    expect(failureTitle('The app stopped while this audit was running.')).toBe('The app restarted during this audit');
    expect(failureTitle(undefined)).toBe('This audit did not finish');
  });
});

describe('requestAudit', () => {
  const answer = (status: number, body: string) =>
    vi.stubGlobal('fetch', vi.fn(async () => new Response(body, { status })));

  it('returns the new id', async () => {
    answer(201, '{"id":"abc"}');
    await expect(requestAudit({ url: 'example.com' })).resolves.toBe('abc');
  });

  it('throws the server message', async () => {
    answer(409, '{"error":"Another audit is running."}');
    await expect(requestAudit({ url: 'example.com' })).rejects.toThrow('Another audit is running.');
  });

  it.each([[500, '<html>'], [201, '{}']])('throws a readable message for %s %s', async (status, body) => {
    answer(status, body);
    await expect(requestAudit({ url: 'example.com' })).rejects.toThrow('could not be started');
  });

  it('says when the app is unreachable', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('fetch failed'))));
    await expect(requestAudit({ url: 'example.com' })).rejects.toThrow('not responding');
  });
});
