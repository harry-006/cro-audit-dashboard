import '@fontsource-variable/plus-jakarta-sans';
import '@fontsource-variable/jetbrains-mono';
import type { Metadata, Viewport } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { HomeLink, RunningLink } from '@/components/RunningLink';
import '@/styles/globals.css';

export const metadata: Metadata = {
  title: 'CRO audit · Geeks of Digital',
  description: 'Conversion audits of a homepage, run on this computer.',
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#fdfdfb' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en-GB">
      <body>
        <a className="skip" href="#main">
          Skip to content
        </a>
        <header className="header">
          <div className="container header__in">
            <Link className="brand" href="/">
              {/* The supplied badge file, unaltered. next/image adds nothing for a small local mark. */}
              <img src="/brand/god-badge.png" width={36} height={36} alt="" />
              <span className="wordmark">Geeks of Digital</span>
            </Link>
            <nav className="nav" aria-label="Main">
              <HomeLink />
              <RunningLink />
            </nav>
          </div>
        </header>
        <main id="main">{children}</main>
        <footer className="footer">
          <div className="container footer__in">
            <div>
              <span className="wordmark">Geeks of Digital</span>
              <p>Measurement specialists for performance agencies.</p>
            </div>
            <p>CRO audits run and are saved on this computer.</p>
          </div>
        </footer>
      </body>
    </html>
  );
}
