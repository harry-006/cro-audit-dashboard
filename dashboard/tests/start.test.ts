import { describe, expect, it, vi } from 'vitest';
import { runAudit } from '../lib/run';
import { startAudit } from '../lib/start';

vi.mock('../lib/run', () => ({ runAudit: vi.fn(async () => {}) }));

describe('startAudit', () => {
  it('starts the audit without waiting for it', () => {
    expect(startAudit('20260101000000-0123abcd')).toBeUndefined();
    expect(runAudit).toHaveBeenCalledExactlyOnceWith('20260101000000-0123abcd');
  });
});
