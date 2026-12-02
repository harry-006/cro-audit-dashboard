import { afterEach, describe, expect, it, vi } from 'vitest';
import { isValidSession, passwordRequired } from '@/lib/auth';

afterEach(() => vi.unstubAllEnvs());

describe('password switched off', () => {
  it('lets a request without a session through when REQUIRE_PASSWORD is not "true"', () => {
    vi.stubEnv('REQUIRE_PASSWORD', '');
    expect(passwordRequired()).toBe(false);
    expect(isValidSession(undefined)).toBe(true);
  });
  it('requires a session again when REQUIRE_PASSWORD=true', () => {
    vi.stubEnv('REQUIRE_PASSWORD', 'true');
    expect(passwordRequired()).toBe(true);
    expect(isValidSession(undefined)).toBe(false);
  });
});
