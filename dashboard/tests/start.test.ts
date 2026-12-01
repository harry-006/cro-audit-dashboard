import { afterEach, describe, expect, it, vi } from 'vitest';
import { runAudit } from '../lib/run';
import { runSample } from '../lib/sample';
import { startAudit } from '../lib/start';

vi.mock('../lib/run', () => ({ runAudit: vi.fn(async () => {}) }));
vi.mock('../lib/sample', () => ({ runSample: vi.fn(async () => {}) }));

const ID = '20260101000000-0123abcd';

afterEach(() => {
  delete process.env.AUDIT_MODE;
  vi.clearAllMocks();
});

describe('startAudit', () => {
  it('starts a real audit without waiting for it, only in live mode', () => {
    process.env.AUDIT_MODE = 'live';
    expect(startAudit(ID)).toBeUndefined();
    expect(runAudit).toHaveBeenCalledExactlyOnceWith(ID);
    expect(runSample).not.toHaveBeenCalled();
  });

  it.each([undefined, '', 'sample', 'LIVE', 'true'])('uses sample data when AUDIT_MODE is %s', (mode) => {
    if (mode !== undefined) process.env.AUDIT_MODE = mode;
    startAudit(ID);
    expect(runSample).toHaveBeenCalledExactlyOnceWith(ID);
    expect(runAudit).not.toHaveBeenCalled();
  });
});
