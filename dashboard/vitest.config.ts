import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// The password is off by default in the app; the existing tests exercise it, so they switch it on.
export default defineConfig({
  test: { env: { REQUIRE_PASSWORD: 'true', SHOW_HISTORY: 'true' } },
  resolve: { alias: { '@': fileURLToPath(new URL('.', import.meta.url)) } },
});
