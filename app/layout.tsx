/**
 * Dodo studio — Copyright (c) 2026 Asish Kumar Sharma. All rights reserved.
 */
import type { Metadata } from 'next';
import { Plus_Jakarta_Sans, JetBrains_Mono } from 'next/font/google';
import './globals.css';

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-sans',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Dodo studio',
  description: 'Local-first surgical image generation and segment editing studio with identity-preserving verification and MCP tool control.',
  openGraph: {
    title: 'Dodo studio',
    description: 'Local-first surgical image generation and segment editing studio with identity-preserving verification and MCP tool control.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Dodo studio',
    description: 'Local-first surgical image generation and segment editing studio with identity-preserving verification and MCP tool control.',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${plusJakartaSans.variable} ${jetbrainsMono.variable}`}>
      <body className="bg-white text-[#111111] antialiased" suppressHydrationWarning>
        {children}
      </body>
    </html>
  );
}
