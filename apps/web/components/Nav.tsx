'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import clsx from 'clsx'
import { PixelMark } from './PixelMark'

const LINKS = [
  { href: '/', label: 'Overview' },
  { href: '/agent', label: 'Check an agent' },
  { href: '/console', label: 'Owner console' },
]

export function Nav() {
  const path = usePathname()
  return (
    <header className="fixed inset-x-0 top-4 z-50 flex justify-center px-4">
      <nav className="flex items-center gap-1 rounded-full bg-card/80 p-1.5 shadow-card backdrop-blur-xl">
        <Link href="/" className="flex items-center gap-2 rounded-full py-1.5 pl-2 pr-3">
          <PixelMark radius={6} className="size-6" />
          <span className="text-sm font-semibold tracking-tight text-navy">ethglobal</span>
        </Link>
        {LINKS.slice(1).map((l) => (
          <Link
            key={l.href}
            href={l.href}
            className={clsx(
              'rounded-full px-3.5 py-2 text-sm transition-colors duration-300',
              path.startsWith(l.href) ? 'bg-navy text-white' : 'text-ink-2 hover:bg-black/5 hover:text-ink',
            )}
          >
            {l.label}
          </Link>
        ))}
      </nav>
    </header>
  )
}
