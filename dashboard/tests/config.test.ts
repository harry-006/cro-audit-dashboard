import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

describe('server scripts', () => {
  it.each(['dev', 'start'])('%s binds to localhost only', (name) => {
    expect(pkg.scripts[name]).toContain('-H 127.0.0.1');
  });
});
