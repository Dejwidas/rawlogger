import type { Metadata } from 'next'
import type { Viewport } from 'next'
import { Analytics } from '@vercel/analytics/next'
import { UserProvider } from '@/lib/UserContext'
import Script from 'next/script'
import RegisterSW from '@/components/RegisterSW'
import { textSizeBootScript } from '@/lib/ui'


export const metadata: Metadata = {
  title: 'rawlogger — prosty dziennik treningowy',
  description: 'Rawlogger to prosta aplikacja treningowa do prowadzenia dziennika treningowego. Zapisuj serie, ciężary, powtórzenia i śledź swoje postępy.',
  keywords: ['dziennik treningowy', 'aplikacja treningowa', 'notatnik treningowy', 'logowanie treningów', 'śledzenie postępów siłownia', 'trening siłowy', 'rekordy treningowe'],
  openGraph: {
    title: 'rawlogger — prosty dziennik treningowy',
    description: 'Zapisuj treningi, śledź rekordy i planuj kolejne sesje. Prosta aplikacja treningowa dla każdego.',
    url: 'https://rawlogger.pl',
    siteName: 'rawlogger',
    locale: 'pl_PL',
    type: 'website',
  },
  robots: {
    index: true,
    follow: true,
  },
  alternates: {
    canonical: 'https://rawlogger.pl',
  },
}

export const viewport: Viewport = {
  themeColor: '#0e0e0e',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // Skrypt rozmiaru ustawia zoom na <html> przed hydracją.
    <html lang="pl" suppressHydrationWarning>
      <body style={{ margin:0, background:'#0e0e0e', color:'#e8e8e8',
        fontFamily:'system-ui, sans-serif', minHeight:'100vh' }}>
        <Script id="text-size" strategy="beforeInteractive">{textSizeBootScript}</Script>
        <UserProvider>
          {children}
        </UserProvider>
        <RegisterSW />
        <Analytics />
      </body>
    </html>
  )
}