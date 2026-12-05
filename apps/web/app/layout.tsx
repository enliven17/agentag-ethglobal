import type { Metadata } from 'next'
import { Geist, Geist_Mono } from 'next/font/google'
import SmoothScroll from '@/components/SmoothScroll'
import { Splash } from '@/components/Splash'
import { Nav } from '@/components/Nav'
import { ConvexClientProvider } from '@/components/ConvexClientProvider'
import './globals.css'

const sans = Geist({ subsets: ['latin'], variable: '--font-geist' })
const mono = Geist_Mono({ subsets: ['latin'], variable: '--font-geist-mono' })

export const metadata: Metadata = {
  title: 'ethglobal',
  description: 'Know whose agent is paying you. ENS names, passkey owners and spending mandates checked before every x402 payment.',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`}>
      <body>
        <Splash />
        <SmoothScroll />
        <ConvexClientProvider>
          <Nav />
          {children}
        </ConvexClientProvider>
      </body>
    </html>
  )
}
