import type { Lead } from './types';

export type LeadError = { error: string; field: 'name' | 'email' };

const EMAIL = /^[^\s@<>()\[\],;:"\\]{1,64}@(?:[\p{L}\p{N}](?:[\p{L}\p{N}-]{0,61}[\p{L}\p{N}])?\.)+\p{L}{2,63}$/u;

/** Used by the form and again by the server, which trusts nothing from the browser. */
export function readLead(name: unknown, email: unknown): Lead | LeadError {
  const who = typeof name === 'string' ? name.trim() : '';
  if (!who || who.length > 100 || /\p{Cc}/u.test(who)) return { error: 'Enter your name, up to 100 characters.', field: 'name' };
  const address = typeof email === 'string' ? email.trim() : '';
  if (address.length > 254 || !EMAIL.test(address)) {
    return { error: 'Enter an email address, such as name@example.com.', field: 'email' };
  }
  return { name: who, email: address };
}
