'use client'

import { useRef, useState } from 'react'
import { gsap } from 'gsap'
import { useGSAP } from '@gsap/react'
import { PixelMark } from './PixelMark'

// Plays once per tab session: the ring assembles from the outside in, then the curtain lifts.
export function Splash() {
  const root = useRef<HTMLDivElement>(null)
  const [done, setDone] = useState(false)

  useGSAP(
    () => {
      const el = root.current!
      if (sessionStorage.getItem('splash') || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        setDone(true)
        return
      }
      sessionStorage.setItem('splash', '1')
      const cells = gsap.utils.toArray<SVGRectElement>('[data-cell]', el)
      cells.sort((a, b) => Number(b.dataset.d) - Number(a.dataset.d))
      gsap
        .timeline({ onComplete: () => setDone(true) })
        .from(cells, { opacity: 0, scale: 0, transformOrigin: 'center', duration: 0.35, ease: 'back.out(3)', stagger: { amount: 0.9, from: 'start' } })
        .from('[data-word]', { y: 18, opacity: 0, duration: 0.6, ease: 'expo.out' }, '-=0.3')
        .to('[data-mark]', { scale: 0.9, duration: 0.5, ease: 'power2.inOut' }, '+=0.25')
        .to(el, { yPercent: -100, duration: 0.9, ease: 'expo.inOut' }, '-=0.2')
    },
    { scope: root },
  )

  if (done) return null
  return (
    <div ref={root} className="fixed inset-0 z-[100] grid place-items-center bg-card">
      <div className="flex flex-col items-center gap-6">
        <div data-mark>
          <PixelMark radius={18} className="size-36" />
        </div>
        <span data-word className="text-lg font-medium tracking-tight text-navy">ethglobal</span>
      </div>
    </div>
  )
}
