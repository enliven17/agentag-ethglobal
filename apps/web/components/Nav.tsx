'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useRef } from 'react'
import clsx from 'clsx'
import { gsap, ScrollTrigger, useGSAP } from '@/lib/motion'
import { PixelMark } from './PixelMark'

const LINKS = [
  { href: '/agent', label: 'Check' },
  { href: '/console', label: 'Console' },
]

// Hides on the way down, returns on the way up
export function Nav() {
  const path = usePathname()
  const root = useRef<HTMLElement>(null)
  useGSAP(() => {
    const show = gsap.quickTo(root.current, 'yPercent', { duration: 0.45, ease: 'power3.out' })
    ScrollTrigger.create({ start: 120, end: 'max', onUpdate: (s) => show(s.direction === 1 ? -130 : 0), onLeaveBack: () => show(0) })
  })
  return (
    <header ref={root} className="fixed inset-x-0 top-0 z-50 px-4 pt-4 sm:px-6">
      <nav className="px mx-auto flex h-14 max-w-[1440px] items-center justify-between bg-deep/90 pl-5 pr-2 text-white backdrop-blur-xl">
        <Link href="/" className="flex items-center gap-2.5">
          <PixelMark radius={6} className="size-6" light />
          <span className="font-semibold tracking-tight">ethglobal</span>
        </Link>
        <div className="flex items-center gap-1">
          {LINKS.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              className={clsx('hud px px-sm px-3.5 py-2.5 transition-colors duration-300', path.startsWith(l.href) ? 'bg-white text-navy' : 'text-pastel hover:bg-white/10 hover:text-white')}
            >
              {l.label}
            </Link>
          ))}
        </div>
      </nav>
    </header>
  )
}
