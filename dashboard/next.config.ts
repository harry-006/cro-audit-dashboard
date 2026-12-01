import type { NextConfig } from 'next';

const HEADERS = [
  // No other site may show these pages in a frame and trick a signed-in visitor into clicking.
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Content-Security-Policy', value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'" },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'no-referrer' },
  // Browsers ignore this over plain HTTP, so local use is unaffected.
  { key: 'Strict-Transport-Security', value: 'max-age=31536000' },
];

const config: NextConfig = {
  turbopack: { root: import.meta.dirname },
  poweredByHeader: false,
  headers: async () => [{ source: '/:path*', headers: HEADERS }],
};

export default config;
