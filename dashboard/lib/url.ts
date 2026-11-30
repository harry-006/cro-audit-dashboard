import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';

/** A message that is safe to show next to the address field. */
export class UrlError extends Error {
  override name = 'UrlError';
}

export type Resolve = (hostname: string) => Promise<string[]>;

const resolveAll: Resolve = async (hostname) =>
  (await lookup(hostname, { all: true })).map((entry) => entry.address);

const blocked4 = new BlockList();
for (const [net, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16],
  ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) {
  blocked4.addSubnet(net, prefix, 'ipv4');
}

// IPv6 is allowed only inside global unicast, minus ranges that wrap IPv4 or are reserved.
const global6 = new BlockList();
global6.addSubnet('2000::', 3, 'ipv6');
const blocked6 = new BlockList();
for (const [net, prefix] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]] as const) {
  blocked6.addSubnet(net, prefix, 'ipv6');
}

function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !blocked4.check(address, 'ipv4');
  if (family === 6) return global6.check(address, 'ipv6') && !blocked6.check(address, 'ipv6');
  return false;
}

const LOCAL_SUFFIXES = ['.localhost', '.local', '.internal', '.home.arpa'];
const PRIVATE = 'That address is on a local or private network. Enter a public website.';
const INVALID = 'Enter a website address, such as example.com.';

/**
 * Turns form input into a public web address, or throws UrlError.
 * This is a first gate: fetch_page.py re-checks every redirect while capturing.
 */
export async function parseTarget(input: string, resolve: Resolve = resolveAll): Promise<URL> {
  const text = input.trim();
  if (!text || /\s/.test(text)) throw new UrlError(INVALID);

  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    throw new UrlError(INVALID);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new UrlError('Only http and https addresses can be audited.');
  }
  if (url.username || url.password) throw new UrlError('Remove the user name or password from the address.');

  const host = url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (isIP(host)) {
    if (!isPublicAddress(host)) throw new UrlError(PRIVATE);
    return url;
  }
  if (!host.includes('.') || LOCAL_SUFFIXES.some((suffix) => host.endsWith(suffix))) {
    throw new UrlError(PRIVATE);
  }

  const addresses = await resolve(host).catch(() => []);
  if (addresses.length === 0) throw new UrlError(`Could not find ${host}. Check the spelling.`);
  if (!addresses.every(isPublicAddress)) throw new UrlError(PRIVATE);
  return url;
}
