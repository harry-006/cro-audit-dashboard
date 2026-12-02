import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clientIp, isAllowedIp, resetIpWarning } from '../lib/ip';
import { guard, rejectForeign } from '../lib/http';
import { proxy } from '../proxy';
import { NextRequest } from 'next/server';
import { GET as health } from '../app/api/health/route';

const OWNER = '150.129.104.74';
const req = (headers: Record<string, string> = {}, path = '/api/audits') =>
  new Request(`https://app.example${path}`, { headers: { host: 'app.example', ...headers } });

beforeEach(() => {
  resetIpWarning();
  vi.stubEnv('ALLOWED_IPS', OWNER);
  vi.stubEnv('RAILWAY_PUBLIC_DOMAIN', 'app.example');
});
afterEach(() => vi.unstubAllEnvs());

describe('isAllowedIp on Railway', () => {
  it('allows listed IPv4 and blocks others', () => {
    expect(isAllowedIp(req({ 'x-real-ip': OWNER }))).toBe(true);
    expect(isAllowedIp(req({ 'x-real-ip': '1.2.3.4' }))).toBe(false);
  });
  it('normalises IPv4-mapped IPv6', () => {
    expect(clientIp(req({ 'x-real-ip': `::ffff:${OWNER}` }))).toBe(OWNER);
    expect(isAllowedIp(req({ 'x-real-ip': `::ffff:${OWNER}` }))).toBe(true);
  });
  it('supports IPv6 entries', () => {
    vi.stubEnv('ALLOWED_IPS', `${OWNER}, 2001:db8::1`);
    expect(isAllowedIp(req({ 'x-real-ip': '2001:0db8:0:0:0:0:0:1' }))).toBe(true);
    expect(isAllowedIp(req({ 'x-real-ip': '2001:db8::2' }))).toBe(false);
  });
  it('ignores X-Forwarded-For and rejects missing or malformed X-Real-IP', () => {
    expect(isAllowedIp(req({ 'x-forwarded-for': OWNER }))).toBe(false);
    expect(isAllowedIp(req({ 'x-real-ip': 'nonsense' }))).toBe(false);
  });
  it('fails closed when ALLOWED_IPS is empty, warning once', () => {
    vi.stubEnv('ALLOWED_IPS', '');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(isAllowedIp(req({ 'x-real-ip': OWNER }))).toBe(false);
    expect(isAllowedIp(req({ 'x-real-ip': '127.0.0.1' }))).toBe(false);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
  it('has no per-IP request limit', () => {
    for (let i = 0; i < 500; i++) expect(isAllowedIp(req({ 'x-real-ip': OWNER }))).toBe(true);
  });
});

describe('off Railway', () => {
  beforeEach(() => {
    vi.stubEnv('RAILWAY_PUBLIC_DOMAIN', '');
    vi.stubEnv('ALLOWED_IPS', '');
  });
  it('treats the visitor as local and ignores spoofed headers', () => {
    expect(isAllowedIp(req({ 'x-real-ip': '9.9.9.9', 'x-forwarded-for': '9.9.9.9' }))).toBe(true);
    expect(clientIp(req({ 'x-real-ip': OWNER }))).toBe('127.0.0.1');
  });
  it('a spoofed allowed IP does not matter and a blocked one is not trusted', () => {
    vi.stubEnv('ALLOWED_IPS', '5.5.5.5');
    expect(isAllowedIp(req({ 'x-real-ip': '5.5.5.5' }))).toBe(true);
  });
});

describe('enforcement', () => {
  const next = (headers: Record<string, string>, path: string) =>
    new NextRequest(`https://app.example${path}`, { headers: { host: 'app.example', ...headers } });

  it('proxy returns a bare 403 for blocked IPs', async () => {
    const res = proxy(next({ 'x-real-ip': '1.2.3.4' }, '/'));
    expect(res.status).toBe(403);
    expect(await res.text()).toBe('Forbidden');
    expect(proxy(next({ 'x-real-ip': '1.2.3.4' }, '/login')).status).toBe(403);
    expect(proxy(next({ 'x-real-ip': '1.2.3.4' }, '/api/audits')).status).toBe(403);
  });
  it('proxy lets an allowed IP through to the session check', () => {
    expect(proxy(next({ 'x-real-ip': OWNER }, '/login')).status).toBe(200);
    expect(proxy(next({ 'x-real-ip': OWNER }, '/api/audits')).status).toBe(401);
  });
  it('health stays open to everyone', async () => {
    expect(proxy(next({ 'x-real-ip': '1.2.3.4' }, '/api/health')).status).toBe(200);
    expect((await health()).status).toBe(200);
  });
  it('rejectForeign and guard block even without the proxy', async () => {
    const r = req({ 'x-real-ip': '1.2.3.4' });
    expect(rejectForeign(r)?.status).toBe(403);
    const g = guard(r)!;
    expect(g.status).toBe(403);
    expect(await g.text()).toBe('Forbidden');
    expect(rejectForeign(req({ 'x-real-ip': OWNER }))).toBeNull();
  });
});
