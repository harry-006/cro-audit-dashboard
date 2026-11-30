import type { Metadata, Viewport } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { RunningLink } from '@/components/RunningLink';
import '@/styles/globals.css';

export const metadata: Metadata = {
  title: 'CRO audit',
  description: 'Local conversion audit dashboard.',
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <a className="skip" href="#main">
          Skip to content
        </a>
        <header className="topbar">
          <div className="wrap topbar__in">
            <Link className="wordmark" href="/">
              CRO audit
            </Link>
            <RunningLink />
          </div>
        </header>
        <main id="main" className="wrap main">
          {children}
        </main>
      </body>
    </html>
  );
}
