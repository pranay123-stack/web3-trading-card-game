import type { Metadata, Viewport } from 'next';
import { Cinzel, Inter } from 'next/font/google';
import type { ReactNode } from 'react';

import { SiteFooter } from '@/components/layout/SiteFooter';
import { SiteHeader } from '@/components/layout/SiteHeader';
import { Providers } from '@/components/providers';
import '@/styles/globals.css';

/**
 * Two typefaces, loaded through `next/font` so they are self-hosted and
 * subsetted at build time — no render-blocking request to a third party, and no
 * layout shift when they arrive.
 */
const cinzel = Cinzel({
  subsets: ['latin'],
  weight: ['500', '600', '700'],
  variable: '--font-cinzel',
  display: 'swap',
});

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  display: 'swap',
});

export const metadata: Metadata = {
  title: {
    default: 'AetherForge — Web3 Trading Card Game',
    template: '%s · AetherForge',
  },
  description:
    'Collect on-chain cards, build a deck, and fight real-time turn-based PvP matches adjudicated by a server-authoritative engine.',
  applicationName: 'AetherForge',
  openGraph: {
    title: 'AetherForge — Web3 Trading Card Game',
    description:
      'On-chain card ownership, off-chain server-authoritative gameplay. Build a deck and climb the ladder.',
    type: 'website',
  },
  robots: { index: true, follow: true },
};

export const viewport: Viewport = {
  themeColor: '#06070b',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${cinzel.variable} ${inter.variable}`}>
      <body className="flex min-h-dvh flex-col antialiased">
        {/* The first stop for a keyboard user, before the whole nav. */}
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-100 focus:rounded-md focus:bg-gold focus:px-4 focus:py-2 focus:text-void"
        >
          Skip to content
        </a>
        <Providers>
          <SiteHeader />
          <main id="main" className="flex-1">
            {children}
          </main>
          <SiteFooter />
        </Providers>
      </body>
    </html>
  );
}
