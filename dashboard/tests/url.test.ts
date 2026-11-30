import { describe, expect, it } from 'vitest';
import { parseTarget, UrlError } from '../lib/url';

const publicDns = async () => ['93.184.216.34'];
const dns = (...addresses: string[]) => async () => addresses;

describe('parseTarget', () => {
  it('adds https to bare domain', async () => {
    expect((await parseTarget('  example.com/pricing ', publicDns)).href).toBe('https://example.com/pricing');
  });

  it('keeps an explicit http address', async () => {
    expect((await parseTarget('HTTP://Example.com', publicDns)).href).toBe('http://example.com/');
  });

  it.each(['', '   ', 'not a url', 'https://'])('rejects unusable input %j', async (input) => {
    await expect(parseTarget(input, publicDns)).rejects.toThrow(UrlError);
  });

  it.each([
    'file:///etc/passwd',
    'ftp://example.com',
    'javascript:alert(1)',
    'mailto:someone@example.com',
    'https://user:secret@example.com',
  ])('rejects non-web address or credentials %s', async (input) => {
    await expect(parseTarget(input, publicDns)).rejects.toThrow(UrlError);
  });

  it.each(['localhost', 'localhost:3000', 'http://app.localhost', 'printer.local', 'db.internal', 'intranet', 'localhost.'])(
    'rejects local name %s',
    async (input) => {
      await expect(parseTarget(input, publicDns)).rejects.toThrow(UrlError);
    },
  );

  it.each([
    '127.0.0.1', '2130706433', '0x7f000001', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254',
    '100.64.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255',
    'http://[::1]', 'http://[::]', 'http://[fc00::1]', 'http://[fe80::1]', 'http://[::ffff:127.0.0.1]',
    'http://[64:ff9b::7f00:1]', 'http://[2002:7f00:1::]',
  ])('rejects private IP %s', async (input) => {
    await expect(parseTarget(input, publicDns)).rejects.toThrow(UrlError);
  });

  it('accepts a public IP', async () => {
    expect((await parseTarget('http://93.184.216.34', publicDns)).hostname).toBe('93.184.216.34');
    expect((await parseTarget('http://[2606:4700::1111]', publicDns)).hostname).toBe('[2606:4700::1111]');
  });

  it.each([['10.0.0.5'], ['93.184.216.34', '127.0.0.1'], ['::1'], ['fd12::1']])(
    'rejects name resolving to private IP %s',
    async (...addresses) => {
      await expect(parseTarget('sneaky.example.com', dns(...addresses))).rejects.toThrow(UrlError);
    },
  );

  it('rejects a name that does not resolve', async () => {
    const fail = async () => {
      throw new Error('ENOTFOUND');
    };
    await expect(parseTarget('nope.example.com', fail)).rejects.toThrow('Could not find');
    await expect(parseTarget('nope.example.com', dns())).rejects.toThrow('Could not find');
  });
});
