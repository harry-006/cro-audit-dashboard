import { isIP } from 'node:net';

/**
 * Only addresses listed in ALLOWED_IPS (comma separated, IPv4 or IPv6) may reach the app.
 * On Railway the edge sets X-Real-IP and replaces anything the visitor sent, so that is the only
 * header trusted there. Anywhere else no header can be trusted: the request is taken to come from
 * this computer, which is allowed.
 */
function canonical(value: string): string | null {
  let text = value.trim().toLowerCase();
  if (text.startsWith('[') && text.endsWith(']')) text = text.slice(1, -1);
  const family = isIP(text);
  if (family === 4) return text;
  if (family !== 6 || text.includes('%')) return null;
  const full = new URL(`http://[${text}]`).hostname.slice(1, -1);
  // ::ffff:1.2.3.4 is URL-normalised to ::ffff:102:304
  const mapped = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(full);
  if (mapped) {
    const hi = parseInt(mapped[1], 16);
    const lo = parseInt(mapped[2], 16);
    return `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
  }
  return full;
}

export function allowedIps(): Set<string> {
  const out = new Set<string>();
  for (const part of (process.env.ALLOWED_IPS ?? '').split(',')) {
    const ip = canonical(part);
    if (ip) out.add(ip);
  }
  return out;
}

/** The visitor's address, or null when it cannot be known or is malformed. */
export function clientIp(request: Request): string | null {
  if (!process.env.RAILWAY_PUBLIC_DOMAIN) return '127.0.0.1';
  return canonical(request.headers.get('x-real-ip') ?? '');
}

let warned = false;
export function resetIpWarning(): void {
  warned = false;
}

export function isAllowedIp(request: Request): boolean {
  const onRailway = Boolean(process.env.RAILWAY_PUBLIC_DOMAIN);
  const allowed = allowedIps();
  if (onRailway && allowed.size === 0) {
    if (!warned) {
      warned = true;
      console.warn('ALLOWED_IPS is empty or invalid: every request is being refused. Set it to your IP address.');
    }
    return false;
  }
  const ip = clientIp(request);
  if (!ip) return false;
  if (!onRailway && (ip === '127.0.0.1' || ip === '::1')) return true;
  return allowed.has(ip);
}

export const blocked = () => new Response('Forbidden', { status: 403 });
